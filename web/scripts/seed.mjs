// Demo staff, citizens and complaints, all invented. Safe to run again.
//   docker compose exec web node scripts/seed.mjs
// Never run it where real people use the app: the staff password is public.
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { crc32, deflateSync } from 'node:zlib';
import postgres from 'postgres';

const PASSWORD = 'Demo@12345';
const DEMO_WARDS = ['K/W', 'G/N'];
const sql = postgres(process.env.DATABASE_URL);
const uploads = process.env.UPLOAD_DIR ?? '/data/uploads';

async function addStaff(tx, role, staffId, name, designation, department, wards) {
  const [user] = await tx`
    INSERT INTO users (role, name, staff_id, password_hash, designation, department)
    VALUES (${role}, ${name}, ${staffId}, crypt(${PASSWORD}, gen_salt('bf', 12)), ${designation}, ${department})
    ON CONFLICT (staff_id) DO NOTHING RETURNING id`;
  if (!user) return;
  for (const ward of wards) await tx`INSERT INTO user_wards (user_id, ward) VALUES (${user.id}, ${ward})`;
  await tx`INSERT INTO audit_log (actor, action, target) VALUES ('server', 'account_created', ${staffId})`;
}

/** A small one-colour PNG, standing in for a photograph. */
function placeholder([r, g, b]) {
  const size = 64;
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.from([0, 0, 0, size, 0, 0, 0, size, 8, 2, 0, 0, 0]);
  const row = Buffer.from([0, ...Array(size).fill([r, g, b]).flat()]);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(Array(size).fill(row)))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const COMPLAINTS = [
  'रस्त्यावर मोठा खड्डा पडला आहे.',
  'Water has been leaking from the pipe since morning.',
  'गटार तुंबले आहे आणि पाणी रस्त्यावर येत आहे.',
  'Garbage has not been lifted for three days.',
  'पथदिवा बंद आहे, रात्री अंधार असतो.',
  'A tree branch is hanging over the footpath.',
  null,
  'फेरीवाल्यांनी पदपथ अडवला आहे.',
];

