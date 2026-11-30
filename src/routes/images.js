import { Router } from 'express';
import multer from 'multer';
import { requireRole } from '../middleware/auth.js';
import { IMAGE_RULES, getUploadAuth, imagekit, uploadImage } from '../imagekit.js';
import { HttpError, badRequest } from '../utils/http.js';

/** Multer in memory: files go straight on to ImageKit, nothing touches the local disk. */
export const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: IMAGE_RULES.maxBytes, files: 10 },
  fileFilter: (_req, file, cb) => {
    if (IMAGE_RULES.mimeTypes.includes(file.mimetype)) cb(null, true);
    else cb(new HttpError(400, `"${file.originalname}" is not supported. Upload a ${IMAGE_RULES.label} image.`));
  },
});

/** Turn multer's size error into a friendlier message. */
export function friendlyUploadErrors(err, _req, _res, next) {
  if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
    return next(badRequest(`Each image must be ${IMAGE_RULES.maxBytes / 1024 / 1024} MB or smaller`));
  }
  next(err);
}

/** GET /api/imagekit/auth — signed params for a direct client → ImageKit upload. */
export const imagekitAuthRouter = Router();
imagekitAuthRouter.get('/auth', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ ...getUploadAuth(), maxBytes: IMAGE_RULES.maxBytes, mimeTypes: IMAGE_RULES.mimeTypes });
});

const router = Router();

/** POST /api/images — multipart field "file"; server-side upload to the /uploads folder. */
router.post('/', imageUpload.single('file'), friendlyUploadErrors, async (req, res) => {
  if (!req.file) throw badRequest('Attach an image in the "file" field');
  res.status(201).json(await uploadImage(req.file, { folder: '/uploads' }));
});

/** DELETE /api/images/:fileId (admin) */
router.delete('/:fileId', requireRole('admin'), async (req, res) => {
  const { fileId } = req.params;
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(fileId)) throw badRequest('Invalid fileId');
  try {
    await imagekit().files.delete(fileId);
  } catch (error) {
    if (error.status === 404) throw new HttpError(404, 'Image not found');
    throw error;
  }
  console.log(`ImageKit delete ok: ${fileId}`);
  res.json({ ok: true });
});

export default router;
