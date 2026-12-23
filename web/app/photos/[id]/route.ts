import { open, type FileHandle } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { getStaff } from '@/lib/auth/staff';
import { db } from '@/lib/db';
import { uploadDir } from '@/lib/photos';

const CACHE_CONTROL = 'private, max-age=300';

type PhotoRow = { content_type: string; sha256: string };

function matchesIfNoneMatch(header: string | null, etag: string): boolean {
  if (!header) return false;
  for (const part of header.split(',')) {
    const tag = part.trim();
    if (tag === '*') return true;
    const normalized = tag.startsWith('W/') ? tag.slice(2) : tag;
    if (normalized === etag) return true;
  }
  return false;
}

async function servePhoto(request: Request, params: Promise<{ id: string }>, isHead: boolean): Promise<Response> {
  const { id } = await params;
  const staff = await getStaff();
  const notFound = () => new Response('Not found', { status: 404 });
  if (!staff || staff.mustChangePassword || !/^[0-9a-f-]{36}$/.test(id)) return notFound();
  const wards = staff.wards.map((w) => w.code);
  let photo: PhotoRow | undefined;
  if (staff.role === 'complaint_officer') {
    [photo] = await db()<PhotoRow[]>`
      SELECT p.content_type, encode(p.sha256, 'hex') AS sha256
        FROM complaint_photos p JOIN complaints c ON c.id = p.complaint_id
       WHERE p.id = ${id} AND c.ward = ANY(${wards}::ward_code[])`;
  } else if (staff.role === 'field_officer') {
    [photo] = await db()<PhotoRow[]>`
      SELECT p.content_type, encode(p.sha256, 'hex') AS sha256
        FROM complaint_photos p JOIN complaints c ON c.id = p.complaint_id
       WHERE p.id = ${id} AND c.ward = ANY(${wards}::ward_code[])
         AND c.officer_id = ${staff.id} AND c.status IN ('assigned', 'inspected', 'approved', 'completion_review', 'closed')`;
  } else if (staff.role === 'ward_officer') {
    [photo] = await db()<PhotoRow[]>`
      SELECT p.content_type, encode(p.sha256, 'hex') AS sha256
        FROM complaint_photos p JOIN complaints c ON c.id = p.complaint_id
       WHERE p.id = ${id} AND c.ward = ANY(${wards}::ward_code[])`;
  }
  if (!photo) return notFound();

  const etag = `"${photo.sha256}"`;
  const baseHeaders = {
    ETag: etag,
    'Cache-Control': CACHE_CONTROL,
    'X-Content-Type-Options': 'nosniff',
  };
  if (matchesIfNoneMatch(request.headers.get('if-none-match'), etag)) {
    return new Response(null, { status: 304, headers: baseHeaders });
  }

  let fh: FileHandle;
  try {
    fh = await open(`${uploadDir()}/${id}`, 'r');
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return notFound();
    throw err;
  }

  let size: number;
  try {
    const info = await fh.stat();
    if (!info.isFile()) {
      await fh.close().catch(() => {});
      return notFound();
    }
    size = info.size;
  } catch (err) {
    await fh.close().catch(() => {});
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return notFound();
    throw err;
  }

  const headers = {
    ...baseHeaders,
    'Content-Type': photo.content_type,
    'Content-Length': String(size),
  };

  if (isHead) {
    await fh.close().catch(() => {});
    return new Response(null, { status: 200, headers });
  }

  if (request.signal.aborted) {
    await fh.close().catch(() => {});
    return new Response(null, { status: 499 });
  }

  let stream: ReturnType<typeof fh.createReadStream> | undefined;
  let onAbort: (() => void) | undefined;
  try {
    stream = fh.createReadStream({ autoClose: true });
    const activeStream = stream;
    onAbort = () => activeStream.destroy();
    request.signal.addEventListener('abort', onAbort, { once: true });
    const cleanup = () => {
      if (onAbort) request.signal.removeEventListener('abort', onAbort);
    };
    activeStream.once('close', cleanup);
    activeStream.once('end', cleanup);
    const body = Readable.toWeb(activeStream) as unknown as ReadableStream<Uint8Array>;
    return new Response(body, { status: 200, headers });
  } catch (err) {
    if (onAbort) request.signal.removeEventListener('abort', onAbort);
    if (stream) {
      stream.destroy();
    } else {
      await fh.close().catch(() => {});
    }
    throw err;
  }
}

/** A complaint or inspection photo, for staff who may see that case. Anyone else gets "not found". */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return servePhoto(request, params, false);
}

/** Headers only for a complaint or inspection photo, with the same authorization checks as GET. */
export async function HEAD(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return servePhoto(request, params, true);
}
