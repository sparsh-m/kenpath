import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';

export const MAX_PHOTOS = 3;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

export const uploadDir = () => process.env.UPLOAD_DIR ?? '/data/uploads';

export type Photo = { id: string; type: 'image/jpeg' | 'image/png'; data: Buffer; sha256: Buffer };

/** Reads an upload, judging its kind by its first bytes and not by its name. */
export function toPhoto(data: Buffer): Photo | null {
  if (data.length > MAX_PHOTO_BYTES) return null;
  let type: Photo['type'] | null = null;
  if (data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) type = 'image/jpeg';
  else if (data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) type = 'image/png';
  if (!type) return null;
  return { id: randomUUID(), type, data, sha256: createHash('sha256').update(data).digest() };
}

export async function parsePhotoUploads(form: FormData, field = 'photos', max = MAX_PHOTOS): Promise<Photo[] | null> {
  const files = form.getAll(field).filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length > max) return null;
  if (files.some((f) => f.size > MAX_PHOTO_BYTES)) return null;
  const parsed = await Promise.all(files.map(async (f) => toPhoto(Buffer.from(await f.arrayBuffer()))));
  return parsed.some((p) => !p) ? null : (parsed as Photo[]);
}

export async function writePhotos(photos: Photo[]): Promise<string[]> {
  if (photos.length === 0) return [];
  await mkdir(uploadDir(), { recursive: true });
  const paths = photos.map((p) => `${uploadDir()}/${p.id}`);
  await Promise.all(photos.map((p, i) => writeFile(paths[i], p.data)));
  return paths;
}

export async function removePhotoFiles(idsOrPaths: string[], areIds = false) {
  if (idsOrPaths.length === 0) return;
  const paths = areIds ? idsOrPaths.map((id) => `${uploadDir()}/${id}`) : idsOrPaths;
  await Promise.all(paths.map((p) => rm(p, { force: true })));
}

export async function readPhotoDataUrl(id: string, contentType: string) {
  const bytes = await readFile(`${uploadDir()}/${id}`);
  return `data:${contentType};base64,${bytes.toString('base64')}`;
}

export async function readPhotoDataUrlSafe(id: string, contentType: string): Promise<string | null> {
  try {
    return await readPhotoDataUrl(id, contentType);
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return null;
    throw err;
  }
}

export function photoToDataUrl(photo: Pick<Photo, 'type' | 'data'>) {
  return `data:${photo.type};base64,${photo.data.toString('base64')}`;
}
