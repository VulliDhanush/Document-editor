import Document from '../models/Document.js';
import User from '../models/User.js';
import Version from '../models/Version.js';

// We will export a callback hook that the server can attach to trigger socket broadcasts
let socketIOInstance = null;
let activeDocsMap = null; // map of active Yjs docs

export const initControllerSockets = (io, activeDocs) => {
  socketIOInstance = io;
  activeDocsMap = activeDocs;
};

// @desc    Get all documents for logged-in user (owned or shared with)
// @route   GET /api/documents
// @access  Private
export const getDocuments = async (req, res) => {
  try {
    const documents = await Document.find({
      $or: [
        { owner: req.user._id },
        { 'collaborators.user': req.user._id },
      ],
    })
      .populate('owner', 'username email')
      .populate('collaborators.user', 'username email')
      .sort({ updatedAt: -1 });

    res.json(documents);
  } catch (error) {
    console.error('Error fetching documents:', error);
    res.status(500).json({ message: 'Server error fetching documents' });
  }
};

// @desc    Create a new document
// @route   POST /api/documents
// @access  Private
export const createDocument = async (req, res) => {
  const { title, template } = req.body;

  let initialContent = '';
  if (template === 'meeting') {
    initialContent = `# Meeting Notes\n\n**Date:** ${new Date().toLocaleDateString()}\n**Attendees:**\n- \n\n## Agenda\n1. \n\n## Discussion\n- \n\n## Action Items\n- [ ] `;
  } else if (template === 'proposal') {
    initialContent = `# Project Proposal\n\n## Overview\nProvide a brief summary of the project.\n\n## Objectives\n- Objective 1\n- Objective 2\n\n## Timeline\n- Phase 1: Planning\n- Phase 2: Implementation\n- Phase 3: Launch\n\n## Budget\n- `;
  } else if (template === 'markdown') {
    initialContent = `# Markdown Quick Reference\n\n## Headings\n# H1\n## H2\n### H3\n\n## Text Styling\n*Italic*, **Bold**, ~~Strikethrough~~\n\n## Lists\n1. First ordered item\n2. Second ordered item\n- Unordered item\n\n## Code\nInline \`code\` block:\n\`\`\`javascript\nconsole.log("Hello, World!");\n\`\`\`\n\n## Links & Images\n[Google](https://google.com)\n![Placeholder](https://picsum.photos/200/100)`;
  }

  try {
    const document = await Document.create({
      title: title || 'Untitled Document',
      content: initialContent,
      owner: req.user._id,
      collaborators: [],
    });

    res.status(201).json(document);
  } catch (error) {
    console.error('Error creating document:', error);
    res.status(500).json({ message: 'Server error creating document' });
  }
};

// @desc    Get single document details
// @route   GET /api/documents/:id
// @access  Private
export const getDocumentById = async (req, res) => {
  try {
    // req.document is populated by checkDocumentAccess middleware
    const document = await Document.findById(req.document._id)
      .populate('owner', 'username email')
      .populate('collaborators.user', 'username email');

    res.json({
      document,
      userRole: req.userRole, // 'owner', 'editor', or 'viewer'
    });
  } catch (error) {
    console.error('Error fetching document details:', error);
    res.status(500).json({ message: 'Server error fetching document details' });
  }
};

// @desc    Update document metadata (title)
// @route   PUT /api/documents/:id
// @access  Private
export const updateDocument = async (req, res) => {
  try {
    const { title } = req.body;

    if (title !== undefined) {
      req.document.title = title;
    }

    const updatedDoc = await req.document.save();
    
    // Broadcast metadata update to clients in the room
    if (socketIOInstance) {
      socketIOInstance.to(req.document._id.toString()).emit('document-metadata-updated', {
        title: updatedDoc.title,
      });
    }

    res.json(updatedDoc);
  } catch (error) {
    console.error('Error updating document:', error);
    res.status(500).json({ message: 'Server error updating document' });
  }
};

// @desc    Delete a document
// @route   DELETE /api/documents/:id
// @access  Private
export const deleteDocument = async (req, res) => {
  try {
    // Delete all associated versions first
    await Version.deleteMany({ document: req.document._id });
    
    // Delete the document
    await Document.findByIdAndDelete(req.document._id);

    // Notify sockets to disconnect
    if (socketIOInstance) {
      socketIOInstance.to(req.document._id.toString()).emit('document-deleted');
    }

    // Remove from memory cache if active
    if (activeDocsMap && activeDocsMap.has(req.document._id.toString())) {
      activeDocsMap.delete(req.document._id.toString());
    }

    res.json({ message: 'Document and its history deleted successfully' });
  } catch (error) {
    console.error('Error deleting document:', error);
    res.status(500).json({ message: 'Server error deleting document' });
  }
};

