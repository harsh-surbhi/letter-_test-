import { Router } from 'express';
import multer from 'multer';
import { authMiddleware } from '../middleware/auth.js';
import {
  approveLetter,
  createLetter,
  deleteSignatorySignature,
  deleteLetter,
  createLetterTemplate,
  downloadLetterDocx,
  getLetter,
  getLetterStats,
  getLetterAuditLogs,
  getSignatorySignature,
  getLetterTemplate,
  getLetterTemplateById,
  listLetterTemplates,
  listLetters,
  listAuthorizedSignatories,
  listSignatureManagementUsers,
  listPendingApprovalLetters,
  listRoleAssignments,
  listSignatoryOptions,
  rejectLetter,
  saveSignatorySignature,
  updateLetterTemplate,
  uploadLetterMappedPdf,
  downloadLetterMappedPdf,
  listLetterPdfUploads,
  downloadLetterPdfUpload,
  updateRoleAssignment,
  updateLetter,
  verifyQRToken,
  getLetterAccessLogs,
  checkLetterName,
} from '../controllers/letters.js';

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 100 * 1024 * 1024,
  },
});

// Public route (no login required)
router.get('/qr/verify/:token', verifyQRToken);

// Protected routes
router.use(authMiddleware);

router.get('/template', getLetterTemplate);
router.get('/templates', listLetterTemplates);
router.get('/templates/:templateId', getLetterTemplateById);
router.post('/templates', createLetterTemplate);
router.put('/templates/:templateId', updateLetterTemplate);
router.get('/check-name', checkLetterName);
router.get('/stats', getLetterStats);
router.get('/signatory-options', listSignatoryOptions);
router.get('/pending-approval', listPendingApprovalLetters);
router.get('/admin/roles', listRoleAssignments);
router.put('/admin/roles/:userId', updateRoleAssignment);
router.get('/admin/signatories', listAuthorizedSignatories);
router.get('/admin/signature-management-users', listSignatureManagementUsers);
router.get('/admin/signatories/:userId/signature', getSignatorySignature);
router.post('/admin/signatories/:userId/signature', saveSignatorySignature);
router.delete('/admin/signatories/:userId/signature', deleteSignatorySignature);
router.get('/:letterId/access-logs', getLetterAccessLogs);
router.post('/:id/mapped-pdf', upload.single('pdf'), uploadLetterMappedPdf);
router.get('/:id/mapped-pdf', downloadLetterMappedPdf);
router.get('/:id/uploads', listLetterPdfUploads);
router.get('/:id/uploads/:uploadId', downloadLetterPdfUpload);
router.get('/:id/audit-logs', getLetterAuditLogs);
router.get('/', listLetters);
router.get('/:id', getLetter);
router.get('/:id/download/docx', downloadLetterDocx);
router.post('/:id/approve', approveLetter);
router.post('/:id/reject', rejectLetter);
router.post('/', createLetter);
router.put('/:id', updateLetter);
router.delete('/:id', deleteLetter);

export default router;