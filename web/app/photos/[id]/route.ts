import { readFile } from 'node:fs/promises';
import { getStaff } from '@/lib/auth/staff';
import { db } from '@/lib/db';
import { uploadDir } from '@/lib/photos';

/** A complaint or inspection photo, for staff who may see that case. Anyone else gets "not found". */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const staff = await getStaff();
  const notFound = new Response('Not found', { status: 404 });
  if (!staff || staff.mustChangePassword || !/^[0-9a-f-]{36}$/.test(id)) return notFound;
  const wards = staff.wards.map((w) => w.code);
  let photo: { content_type: string } | undefined;
  if (staff.role === 'complaint_officer') {
    [photo] = await db()<{ content_type: string }[]>`
      SELECT p.content_type FROM complaint_photos p JOIN complaints c ON c.id = p.complaint_id
       WHERE p.id = ${id} AND c.ward = ANY(${wards}::ward_code[])`;
  } else if (staff.role === 'field_officer') {
    [photo] = await db()<{ content_type: string }[]>`
      SELECT p.content_type FROM complaint_photos p JOIN complaints c ON c.id = p.complaint_id
       WHERE p.id = ${id} AND c.ward = ANY(${wards}::ward_code[])
         AND c.officer_id = ${staff.id} AND c.status IN ('assigned', 'inspected', 'approved', 'completion_review', 'closed')`;
  } else if (staff.role === 'ward_officer') {
    [photo] = await db()<{ content_type: string }[]>`
      SELECT p.content_type FROM complaint_photos p JOIN complaints c ON c.id = p.complaint_id
       WHERE p.id = ${id} AND c.ward = ANY(${wards}::ward_code[])`;
  }
  if (!photo) return notFound;
  try {
    const data = await readFile(`${uploadDir()}/${id}`);
    return new Response(data, {
      headers: { 'Content-Type': photo.content_type, 'Cache-Control': 'private, max-age=300', 'X-Content-Type-Options': 'nosniff' },
    });
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return notFound;
    throw err;
  }
}
