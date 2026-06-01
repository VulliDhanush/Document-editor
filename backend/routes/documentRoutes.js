import express from 'express';
import {
  getDocuments,
  createDocument,
  getDocumentById,
  updateDocument,
  deleteDocument,
  addCollaborator,
  removeCollaborator,
  getDocumentVersions,
  createVersionSnapshot,
  rollbackDocument,
} from '../controllers/documentController.js';
import { protect } from '../middleware/authMiddleware.js';
import {
  checkDocumentAccess,
  requireEditorAccess,
  requireOwnerAccess,
} from '../middleware/accessMiddleware.js';

const router = express.Router();

// Apply auth protection to all routes
router.use(protect);

router.route('/')
  .get(getDocuments)
  .post(createDocument);

router.route('/:id')
  .get(checkDocumentAccess, getDocumentById)
  .put(checkDocumentAccess, requireEditorAccess, updateDocument)
  .delete(checkDocumentAccess, requireOwnerAccess, deleteDocument);

router.route('/:id/collaborators')
  .post(checkDocumentAccess, requireEditorAccess, addCollaborator);

router.route('/:id/collaborators/:userId')
  .delete(checkDocumentAccess, requireEditorAccess, removeCollaborator);

router.route('/:id/versions')
  .get(checkDocumentAccess, getDocumentVersions)
  .post(checkDocumentAccess, requireEditorAccess, createVersionSnapshot);

router.route('/:id/versions/:versionId/rollback')
  .post(checkDocumentAccess, requireEditorAccess, rollbackDocument);

export default router;
