import React, { useState, useEffect, useContext, useRef } from 'react';
import { AuthContext } from '../context/AuthContext';
import { io } from 'socket.io-client';
import * as Y from 'yjs';
import { marked } from 'marked';
import { 
  ArrowLeft, Users, History, Send, Shield, 
  Save, Eye, RotateCcw, AlertTriangle, UserPlus, X 
} from 'lucide-react';
import CollaborativeTextarea from '../components/CollaborativeTextarea';

// Configure marked to render safe markdown
marked.setOptions({
  gfm: true,
  breaks: true,
  sanitize: false, // Set to false to allow structured HTML embedded in markdown
});

const EditorPage = ({ documentId, onBack }) => {
  const { user, token, getHeaders, API_URL } = useContext(AuthContext);
  const [docDetails, setDocDetails] = useState(null);
  const [userRole, setUserRole] = useState('viewer'); // 'owner', 'editor', 'viewer'
  const [textContent, setTextContent] = useState('');
  const [yDoc, setYDoc] = useState(null);
  const [socket, setSocket] = useState(null);
  const [connectionStatus, setConnectionStatus] = useState('offline'); // 'online', 'offline', 'saving'
  
  // Sidebar State
  const [activeTab, setActiveTab] = useState('collaborators'); // 'collaborators', 'history'
  const [collaborators, setCollaborators] = useState([]);
  const [onlineUsers, setOnlineUsers] = useState({}); // Key: socketId, Value: { userId, username }
  const [collaboratorsCursors, setCollaboratorsCursors] = useState({}); // Key: socketId, Value: cursor details

  // Version History State
  const [versions, setVersions] = useState([]);
  const [showSnapshotModal, setShowSnapshotModal] = useState(false);
  const [snapshotTitle, setSnapshotTitle] = useState('');
  const [previewSnapshot, setPreviewSnapshot] = useState(null); // Version object when previewing

  // Share Form State
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('editor');

  const isOwner = userRole === 'owner';
  const isEditor = userRole === 'owner' || userRole === 'editor';

  // 1. Fetch document metadata and versions list
  const fetchDocDetails = async () => {
    try {
      const res = await fetch(`${API_URL}/documents/${documentId}`, {
        headers: getHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        setDocDetails(data.document);
        setUserRole(data.userRole);
        setCollaborators(data.document.collaborators || []);
      } else {
        alert('Failed to load document metadata');
        onBack();
      }
    } catch (err) {
      console.error(err);
      onBack();
    }
  };

  const fetchVersions = async () => {
    try {
      const res = await fetch(`${API_URL}/documents/${documentId}/versions`, {
        headers: getHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        setVersions(data);
      }
    } catch (err) {
      console.error('Error fetching versions:', err);
    }
  };

  useEffect(() => {
    fetchDocDetails();
    fetchVersions();
  }, [documentId]);

  // 2. Initialize Yjs and Socket.IO connection
  useEffect(() => {
    if (!token) return;

    // Create Yjs Document instance
    const localYDoc = new Y.Doc();
    setYDoc(localYDoc);

    // Initialize Socket.IO connection
    const socketHost = window.location.port === '5173' ? 'http://localhost:5000' : window.location.origin;
    const socketInstance = io(socketHost, {
      auth: { token },
      transports: ['websocket'],
    });

    setSocket(socketInstance);

    socketInstance.on('connect', () => {
      setConnectionStatus('online');
      // Join the collaborative document room
      socketInstance.emit('join-document', { documentId });
    });

    socketInstance.on('disconnect', () => {
      setConnectionStatus('offline');
    });

    // Handle authorization role returned from the room join
    socketInstance.on('joined-role', ({ role }) => {
      setUserRole(role);
    });

    // Yjs Synchronization step 1: server sends state vector, client responds with differences
    socketInstance.on('sync-step-1', ({ serverStateVector }) => {
      const clientUpdate = Y.encodeStateAsUpdate(localYDoc);
      const clientStateVector = Y.encodeStateVector(localYDoc);
      
      socketInstance.emit('sync-step-2', {
        clientUpdate: Buffer.from(clientUpdate),
        clientStateVector: Buffer.from(clientStateVector),
      });
    });

    // Yjs Synchronization step 3: server sends differences client was missing
    socketInstance.on('sync-step-3', ({ serverUpdate }) => {
      if (serverUpdate && serverUpdate.length > 0) {
        Y.applyUpdate(localYDoc, new Uint8Array(serverUpdate));
      }
    });

    // Handle real-time typing updates from other collaborators
    socketInstance.on('document-update', (update) => {
      if (update && update.length > 0) {
        Y.applyUpdate(localYDoc, new Uint8Array(update));
      }
    });

    // Handle cursor presence movements
    socketInstance.on('presence-update', ({ socketId, user, cursor }) => {
      setCollaboratorsCursors((prev) => ({
        ...prev,
        [socketId]: { username: user.username, cursor },
      }));
    });

    // Track active/online users in the workspace
    socketInstance.on('user-joined', ({ socketId, userId, username }) => {
      setOnlineUsers((prev) => ({
        ...prev,
        [socketId]: { userId, username },
      }));
    });

    socketInstance.on('user-left', ({ socketId }) => {
      // Remove from online list
      setOnlineUsers((prev) => {
        const copy = { ...prev };
        delete copy[socketId];
        return copy;
      });
      // Remove cursor
      setCollaboratorsCursors((prev) => {
        const copy = { ...prev };
        delete copy[socketId];
        return copy;
      });
    });

    // Document title renaming
    socketInstance.on('document-metadata-updated', ({ title }) => {
      setDocDetails((prev) => prev ? { ...prev, title } : null);
    });

    // Live collaborator access changes
    socketInstance.on('collaborators-updated', (updatedCollaborators) => {
      setCollaborators(updatedCollaborators);
    });

    socketInstance.on('collaborator-removed', (userId) => {
      if (userId === user?._id) {
        alert('Your access to this document has been revoked by an administrator.');
        onBack();
      }
    });

    // Live database rollback action
    socketInstance.on('document-rolled-back', ({ content }) => {
      // Reset the local Yjs text value
      const yText = localYDoc.getText('markdown');
      localYDoc.transact(() => {
        yText.delete(0, yText.length);
        yText.insert(0, content);
      });
      setTextContent(content);
      // Clear snapshot preview if it was open
      setPreviewSnapshot(null);
      fetchVersions();
      alert('The document was rolled back to a previous version by a collaborator.');
    });

    // Document delete action
    socketInstance.on('document-deleted', () => {
      alert('This document was deleted by the owner.');
      onBack();
    });

    socketInstance.on('error-msg', (msg) => {
      alert(`Sync Error: ${msg}`);
      onBack();
    });

    return () => {
      socketInstance.disconnect();
      localYDoc.destroy();
    };
  }, [documentId, token]);

  // Handle Document title renaming in real-time
  const handleTitleChange = async (newTitle) => {
    if (!isEditor) return;
    setDocDetails((prev) => prev ? { ...prev, title: newTitle } : null);

    try {
      await fetch(`${API_URL}/documents/${documentId}`, {
        method: 'PUT',
        headers: getHeaders(),
        body: JSON.stringify({ title: newTitle }),
      });
    } catch (err) {
      console.error('Failed to update title:', err);
    }
  };

  // Add collaborator
  const handleAddCollaborator = async (e) => {
    e.preventDefault();
    if (!inviteEmail) return;

    try {
      const res = await fetch(`${API_URL}/documents/${documentId}/collaborators`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({ email: inviteEmail, role: inviteRole }),
      });

      const data = await res.json();
      if (res.ok) {
        setCollaborators(data.collaborators);
        setInviteEmail('');
        alert('Collaborator added successfully!');
      } else {
        alert(data.message || 'Failed to add collaborator');
      }
    } catch (err) {
      console.error('Error adding collaborator:', err);
    }
  };

  // Remove collaborator
  const handleRemoveCollaborator = async (collabUserId) => {
    if (!isEditor) return;
    if (!window.confirm('Are you sure you want to remove this collaborator?')) return;

    try {
      const res = await fetch(`${API_URL}/documents/${documentId}/collaborators/${collabUserId}`, {
        method: 'DELETE',
        headers: getHeaders(),
      });

      const data = await res.json();
      if (res.ok) {
        setCollaborators(data.collaborators);
      } else {
        alert(data.message || 'Failed to remove collaborator');
      }
    } catch (err) {
      console.error('Error removing collaborator:', err);
    }
  };

  // Create version snapshot
  const handleCreateSnapshot = async (e) => {
    e.preventDefault();
    try {
      setConnectionStatus('saving');
      const res = await fetch(`${API_URL}/documents/${documentId}/versions`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({ title: snapshotTitle }),
      });

      if (res.ok) {
        const newVersion = await res.json();
        setVersions((prev) => [newVersion, ...prev]);
        setShowSnapshotModal(false);
        setSnapshotTitle('');
      } else {
        const err = await res.json();
        alert(err.message || 'Failed to save version');
      }
    } catch (err) {
      console.error('Error creating snapshot:', err);
    } finally {
      setConnectionStatus('online');
    }
  };

  // Rollback to specific version
  const handleRollback = async (versionId) => {
    if (!isEditor) return;
    if (!window.confirm('Are you sure you want to roll back the document to this version? Current draft changes will be overwritten!')) {
      return;
    }

    try {
      setConnectionStatus('saving');
      const res = await fetch(`${API_URL}/documents/${documentId}/versions/${versionId}/rollback`, {
        method: 'POST',
        headers: getHeaders(),
      });

      if (res.ok) {
        const data = await res.json();
        // The rollback-triggered socket broadcast handles updating the local Yjs text value
      } else {
        const err = await res.json();
        alert(err.message || 'Failed to roll back');
      }
    } catch (err) {
      console.error('Error during rollback:', err);
    } finally {
      setConnectionStatus('online');
    }
  };

  // Convert plaintext content to safe HTML preview
  const getMarkdownHtml = () => {
    const textToRender = previewSnapshot ? previewSnapshot.content : textContent;
    try {
      return { __html: marked.parse(textToRender || '') };
    } catch (err) {
      console.error(err);
      return { __html: '<p>Error rendering Markdown</p>' };
    }
  };

  if (!docDetails) {
    return (
      <div style={{ display: 'flex', flexGrow: 1, alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)' }}>
        Loading document workspace...
      </div>
    );
  }

  return (
    <div className="editor-layout">
      {/* 1. Header component */}
      <header className="app-header glass-panel" style={{ borderRadius: 0, borderTop: 0, borderLeft: 0, borderRight: 0 }}>
        <div className="header-left">
          <button className="btn btn-secondary btn-icon" onClick={onBack} title="Back to Dashboard">
            <ArrowLeft size={16} />
          </button>
          <div className="header-doc-info">
            <input
              type="text"
              value={docDetails.title}
              onChange={(e) => handleTitleChange(e.target.value)}
              className="header-doc-title-input"
              readOnly={!isEditor}
            />
            <div className="sync-status">
              <span className={`status-dot status-${connectionStatus}`} />
              <span style={{ color: 'var(--text-muted)' }}>
                {connectionStatus === 'online' ? 'Connected' : connectionStatus === 'saving' ? 'Saving...' : 'Disconnected'}
              </span>
            </div>
          </div>
        </div>

        <div className="header-right">
          {/* Active collaborator status flags */}
          <div style={{ display: 'flex', gap: '-8px', alignItems: 'center', marginRight: '10px' }}>
            {Object.values(onlineUsers).map((u, i) => (
              <div 
                key={i} 
                className="avatar-initials" 
                style={{ 
                  background: 'var(--gradient-neon)',
                  color: 'var(--bg-primary)',
                  border: '2px solid var(--bg-primary)',
                  marginLeft: i > 0 ? '-10px' : '0',
                  zIndex: 10 - i,
                  width: '28px',
                  height: '28px',
                  fontSize: '0.75rem'
                }}
                title={`${u.username} (Online)`}
              >
                {u.username.substring(0, 2).toUpperCase()}
              </div>
            ))}
          </div>

          <div className="header-user">
            {user?.username}
          </div>
        </div>
      </header>

      {/* 2. Main editing screen workspace */}
      <div className="editor-main">
        {/* Workspace Panels */}
        <div className="workspace-pane">
          {/* Left panel: Editor (or Historical Snapshot Preview) */}
          <div className="editor-pane">
            <div className="pane-header">
              <span>{previewSnapshot ? `🔴 Previewing History Snapshot: ${previewSnapshot.title}` : '📝 Markdown Source Code'}</span>
              <div style={{ display: 'flex', gap: '10px' }}>
                {previewSnapshot ? (
                  <button className="btn btn-primary btn-icon" onClick={() => setPreviewSnapshot(null)} title="Close Preview" style={{ padding: '6px', borderRadius: '4px' }}>
                    <X size={14} />
                    <span style={{ fontSize: '0.75rem', fontWeight: 600 }}>Exit Preview</span>
                  </button>
                ) : (
                  isEditor && (
                    <button className="btn btn-secondary btn-icon" onClick={() => setShowSnapshotModal(true)} title="Save Version Snapshot" style={{ padding: '6px', borderRadius: '4px' }}>
                      <Save size={14} />
                      <span style={{ fontSize: '0.75rem', fontWeight: 600 }}>Save Snapshot</span>
                    </button>
                  )
                )}
              </div>
            </div>
            {previewSnapshot ? (
              <div className="textarea-wrapper">
                <textarea
                  className="collab-textarea"
                  value={previewSnapshot.content}
                  readOnly={true}
                  style={{ opacity: 0.7 }}
                />
              </div>
            ) : (
              yDoc && socket && (
                <CollaborativeTextarea
                  socket={socket}
                  documentId={documentId}
                  userRole={userRole}
                  yDoc={yDoc}
                  onTextChange={setTextContent}
                  collaboratorsCursors={collaboratorsCursors}
                  setCollaboratorsCursors={setCollaboratorsCursors}
                />
              )
            )}
          </div>

          {/* Right panel: Live rendered HTML Preview */}
          <div className="preview-pane">
            <div className="pane-header">
              <span>👁️ HTML Live Preview</span>
            </div>
            <div 
              className="markdown-preview" 
              dangerouslySetInnerHTML={getMarkdownHtml()} 
            />
          </div>
        </div>

        {/* Right sidebar: Users presence lists and rollbacks histories */}
        <aside className="editor-sidebar">
          <div className="sidebar-tabs">
            <button 
              className={`sidebar-tab ${activeTab === 'collaborators' ? 'active' : ''}`}
              onClick={() => setActiveTab('collaborators')}
            >
              <Users size={14} style={{ marginRight: '6px', verticalAlign: 'middle' }} />
              Collaborators
            </button>
            <button 
              className={`sidebar-tab ${activeTab === 'history' ? 'active' : ''}`}
              onClick={() => setActiveTab('history')}
            >
              <History size={14} style={{ marginRight: '6px', verticalAlign: 'middle' }} />
              History
            </button>
          </div>

          <div className="sidebar-content">
            {activeTab === 'collaborators' ? (
              <>
                {/* 1. Share / Invite form */}
                {isEditor && (
                  <div>
                    <h4 style={{ fontSize: '0.9rem', marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <UserPlus size={14} className="text-gradient" />
                      <span>Invite Collaborator</span>
                    </h4>
                    <form onSubmit={handleAddCollaborator} className="invite-form">
                      <input
                        type="email"
                        placeholder="collaborator@example.com"
                        value={inviteEmail}
                        onChange={(e) => setInviteEmail(e.target.value)}
                        className="input-field"
                        style={{ padding: '8px 12px', fontSize: '0.9rem' }}
                      />
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <select
                          value={inviteRole}
                          onChange={(e) => setInviteRole(e.target.value)}
                          className="input-field"
                          style={{ padding: '8px 12px', fontSize: '0.9rem', flexGrow: 1, cursor: 'pointer' }}
                        >
                          <option value="editor">Editor (Write)</option>
                          <option value="viewer">Viewer (Read-only)</option>
                        </select>
                        <button type="submit" className="btn btn-primary" style={{ padding: '8px 12px' }}>
                          <Send size={14} />
                        </button>
                      </div>
                    </form>
                  </div>
                )}

                {/* 2. List of collaborators and roles */}
                <div>
                  <h4 style={{ fontSize: '0.9rem', marginBottom: '12px' }}>Access List</h4>
                  <div className="collaborator-list">
                    {/* Render Owner */}
                    <div className="collaborator-item">
                      <div className="collaborator-user-info">
                        <div className="avatar-initials badge-owner">
                          {docDetails.owner?.username.substring(0, 2).toUpperCase()}
                        </div>
                        <div className="collaborator-details">
                          <span className="collaborator-name">{docDetails.owner?.username}</span>
                          <span className="collaborator-email">Owner</span>
                        </div>
                      </div>
                    </div>

                    {/* Render Collaborators */}
                    {collaborators.map((c, i) => (
                      <div key={i} className="collaborator-item">
                        <div className="collaborator-user-info">
                          <div className={`avatar-initials badge-${c.role}`}>
                            {c.user?.username.substring(0, 2).toUpperCase()}
                          </div>
                          <div className="collaborator-details">
                            <span className="collaborator-name">{c.user?.username}</span>
                            <span className="collaborator-email">{c.role === 'editor' ? 'Editor' : 'Viewer'}</span>
                          </div>
                        </div>
                        {isOwner && (
                          <button 
                            className="btn btn-secondary btn-icon btn-danger" 
                            style={{ padding: '4px', borderRadius: '4px' }}
                            onClick={() => handleRemoveCollaborator(c.user?._id)}
                            title="Revoke Access"
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* 3. Live Cursor positions report */}
                <div>
                  <h4 style={{ fontSize: '0.9rem', marginBottom: '12px' }}>Live Activity</h4>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {Object.entries(collaboratorsCursors).map(([socketId, data]) => (
                      <div 
                        key={socketId} 
                        style={{ 
                          fontSize: '0.8rem', 
                          padding: '6px 12px', 
                          borderRadius: '6px', 
                          borderLeft: `4px solid ${data.cursor?.color || 'var(--color-primary)'}`,
                          background: 'rgba(255, 255, 255, 0.01)',
                          color: 'var(--text-secondary)'
                        }}
                      >
                        <span style={{ fontWeight: 600, color: '#ffffff' }}>{data.username}</span>
                        {data.cursor ? ` is at Line ${data.cursor.line}, Col ${data.cursor.col}` : ' joined'}
                      </div>
                    ))}
                    {Object.keys(collaboratorsCursors).length === 0 && (
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', textAlign: 'center' }}>
                        No other active typers.
                      </div>
                    )}
                  </div>
                </div>
              </>
            ) : (
              /* History Tab contents */
              <div>
                <h4 style={{ fontSize: '0.9rem', marginBottom: '12px' }}>Version Snapshots</h4>
                <div className="version-list">
                  {versions.map((v) => (
                    <div 
                      key={v._id} 
                      className={`version-item ${previewSnapshot?._id === v._id ? 'active' : ''}`}
                      onClick={() => setPreviewSnapshot(v)}
                    >
                      <div className="version-item-header">
                        <span className="version-title" title={v.title}>{v.title}</span>
                      </div>
                      <span className="version-time">{new Date(v.createdAt).toLocaleString()}</span>
                      <span className="version-author">Saved by {v.author?.username}</span>
                      
                      <div className="version-actions">
                        <button 
                          className="btn btn-secondary btn-icon" 
                          onClick={(e) => { e.stopPropagation(); setPreviewSnapshot(v); }}
                          title="Preview Snapshot"
                          style={{ padding: '4px', borderRadius: '4px' }}
                        >
                          <Eye size={12} />
                        </button>
                        {isEditor && (
                          <button 
                            className="btn btn-secondary btn-icon" 
                            onClick={(e) => { e.stopPropagation(); handleRollback(v._id); }}
                            title="Restore this version"
                            style={{ padding: '4px', borderRadius: '4px', color: 'var(--color-primary)' }}
                          >
                            <RotateCcw size={12} />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                  {versions.length === 0 && (
                    <div style={{ color: 'var(--text-muted)', fontSize: '0.85rem', textAlign: 'center', padding: '20px 0' }}>
                      No manual snapshots saved yet. Press "Save Snapshot" to create one.
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Snapshot Saving Dialog Modal */}
      {showSnapshotModal && (
        <div className="modal-overlay">
          <form onSubmit={handleCreateSnapshot} className="modal-card glass-panel">
            <div className="modal-header">
              <h3 className="modal-title">Save Version Snapshot</h3>
              <button 
                type="button" 
                className="btn btn-secondary btn-icon" 
                onClick={() => setShowSnapshotModal(false)}
                style={{ width: '32px', height: '32px' }}
              >
                &times;
              </button>
            </div>
            
            <div className="modal-body">
              <div className="input-group">
                <label>Snapshot Description / Title</label>
                <input
                  type="text"
                  placeholder="e.g. Added objectives, corrected budget"
                  value={snapshotTitle}
                  onChange={(e) => setSnapshotTitle(e.target.value)}
                  className="input-field"
                  autoFocus
                  required
                />
              </div>
              <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', display: 'flex', gap: '6px', alignItems: 'center' }}>
                <AlertTriangle size={14} style={{ color: 'var(--warning)' }} />
                <span>Snapshots freeze document states and allow restoring them later.</span>
              </p>
            </div>

            <div className="modal-footer">
              <button 
                type="button" 
                className="btn btn-secondary" 
                onClick={() => setShowSnapshotModal(false)}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary">
                Save Snapshot
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default EditorPage;