try {
  await sql.begin(async (tx) => {
    await addStaff(tx, 'administrator', 'ADM001', 'Demo Administrator', 'administrator', null, []);
    await addStaff(tx, 'complaint_officer', 'CO001', 'Demo Complaint Officer', 'complaint_officer', null, DEMO_WARDS);
    await addStaff(tx, 'ward_officer', 'WO001', 'Demo Ward Officer K/W', 'assistant_commissioner', null, ['K/W']);
    await addStaff(tx, 'ward_officer', 'WO002', 'Demo Ward Officer G/N', 'assistant_commissioner', null, ['G/N']);
    const departments = await tx`SELECT code, name, field_designation FROM departments WHERE NOT outside_agency ORDER BY code`;
    for (const [i, d] of departments.entries()) {
      const id = 'FO' + String(i + 1).padStart(3, '0');
      await addStaff(tx, 'field_officer', id, `Demo ${d.name} officer`, d.field_designation, d.code, DEMO_WARDS);
    }
  });

  const [{ count }] = await sql`SELECT count(*)::int AS count FROM complaints`;
  if (count === 0) {
    await mkdir(uploads, { recursive: true });
    // Points inside each demo ward; the seed makes them the same every time.
    const points = await sql`
      SELECT w.code::text AS ward, ST_X(p.geom) AS lng, ST_Y(p.geom) AS lat
        FROM wards w, LATERAL ST_Dump(ST_GeneratePoints(w.boundary, ${COMPLAINTS.length}, 7)) p
       WHERE w.code::text = ANY(${DEMO_WARDS})`;
    for (const [i, point] of points.entries()) {
      const photo = placeholder([(i * 53) % 200, 120, (i * 31) % 200]);
      const id = randomUUID();
      await writeFile(`${uploads}/${id}`, photo);
      await sql.begin(async (tx) => {
        const phone = `+9190000000${String(i % 6).padStart(2, '0')}`;
        const [citizen] = await tx`
          INSERT INTO users (role, whatsapp_number) VALUES ('citizen', ${phone})
          ON CONFLICT (whatsapp_number) DO UPDATE SET whatsapp_number = excluded.whatsapp_number RETURNING id`;
        const [complaint] = await tx`
          INSERT INTO complaints (tracking_number, citizen_id, description, location, ward, suggestion, created_at)
          VALUES ('WP-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('tracking_numbers')::text, 6, '0'),
                  ${citizen.id}, ${COMPLAINTS[i % COMPLAINTS.length]},
                  ST_SetSRID(ST_Point(${point.lng}, ${point.lat}), 4326), ${point.ward}::ward_code, 'off',
                  now() - make_interval(hours => ${i * 7}))
          RETURNING id`;
        await tx`INSERT INTO complaint_photos (id, complaint_id, content_type, bytes, sha256)
                 VALUES (${id}, ${complaint.id}, 'image/png', ${photo.length}, ${createHash('sha256').update(photo).digest()})`;
      });
    }
    console.log(`Added ${points.length} demo complaints.`);
  }
  // So that the officer's screen has something to order and each list has a case. The urgency
  // values are invented and marked 'demo'; the decision model did not give them.
  await sql`
    UPDATE complaints c SET urgency = (c.id * 37 % 100) / 100.0, urgency_model = 'demo'
      FROM users u WHERE u.id = c.citizen_id AND u.whatsapp_number LIKE '+9190000000__' AND c.urgency IS NULL`;
  const [{ staged }] = await sql`SELECT count(*)::int AS staged FROM complaints WHERE status <> 'filed'`;
  if (staged === 0) {
    await sql`
      UPDATE complaints c SET status = 'assigned', type = 'pothole', department = 'roads_traffic', severity = 'medium',
             officer_id = u.id, assigned_at = now(), checklist = cat.checklist,
             deadline_at = c.created_at + make_interval(hours => t.deadline_hours)
        FROM users u, complaint_types t JOIN categories cat ON cat.code = t.category
       WHERE u.staff_id = 'FO001' AND t.code = 'pothole'
         AND c.id IN (SELECT id FROM complaints WHERE urgency_model = 'demo' AND ward = 'K/W' AND status = 'filed'
                       AND description LIKE 'रस्त्यावर%' ORDER BY id LIMIT 1)`;
    await sql`
      UPDATE complaints c SET status = 'assigned', type = 'pothole', department = 'roads_traffic', severity = 'low',
             officer_id = u.id, assigned_at = now() - interval '50 hours', checklist = cat.checklist,
             deadline_at = now() - interval '2 hours'
        FROM users u, complaint_types t JOIN categories cat ON cat.code = t.category
       WHERE u.staff_id = 'FO001' AND t.code = 'pothole'
         AND c.id IN (SELECT id FROM complaints WHERE urgency_model = 'demo' AND ward = 'K/W' AND status = 'filed'
                       AND description IS NULL ORDER BY id LIMIT 1)`;
    await sql`
      UPDATE complaints SET status = 'on_hold', hold_reason = 'Exact spot not clear; ring the citizen.'
       WHERE id IN (SELECT id FROM complaints WHERE urgency_model = 'demo' AND ward = 'K/W' AND status = 'filed' ORDER BY id LIMIT 1)`;
    await sql`
      UPDATE complaints SET status = 'flagged', flag_reason = 'other_agency', flag_note = 'Looks like a railway premises.'
       WHERE id IN (SELECT id FROM complaints WHERE urgency_model = 'demo' AND ward = 'K/W' AND status = 'filed' ORDER BY id LIMIT 1)`;
    const [inspected] = await sql`
      UPDATE complaints c SET status = 'inspected', type = 'garbage_not_lifted', department = 'solid_waste', severity = 'medium',
             officer_id = u.id, assigned_at = now() - interval '6 hours', checklist = cat.checklist,
             deadline_at = c.created_at + make_interval(hours => t.deadline_hours)
        FROM users u, complaint_types t JOIN categories cat ON cat.code = t.category
       WHERE u.role = 'field_officer' AND u.department = t.department AND t.code = 'garbage_not_lifted'
         AND c.id IN (SELECT id FROM complaints WHERE urgency_model = 'demo' AND ward = 'K/W' AND status = 'filed' ORDER BY id LIMIT 1)
      RETURNING c.id, c.officer_id, c.checklist`;
    if (inspected) {
      const inspPhoto = placeholder([40, 140, 90]);
      const inspPhotoId = randomUUID();
      await mkdir(uploads, { recursive: true });
      await writeFile(`${uploads}/${inspPhotoId}`, inspPhoto);
      const checklistResults = inspected.checklist.map((item) => ({ item, checked: true }));
      const [insp] = await sql`
        INSERT INTO inspections (complaint_id, officer_id, checklist_results, remarks, severity, estimated_cost, report, submitted_at)
        VALUES (${inspected.id}, ${inspected.officer_id}, ${sql.json(checklistResults)},
                'Waste pile blocking corner bin; compactor vehicle requested.', 'medium', 1200,
                'Site inspected; garbage lifting crew and vehicle deployment required.', now() - interval '1 hour')
        RETURNING id`;
      await sql`
        INSERT INTO complaint_photos (id, complaint_id, content_type, bytes, sha256, kind, inspection_id, uploaded_by)
        VALUES (${inspPhotoId}, ${inspected.id}, 'image/png', ${inspPhoto.length},
                ${createHash('sha256').update(inspPhoto).digest()}, 'inspection', ${insp.id}, ${inspected.officer_id})`;
    }
    const [approved] = await sql`
      UPDATE complaints c SET status = 'approved', type = 'light_not_working', department = 'ward_maintenance', severity = 'medium',
             officer_id = u.id, assigned_at = now() - interval '10 hours', checklist = cat.checklist,
             deadline_at = c.created_at + make_interval(hours => t.deadline_hours)
        FROM users u, complaint_types t JOIN categories cat ON cat.code = t.category
       WHERE u.role = 'field_officer' AND u.department = t.department AND t.code = 'light_not_working'
         AND c.id IN (SELECT id FROM complaints WHERE urgency_model = 'demo' AND ward = 'K/W' AND status = 'filed'
                       AND description LIKE 'पथदिवा%' ORDER BY id LIMIT 1)
      RETURNING c.id, c.officer_id, c.checklist`;
    if (approved) {
      const appPhoto = placeholder([220, 180, 40]);
      const appPhotoId = randomUUID();
      await mkdir(uploads, { recursive: true });
      await writeFile(`${uploads}/${appPhotoId}`, appPhoto);
      const checklistResults = approved.checklist.map((item) => ({ item, checked: true }));
      const [insp] = await sql`
        INSERT INTO inspections (complaint_id, officer_id, checklist_results, remarks, severity, estimated_cost, supplier_ref, report, submitted_at)
        VALUES (${approved.id}, ${approved.officer_id}, ${sql.json(checklistResults)},
                'Pole #14 lamp faulty; referred to BEST.', 'medium', 0, 'BEST-KW-412',
                'Streetlight pole inspected and referred to BEST; awaiting night-time restoration proof.', now() - interval '4 hours')
        RETURNING id`;
      await sql`
        INSERT INTO complaint_photos (id, complaint_id, content_type, bytes, sha256, kind, inspection_id, uploaded_by)
        VALUES (${appPhotoId}, ${approved.id}, 'image/png', ${appPhoto.length},
                ${createHash('sha256').update(appPhoto).digest()}, 'inspection', ${insp.id}, ${approved.officer_id})`;
      await sql`
        INSERT INTO ward_reviews (complaint_id, inspection_id, ward_officer_id, decision, reason, order_text, decided_at)
        SELECT ${approved.id}, ${insp.id}, u.id, 'approved', 'Verified BEST referral.',
               'Follow up with BEST and upload night-time photo of working streetlight.', now() - interval '2 hours'
          FROM users u WHERE u.staff_id = 'WO001'`;
    }
    const [closed] = await sql`
      UPDATE complaints c SET status = 'closed', type = 'cut_branches', department = 'garden', severity = 'low',
             officer_id = u.id, assigned_at = now() - interval '18 hours', checklist = cat.checklist,
             deadline_at = c.created_at + make_interval(hours => t.deadline_hours),
             closed_at = now() - interval '30 minutes'
        FROM users u, complaint_types t JOIN categories cat ON cat.code = t.category
       WHERE u.role = 'field_officer' AND u.department = t.department AND t.code = 'cut_branches'
         AND c.id IN (SELECT id FROM complaints WHERE urgency_model = 'demo' AND ward = 'K/W' AND status = 'filed' ORDER BY id LIMIT 1)
      RETURNING c.id, c.officer_id, c.checklist`;
    if (closed) {
      const inspPhoto = placeholder([90, 140, 60]);
      const inspPhotoId = randomUUID();
      const compPhoto = placeholder([50, 180, 120]);
      const compPhotoId = randomUUID();
      await mkdir(uploads, { recursive: true });
      await writeFile(`${uploads}/${inspPhotoId}`, inspPhoto);
      await writeFile(`${uploads}/${compPhotoId}`, compPhoto);
      const checklistResults = closed.checklist.map((item) => ({ item, checked: true }));
      const [insp] = await sql`
        INSERT INTO inspections (complaint_id, officer_id, checklist_results, remarks, severity, estimated_cost, report, submitted_at)
        VALUES (${closed.id}, ${closed.officer_id}, ${sql.json(checklistResults)},
                'Fallen branch obstructing footpath.', 'low', 800,
                'Garden crew scheduled to clear cut branches.', now() - interval '6 hours')
        RETURNING id`;
      await sql`
        INSERT INTO complaint_photos (id, complaint_id, content_type, bytes, sha256, kind, inspection_id, uploaded_by)
        VALUES (${inspPhotoId}, ${closed.id}, 'image/png', ${inspPhoto.length},
                ${createHash('sha256').update(inspPhoto).digest()}, 'inspection', ${insp.id}, ${closed.officer_id})`;
      await sql`
        INSERT INTO ward_reviews (complaint_id, inspection_id, ward_officer_id, decision, reason, order_text, decided_at)
        SELECT ${closed.id}, ${insp.id}, u.id, 'approved', 'Approved branch clearance.',
               'Clear cut branches and upload completion photo.', now() - interval '3 hours'
          FROM users u WHERE u.staff_id = 'WO001'`;
      const [comp] = await sql`
        INSERT INTO completions (complaint_id, officer_id, note, submitted_at)
        VALUES (${closed.id}, ${closed.officer_id}, 'Branches lifted and footpath cleared.', now() - interval '30 minutes')
        RETURNING id`;
      await sql`
        INSERT INTO complaint_photos (id, complaint_id, content_type, bytes, sha256, kind, completion_id, uploaded_by)
        VALUES (${compPhotoId}, ${closed.id}, 'image/png', ${compPhoto.length},
                ${createHash('sha256').update(compPhoto).digest()}, 'completion', ${comp.id}, ${closed.officer_id})`;
    }
  }
  console.log(`Demo staff are present; their password is ${PASSWORD}.`);
} finally {
  await sql.end();
}
