import { readFile } from 'node:fs/promises';
import { getStaff } from '@/lib/auth/staff';
import { db } from '@/lib/db';

/** A complaint photo, for staff who may see that case. Anyone else gets "not found". */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const staff = await getStaff();
  const notFound = new Response('Not found', { status: 404 });
  if (!staff || staff.mustChangePassword || staff.role !== 'complaint_officer' || !/^[0-9a-f-]{36}$/.test(id)) return notFound;
  const [photo] = await db()<{ content_type: string }[]>`
    SELECT p.content_type FROM complaint_photos p JOIN complaints c ON c.id = p.complaint_id
     WHERE p.id = ${id} AND c.ward::text = ANY(${staff.wards.map((w) => w.code)})`;
  if (!photo) return notFound;
  const data = await readFile(`${process.env.UPLOAD_DIR ?? '/data/uploads'}/${id}`);
  return new Response(data, {
    headers: { 'Content-Type': photo.content_type, 'Cache-Control': 'private, max-age=300', 'X-Content-Type-Options': 'nosniff' },
  });
}
