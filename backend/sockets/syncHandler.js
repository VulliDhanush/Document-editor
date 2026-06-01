import * as Y from 'yjs';
import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import Document from '../models/Document.js';

// Global map of active collaborative documents in memory
// Key: documentId (string)
// Value: { doc: Y.Doc, clients: Set<socketId>, lastSaved: number, isDirty: boolean }
export const activeDocs = new Map();

// Helper to save a document to the database
const saveDocToDB = async (documentId, docData) => {
  try {
    const { doc } = docData;
    const content = doc.getText('markdown').toString();
    const stateUpdate = Y.encodeStateAsUpdate(doc);

    await Document.findByIdAndUpdate(documentId, {
      content,
      yDocState: Buffer.from(stateUpdate),
    });
    
    docData.isDirty = false;
    docData.lastSaved = Date.now();
    console.log(`Auto-saved document ${documentId} to MongoDB.`);
  } catch (error) {
    console.error(`Error auto-saving document ${documentId}:`, error);
  }
};

// Periodic auto-save loop (checks every 5 seconds)
setInterval(() => {
  activeDocs.forEach((docData, documentId) => {
    if (docData.isDirty && Date.now() - docData.lastSaved > 5000) {
      saveDocToDB(documentId, docData);
    }
  });
}, 5000);

export const setupSockets = (io) => {
  // Middleware to authenticate Socket.IO connections via JWT
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token || socket.handshake.query?.token;
      
      if (!token) {
        return next(new Error('Authentication error: No token provided'));
      }

      const decoded = jwt.verify(token, process.env.JWT_SECRET || 'super_secret_key_for_collaborative_document_editor_123!');
      const user = await User.findById(decoded.id).select('-password');

      if (!user) {
        return next(new Error('Authentication error: User not found'));
      }

      socket.user = user;
      next();
    } catch (err) {
      console.error('Socket authentication failed:', err);
      return next(new Error('Authentication error: Token invalid'));
    }
  });

  io.on('connection', (socket) => {
    console.log(`User connected to socket: ${socket.user.username} (${socket.id})`);
    
    let currentDocId = null;

    // Client requests to join a document room
    socket.on('join-document', async ({ documentId }) => {
      try {
        // Validate user access control to document
        const document = await Document.findById(documentId);
        if (!document) {
          socket.emit('error-msg', 'Document not found');
          return;
        }

        // Verify user is owner or collaborator
        const isOwner = document.owner.toString() === socket.user._id.toString();
        const collaborator = document.collaborators.find(
          (c) => c.user.toString() === socket.user._id.toString()
        );

        if (!isOwner && !collaborator) {
          socket.emit('error-msg', 'Access denied to join document');
          return;
        }

        const userRole = isOwner ? 'owner' : collaborator.role;

        // Join socket room
        currentDocId = documentId;
        socket.join(documentId);

        // Fetch or create Y.Doc in memory
        let docData = activeDocs.get(documentId);
        if (!docData) {
          const yDoc = new Y.Doc();
          
          // If document has serialized state in DB, load it
          if (document.yDocState && document.yDocState.length > 0) {
            Y.applyUpdate(yDoc, new Uint8Array(document.yDocState));
          } else if (document.content) {
            // Fallback to text content if state doesn't exist yet
            yDoc.getText('markdown').insert(0, document.content);
          }

          docData = {
            doc: yDoc,
            clients: new Set(),
            lastSaved: Date.now(),
            isDirty: false,
          };
          activeDocs.set(documentId, docData);
        }

        docData.clients.add(socket.id);

        // Send initial user connection details and authorization role
        socket.emit('joined-role', { role: userRole });

        // Start Yjs Sync protocol
        // Step 1: Send server state vector to client
        const serverStateVector = Y.encodeStateVector(docData.doc);
        socket.emit('sync-step-1', {
          serverStateVector: Buffer.from(serverStateVector),
        });

        // Notify other clients about the new active user
        socket.to(documentId).emit('user-joined', {
          socketId: socket.id,
          userId: socket.user._id,
          username: socket.user.username,
        });

      } catch (err) {
        console.error('Error on join-document:', err);
        socket.emit('error-msg', 'Server error joining document room');
      }
    });

    // Step 2 client response: client receives serverStateVector,
    // computes client update relative to serverStateVector, and sends it.
    // Client also sends its own state vector so the server can send back its own missing updates.
    socket.on('sync-step-2', ({ clientUpdate, clientStateVector }) => {
      if (!currentDocId) return;

      const docData = activeDocs.get(currentDocId);
      if (!docData) return;

      try {
        // 1. Apply changes from client to server
        if (clientUpdate && clientUpdate.length > 0) {
          Y.applyUpdate(docData.doc, new Uint8Array(clientUpdate));
          docData.isDirty = true;
        }

        // 2. Compute changes that client is missing from server and send them
        if (clientStateVector) {
          const serverUpdate = Y.encodeStateAsUpdate(docData.doc, new Uint8Array(clientStateVector));
          socket.emit('sync-step-3', {
            serverUpdate: Buffer.from(serverUpdate),
          });
        }
      } catch (err) {
        console.error('Error in sync-step-2:', err);
      }
    });

    // Client broadcasts live edits / incremental update
    socket.on('document-update', (update) => {
      if (!currentDocId) return;

      const docData = activeDocs.get(currentDocId);
      if (!docData) return;

      try {
        // Apply update to server doc
        Y.applyUpdate(docData.doc, new Uint8Array(update));
        docData.isDirty = true;

        // Broadcast raw update buffer to other clients in room
        socket.to(currentDocId).emit('document-update', update);
      } catch (err) {
        console.error('Error applying document update:', err);
      }
    });

    // Client broadcasts active cursor / presence updates
    socket.on('presence-update', (presenceData) => {
      if (!currentDocId) return;
      // Broadcast cursor coordinates, selections, colors to other clients
      socket.to(currentDocId).emit('presence-update', {
        socketId: socket.id,
        user: {
          _id: socket.user._id,
          username: socket.user.username,
        },
        cursor: presenceData.cursor, // e.g. { anchor: 10, head: 15, color: '#FF5733' }
      });
    });

    // Clean up connections
    const disconnectHandler = async () => {
      if (!currentDocId) return;

      const docData = activeDocs.get(currentDocId);
      if (docData) {
        docData.clients.delete(socket.id);

        // Notify other clients that this user has left
        socket.to(currentDocId).emit('user-left', {
          socketId: socket.id,
          userId: socket.user._id,
          username: socket.user.username,
        });

        // If no clients left, save document and clear from memory
        if (docData.clients.size === 0) {
          if (docData.isDirty) {
            await saveDocToDB(currentDocId, docData);
          }
          activeDocs.delete(currentDocId);
          console.log(`Document ${currentDocId} has 0 users, cleared memory cache.`);
        }
      }
      currentDocId = null;
    };

    socket.on('leave-document', disconnectHandler);
    socket.on('disconnect', disconnectHandler);
  });
};