// @desc    Add collaborator to document by email
// @route   POST /api/documents/:id/collaborators
// @access  Private
export const addCollaborator = async (req, res) => {
  const { email, role } = req.body;

  if (!email) {
    return res.status(400).json({ message: 'Email is required' });
  }

  try {
    const userToInvite = await User.findOne({ email });

    if (!userToInvite) {
      return res.status(404).json({ message: 'User not found with this email' });
    }

    // Check if user is the owner
    if (req.document.owner.toString() === userToInvite._id.toString()) {
      return res.status(400).json({ message: 'User is the owner of this document' });
    }

    // Check if user is already a collaborator
    const isAlreadyCollaborator = req.document.collaborators.some(
      (c) => c.user.toString() === userToInvite._id.toString()
    );

    if (isAlreadyCollaborator) {
      return res.status(400).json({ message: 'User is already a collaborator' });
    }

    // Add collaborator
    req.document.collaborators.push({
      user: userToInvite._id,
      role: role || 'editor',
    });

    await req.document.save();

    const updatedDoc = await Document.findById(req.document._id)
      .populate('owner', 'username email')
      .populate('collaborators.user', 'username email');

    // Notify active clients in document room
    if (socketIOInstance) {
      socketIOInstance.to(req.document._id.toString()).emit('collaborators-updated', updatedDoc.collaborators);
    }

    res.json(updatedDoc);
  } catch (error) {
    console.error('Error adding collaborator:', error);
    res.status(500).json({ message: 'Server error adding collaborator' });
  }
};

// @desc    Remove collaborator from document
// @route   DELETE /api/documents/:id/collaborators/:userId
// @access  Private
export const removeCollaborator = async (req, res) => {
  try {
    const userIdToRemove = req.params.userId;

    // Check if collaborator exists
    const collaboratorIndex = req.document.collaborators.findIndex(
      (c) => c.user.toString() === userIdToRemove
    );

    if (collaboratorIndex === -1) {
      return res.status(404).json({ message: 'Collaborator not found' });
    }

    req.document.collaborators.splice(collaboratorIndex, 1);
    await req.document.save();

    const updatedDoc = await Document.findById(req.document._id)
      .populate('owner', 'username email')
      .populate('collaborators.user', 'username email');

    // Notify active clients in document room
    if (socketIOInstance) {
      // Send a specific kick event to the client who was removed
      socketIOInstance.to(req.document._id.toString()).emit('collaborator-removed', userIdToRemove);
      socketIOInstance.to(req.document._id.toString()).emit('collaborators-updated', updatedDoc.collaborators);
    }

    res.json(updatedDoc);
  } catch (error) {
    console.error('Error removing collaborator:', error);
    res.status(500).json({ message: 'Server error removing collaborator' });
  }
};

// @desc    Get version history for a document
// @route   GET /api/documents/:id/versions
// @access  Private
export const getDocumentVersions = async (req, res) => {
  try {
    const versions = await Version.find({ document: req.document._id })
      .populate('author', 'username email')
      .sort({ createdAt: -1 });

    res.json(versions);
  } catch (error) {
    console.error('Error fetching versions:', error);
    res.status(500).json({ message: 'Server error fetching versions' });
  }
};

// @desc    Create manual version snapshot
// @route   POST /api/documents/:id/versions
// @access  Private
export const createVersionSnapshot = async (req, res) => {
  const { title } = req.body;

  try {
    let currentYDocState = req.document.yDocState;
    let currentContent = req.document.content;

    // If the document is currently active in memory, get the latest state from memory
    if (activeDocsMap && activeDocsMap.has(req.document._id.toString())) {
      const activeDocData = activeDocsMap.get(req.document._id.toString());
      const { doc } = activeDocData;
      
      const Y = await import('yjs');
      const stateUpdate = Y.encodeStateAsUpdate(doc);
      currentYDocState = Buffer.from(stateUpdate);
      currentContent = doc.getText('markdown').toString();

      // Sync this latest memory state back to the database as well
      req.document.content = currentContent;
      req.document.yDocState = currentYDocState;
      await req.document.save();
    }

    if (!currentYDocState) {
      return res.status(400).json({ message: 'Cannot snapshot empty/uninitialized CRDT document' });
    }

    const newVersion = await Version.create({
      document: req.document._id,
      title: title || `Saved Version - ${new Date().toLocaleString()}`,
      content: currentContent,
      yDocState: currentYDocState,
      author: req.user._id,
    });

    const populatedVersion = await Version.findById(newVersion._id).populate('author', 'username email');

    res.status(201).json(populatedVersion);
  } catch (error) {
    console.error('Error creating version snapshot:', error);
    res.status(500).json({ message: 'Server error creating version snapshot' });
  }
};

// @desc    Rollback document to a previous version
// @route   POST /api/documents/:id/versions/:versionId/rollback
// @access  Private
export const rollbackDocument = async (req, res) => {
  try {
    const version = await Version.findOne({
      _id: req.params.versionId,
      document: req.document._id,
    });

    if (!version) {
      return res.status(404).json({ message: 'Version snapshot not found' });
    }

    // Set document state to match the version
    req.document.content = version.content;
    req.document.yDocState = version.yDocState;
    await req.document.save();

    // Remove from server memory so the next websocket client load fetches the database state
    if (activeDocsMap && activeDocsMap.has(req.document._id.toString())) {
      activeDocsMap.delete(req.document._id.toString());
    }

    // Broadcast a rollback event. Sockets in the room will receive this and reload their text editors.
    if (socketIOInstance) {
      socketIOInstance.to(req.document._id.toString()).emit('document-rolled-back', {
        content: version.content,
      });
    }

    res.json({ message: 'Document rolled back successfully', content: version.content });
  } catch (error) {
    console.error('Error during rollback:', error);
    res.status(500).json({ message: 'Server error during rollback' });
  }
};
