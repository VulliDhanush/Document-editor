import Document from '../models/Document.js';

export const checkDocumentAccess = async (req, res, next) => {
  try {
    const documentId = req.params.id || req.params.documentId;
    
    if (!documentId) {
      return res.status(400).json({ message: 'Document ID is required' });
    }

    const document = await Document.findById(documentId);

    if (!document) {
      return res.status(404).json({ message: 'Document not found' });
    }

    // Check if user is the owner
    if (document.owner.toString() === req.user._id.toString()) {
      req.document = document;
      req.userRole = 'owner';
      return next();
    }

    // Check if user is a collaborator
    const collaborator = document.collaborators.find(
      (c) => c.user.toString() === req.user._id.toString()
    );

    if (collaborator) {
      req.document = document;
      req.userRole = collaborator.role; // 'editor' or 'viewer'
      return next();
    }

    // If not owner and not collaborator
    return res.status(403).json({ message: 'Access denied. You are not a collaborator on this document' });
  } catch (error) {
    console.error('Error in document access middleware:', error);
    res.status(500).json({ message: 'Server error check document access' });
  }
};

export const requireEditorAccess = (req, res, next) => {
  if (req.userRole === 'owner' || req.userRole === 'editor') {
    next();
  } else {
    res.status(403).json({ message: 'Access denied. You only have viewer permissions' });
  }
};

export const requireOwnerAccess = (req, res, next) => {
  if (req.userRole === 'owner') {
    next();
  } else {
    res.status(403).json({ message: 'Access denied. Only the owner can perform this action' });
  }
};
