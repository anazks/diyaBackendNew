import ImageKit, { toFile } from '@imagekit/nodejs';
import { config } from './config.js';
import { HttpError } from './utils/http.js';

/** Image rules shared by every upload path (server-side and the signed client-side flow). */
export const IMAGE_RULES = {
  maxBytes: 5 * 1024 * 1024,
  mimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
  label: 'JPG, PNG, WEBP or GIF',
};

let client = null;

/** Lazily create the client so the API still boots (minus image features) if ImageKit is not configured. */
export function imagekit() {
  if (!config.imagekit.privateKey) {
    throw new HttpError(503, 'Image uploads are not configured on the server (IMAGEKIT_PRIVATE_KEY is missing)');
  }
  client ??= new ImageKit({ privateKey: config.imagekit.privateKey });
  return client;
}

/** Signed parameters a client needs to upload straight to ImageKit. The private key never leaves the server. */
export function getUploadAuth() {
  const { token, expire, signature } = imagekit().helper.getAuthenticationParameters();
  return { token, expire, signature, publicKey: config.imagekit.publicKey, urlEndpoint: config.imagekit.urlEndpoint };
}

/** True when the URL points at this account's ImageKit endpoint. */
export function isImageKitUrl(url) {
  const endpoint = config.imagekit.urlEndpoint.replace(/\/+$/, '');
  return typeof url === 'string' && endpoint !== '' && url.startsWith(`${endpoint}/`);
}

/** Upload an in-memory file (from multer) to ImageKit. */
export async function uploadImage(file, { folder = '/uploads', tags } = {}) {
  const result = await imagekit().files.upload({
    file: await toFile(file.buffer, file.originalname || 'image.jpg', { type: file.mimetype }),
    fileName: file.originalname || 'image.jpg',
    folder,
    useUniqueFileName: true,
    ...(tags?.length ? { tags } : {}),
  });
  console.log(`ImageKit upload ok: ${result.fileId} (${folder})`);
  return { fileId: result.fileId, url: result.url, name: result.name, thumbnailUrl: result.thumbnailUrl };
}

/** Delete files from ImageKit; failures are logged, not thrown (used for clean-up). */
export async function deleteImagesQuietly(fileIds) {
  await Promise.all(
    fileIds.filter(Boolean).map((fileId) =>
      imagekit().files.delete(fileId).catch((error) => console.warn(`ImageKit delete failed for ${fileId}: ${error.status ?? ''} ${error.message}`)),
    ),
  );
}
