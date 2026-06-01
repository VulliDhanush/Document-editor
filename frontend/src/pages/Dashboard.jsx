import React, { useState, useEffect, useContext } from 'react';
import { AuthContext } from '../context/AuthContext';
import { 
  Plus, Search, FileText, Calendar, Compass, 
  Trash2, LogOut, ChevronRight, Share2, Shield 
} from 'lucide-react';

const Dashboard = ({ onSelectDocument }) => {
  const { logout, getHeaders, API_URL, user } = useContext(AuthContext);
  const [documents, setDocuments] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newDocTitle, setNewDocTitle] = useState('');
  const [selectedTemplate, setSelectedTemplate] = useState('blank');

  // Load documents
  const fetchDocuments = async () => {
    try {
      const res = await fetch(`${API_URL}/documents`, {
        headers: getHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        setDocuments(data);
      }
    } catch (err) {
      console.error('Error fetching documents:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDocuments();
  }, []);

  // Create new document
  const handleCreateDocument = async (e) => {
    e.preventDefault();
    try {
      const res = await fetch(`${API_URL}/documents`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({
          title: newDocTitle || 'Untitled Document',
          template: selectedTemplate,
        }),
      });

      if (res.ok) {
        const newDoc = await res.json();
        setShowCreateModal(false);
        setNewDocTitle('');
        onSelectDocument(newDoc._id);
      }
    } catch (err) {
      console.error('Error creating document:', err);
    }
  };

  // Delete document
  const handleDeleteDocument = async (e, id) => {
    e.stopPropagation(); // prevent opening editor
    if (!window.confirm('Are you sure you want to delete this document and all its versions?')) {
      return;
    }

    try {
      const res = await fetch(`${API_URL}/documents/${id}`, {
        method: 'DELETE',
        headers: getHeaders(),
      });

      if (res.ok) {
        setDocuments(documents.filter((doc) => doc._id !== id));
      }
    } catch (err) {
      console.error('Error deleting document:', err);
    }
  };

  // Quick create from template
  const handleTemplateClick = async (templateName) => {
    let defaultTitle = 'Untitled Document';
    if (templateName === 'meeting') defaultTitle = 'Meeting Notes';
    if (templateName === 'proposal') defaultTitle = 'Project Proposal';
    if (templateName === 'markdown') defaultTitle = 'Markdown Reference';

    try {
      const res = await fetch(`${API_URL}/documents`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({
          title: defaultTitle,
          template: templateName,
        }),
      });

      if (res.ok) {
        const newDoc = await res.json();
        onSelectDocument(newDoc._id);
      }
    } catch (err) {
      console.error('Error creating template document:', err);
    }
  };

  // Filter docs based on search
  const filteredDocs = documents.filter((doc) =>
    doc.title.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="dashboard-container">
      {/* Top Header */}
      <div className="dashboard-header">
        <div>
          <h1 style={{ fontSize: '2.25rem', marginBottom: '8px' }}>
            Welcome, <span className="text-gradient">{user?.username}</span>
          </h1>
          <p style={{ color: 'var(--text-secondary)' }}>
            Create and edit collaborative Markdown documents in real time.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '12px' }}>
          <button className="btn btn-secondary" onClick={logout} style={{ height: '42px' }}>
            <LogOut size={16} />
            <span>Sign Out</span>
          </button>
        </div>
      </div>

      {/* Templates Section */}
      <div className="templates-section">
        <h3 className="templates-title">
          <Shield size={18} className="text-gradient" />
          <span>Start a New Document</span>
        </h3>
        <div className="templates-grid">
          <div className="template-card glass-panel" onClick={() => handleTemplateClick('blank')}>
            <div className="template-icon-box">
              <Plus size={20} />
            </div>
            <div>
              <div className="template-name">Blank Document</div>
              <div className="template-desc">Create from scratch</div>
            </div>
          </div>

          <div className="template-card glass-panel" onClick={() => handleTemplateClick('meeting')}>
            <div className="template-icon-box">
              <Calendar size={20} />
            </div>
            <div>
              <div className="template-name">Meeting Notes</div>
              <div className="template-desc">Structured logs & todo checklist</div>
            </div>
          </div>

          <div className="template-card glass-panel" onClick={() => handleTemplateClick('proposal')}>
            <div className="template-icon-box">
              <Compass size={20} />
            </div>
            <div>
              <div className="template-name">Project Proposal</div>
              <div className="template-desc">Overview, budget & objectives</div>
            </div>
          </div>

          <div className="template-card glass-panel" onClick={() => handleTemplateClick('markdown')}>
            <div className="template-icon-box">
              <FileText size={20} />
            </div>
            <div>
              <div className="template-name">Markdown Guide</div>
              <div className="template-desc">Formatting references & guide</div>
            </div>
          </div>
        </div>
      </div>

      {/* Documents List Section */}
      <div className="docs-section-header">
        <h2 style={{ fontSize: '1.5rem' }}>Your Workspaces</h2>
        <button className="btn btn-primary" onClick={() => { setSelectedTemplate('blank'); setShowCreateModal(true); }}>
          <Plus size={16} />
          <span>New Document</span>
        </button>
      </div>

      {/* Search Bar */}
      <div className="dashboard-search-bar">
        <div className="search-input-wrapper">
          <Search size={18} className="search-icon" />
          <input
            type="text"
            placeholder="Search documents by title..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="input-field"
          />
        </div>
      </div>

      {/* Documents Grid */}
      {loading ? (
        <div style={{ textAlign: 'center', padding: '50px', color: 'var(--text-secondary)' }}>
          Loading your workspaces...
        </div>
      ) : filteredDocs.length === 0 ? (
        <div className="glass-panel no-docs">
          <FileText size={48} style={{ color: 'var(--text-muted)', marginBottom: '15px' }} />
          <p style={{ fontSize: '1.1rem', marginBottom: '10px' }}>No documents found</p>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', marginBottom: '20px' }}>
            {searchQuery ? "No matches found for your search." : "You haven't created any documents yet."}
          </p>
          {!searchQuery && (
            <button className="btn btn-primary" onClick={() => setShowCreateModal(true)}>
              Create Your First Document
            </button>
          )}
        </div>
      ) : (
        <div className="docs-grid">
          {filteredDocs.map((doc) => {
            const isOwner = doc.owner?._id === user?._id;
            const userCollaborator = doc.collaborators?.find((c) => c.user?._id === user?._id);
            const userRole = isOwner ? 'owner' : (userCollaborator?.role || 'editor');

            return (
              <div 
                key={doc._id} 
                className="doc-card glass-panel"
                onClick={() => onSelectDocument(doc._id)}
              >
                <div className="doc-card-top">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px' }}>
                    <span className={`doc-role-badge badge-${userRole}`}>
                      {userRole}
                    </span>
                    <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                      {new Date(doc.updatedAt).toLocaleDateString()}
                    </span>
                  </div>
                  <h3 className="doc-card-title" title={doc.title}>
                    {doc.title}
                  </h3>
                  <p className="doc-card-meta">
                    <FileText size={12} />
                    <span>{doc.content?.length || 0} characters</span>
                  </p>
                </div>
                
                <div className="doc-card-bottom">
                  <div className="doc-card-owner-info">
                    {isOwner ? 'You own this' : `Owner: ${doc.owner?.username}`}
                  </div>
                  <div className="doc-card-actions">
                    {isOwner && (
                      <button 
                        className="btn btn-secondary btn-icon btn-danger" 
                        onClick={(e) => handleDeleteDocument(e, doc._id)}
                        title="Delete Workspace"
                        style={{ borderRadius: '8px' }}
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                    <button className="btn btn-secondary btn-icon" style={{ borderRadius: '8px', borderColor: 'var(--border-glass-focus)' }}>
                      <ChevronRight size={15} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Creation Modal */}
      {showCreateModal && (
        <div className="modal-overlay">
          <form onSubmit={handleCreateDocument} className="modal-card glass-panel">
            <div className="modal-header">
              <h3 className="modal-title">Create New Document</h3>
              <button 
                type="button" 
                className="btn btn-secondary btn-icon" 
                onClick={() => setShowCreateModal(false)}
                style={{ width: '32px', height: '32px' }}
              >
                &times;
              </button>
            </div>
            
            <div className="modal-body">
              <div className="input-group">
                <label>Document Title</label>
                <input
                  type="text"
                  placeholder="e.g. Q3 Sales Report"
                  value={newDocTitle}
                  onChange={(e) => setNewDocTitle(e.target.value)}
                  className="input-field"
                  autoFocus
                />
              </div>

              <div className="input-group">
                <label>Choose a Template</label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginTop: '5px' }}>
                  <div 
                    className={`btn btn-secondary ${selectedTemplate === 'blank' ? 'active' : ''}`}
                    onClick={() => setSelectedTemplate('blank')}
                    type="button"
                    style={{ 
                      borderColor: selectedTemplate === 'blank' ? 'var(--color-primary)' : 'var(--border-glass)',
                      background: selectedTemplate === 'blank' ? 'rgba(69, 243, 255, 0.05)' : 'rgba(255,255,255,0.02)'
                    }}
                  >
                    Blank
                  </div>
                  <div 
                    className={`btn btn-secondary ${selectedTemplate === 'meeting' ? 'active' : ''}`}
                    onClick={() => setSelectedTemplate('meeting')}
                    type="button"
                    style={{ 
                      borderColor: selectedTemplate === 'meeting' ? 'var(--color-primary)' : 'var(--border-glass)',
                      background: selectedTemplate === 'meeting' ? 'rgba(69, 243, 255, 0.05)' : 'rgba(255,255,255,0.02)'
                    }}
                  >
                    Meeting Notes
                  </div>
                  <div 
                    className={`btn btn-secondary ${selectedTemplate === 'proposal' ? 'active' : ''}`}
                    onClick={() => setSelectedTemplate('proposal')}
                    type="button"
                    style={{ 
                      borderColor: selectedTemplate === 'proposal' ? 'var(--color-primary)' : 'var(--border-glass)',
                      background: selectedTemplate === 'proposal' ? 'rgba(69, 243, 255, 0.05)' : 'rgba(255,255,255,0.02)'
                    }}
                  >
                    Project Proposal
                  </div>
                  <div 
                    className={`btn btn-secondary ${selectedTemplate === 'markdown' ? 'active' : ''}`}
                    onClick={() => setSelectedTemplate('markdown')}
                    type="button"
                    style={{ 
                      borderColor: selectedTemplate === 'markdown' ? 'var(--color-primary)' : 'var(--border-glass)',
                      background: selectedTemplate === 'markdown' ? 'rgba(69, 243, 255, 0.05)' : 'rgba(255,255,255,0.02)'
                    }}
                  >
                    Markdown Guide
                  </div>
                </div>
              </div>
            </div>

            <div className="modal-footer">
              <button 
                type="button" 
                className="btn btn-secondary" 
                onClick={() => setShowCreateModal(false)}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary">
                Create Workspace
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default Dashboard;
