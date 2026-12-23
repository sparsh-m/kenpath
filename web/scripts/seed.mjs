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
  const [{ closedCount }] = await sql`SELECT count(*)::int AS "closedCount" FROM complaints WHERE status = 'closed'`;
  if (closedCount < 1000) {
    // 52-week citywide growth dataset (all 26 wards, all 10 categories) for the weekly stacked tracker.
    const typeList = [
      { code: 'pothole', cat: 'roads', desc: 'रस्त्यावरील खड्डा बुजवला आहे.' },
      { code: 'garbage_not_lifted', cat: 'garbage', desc: 'कचरा उचलून परिसर स्वच्छ केला.' },
      { code: 'drain_blocked', cat: 'drains', desc: 'गटार साफ करून पाण्याचा निचरा सुरू केला.' },
      { code: 'water_shortage', cat: 'water', desc: 'पाणीपुरवठा सुरळीत करण्यात आला.' },
      { code: 'light_not_working', cat: 'streetlights', desc: 'पथदिवा पुन्हा सुरू करण्यात आला.' },
      { code: 'encroachment', cat: 'encroachment', desc: 'अतिक्रमण हटवून पदपथ मोकळा केला.' },
      { code: 'mosquitoes_rats', cat: 'health_pests', desc: 'कीटकनाशक फवारणी व धुरीकरण पूर्ण.' },
      { code: 'tree_trimming', cat: 'trees_gardens', desc: 'धोकादायक फांद्या छाटण्यात आल्या.' },
      { code: 'public_toilet', cat: 'toilets', desc: 'सार्वजनिक स्वच्छतागृहाची दुरुस्ती व स्वच्छता पूर्ण.' },
      { code: 'hawkers', cat: 'licence_nuisance', desc: 'अनधिकृत फेरीवाले हटवून रस्ता मोकळा केला.' },
    ];

    const metaRows = await sql`
      SELECT DISTINCT ON (t.code)
             t.code::text AS code,
             t.department::text AS department,
             cat.checklist,
             t.deadline_hours,
             u.id AS officer_id
        FROM complaint_types t
        JOIN categories cat ON cat.code = t.category
        JOIN users u ON u.role = 'field_officer' AND u.department = t.department
       WHERE t.code::text = ANY(${typeList.map((t) => t.code)})
       ORDER BY t.code, u.id`;
    const metaByCode = new Map(metaRows.map((r) => [r.code, r]));

    // Ensure 20 demo citizen accounts exist.
    const citizenIds = [];
    for (let i = 0; i < 20; i++) {
      const phone = `+9190000000${String(i).padStart(2, '0')}`;
      const [c] = await sql`
        INSERT INTO users (role, whatsapp_number) VALUES ('citizen', ${phone})
        ON CONFLICT (whatsapp_number) DO UPDATE SET whatsapp_number = excluded.whatsapp_number
        RETURNING id`;
      citizenIds.push(c.id);
    }

    // Pre-generate 32 random points per ward across all 26 wards so bulk inserts stay fast.
    const wardPoints = await sql`
      SELECT w.code::text AS ward, ST_X(p.geom) AS lng, ST_Y(p.geom) AS lat
        FROM wards w, LATERAL ST_Dump(ST_GeneratePoints(w.boundary, 32, (abs(hashtext(w.code::text)) % 100000) + 1)) p
       ORDER BY w.code`;

    // Deterministic pseudo-random helper so seeds are reproducible.
    let rng = 133791;
    const rand = () => {
      rng = (rng * 1664525 + 1013904223) >>> 0;
      return rng / 0xffffffff;
    };

    const records = [];
    const totalWeeks = 52;
    for (let weeksAgo = totalWeeks - 1; weeksAgo >= 0; weeksAgo--) {
      const t = (totalWeeks - 1 - weeksAgo) / (totalWeeks - 1); // 0 -> 1 over the year
      const isCurrentWeek = weeksAgo === 0;
      // Exponential-like civic rollout curve with realistic weekly variance.
      const baseVolume = 10 + 240 * Math.pow(t, 2.35);
      const jitter = 0.8 + rand() * 0.42;
      const seasonalDip = weeksAgo === 2 || weeksAgo === 14 || weeksAgo === 28 ? 0.78 : 1;
      const spike = weeksAgo === 1 ? 1.18 : weeksAgo === 6 ? 1.14 : 1;
      const weekTotal = Math.max(
        6,
        Math.round(baseVolume * jitter * seasonalDip * spike * (isCurrentWeek ? 0.62 : 1)),
      );

      // Category weights shift across the year (monsoon drains/roads surge, late-year waste/water/lights scale up).
      const monsoon = Math.exp(-Math.pow((t - 0.52) / 0.16, 2));
      const late = Math.max(0, (t - 0.45) / 0.55);
      const weights = [
        { code: 'pothole', w: 2.8 + monsoon * 2.2 + late * 1.4 },
        { code: 'garbage_not_lifted', w: 1.6 + late * 4.5 },
        { code: 'drain_blocked', w: 1.2 + monsoon * 3.1 + late * 0.8 },
        { code: 'water_shortage', w: 0.9 + late * 2.4 + (t > 0.25 && t < 0.45 ? 1.1 : 0) },
        { code: 'light_not_working', w: 0.4 + late * 1.9 },
        { code: 'encroachment', w: 0.35 + late * 1.1 },
        { code: 'mosquitoes_rats', w: 0.25 + monsoon * 1.8 + late * 0.6 },
        { code: 'tree_trimming', w: 0.25 + monsoon * 1.2 + late * 0.5 },
        { code: 'public_toilet', w: 0.2 + late * 0.85 },
        { code: 'hawkers', w: 0.15 + late * 0.7 },
      ].filter((w) => metaByCode.has(w.code));
      const wSum = weights.reduce((acc, item) => acc + item.w, 0);

      for (let k = 0; k < weekTotal; k++) {
        let r = rand() * wSum;
        let picked = weights[0].code;
        for (const item of weights) {
          r -= item.w;
          if (r <= 0) {
            picked = item.code;
            break;
          }
        }
        const meta = metaByCode.get(picked);
        const typeObj = typeList.find((x) => x.code === picked);
        const pt = wardPoints[Math.floor(rand() * wardPoints.length)];
        const dayOffset = isCurrentWeek ? Math.floor(rand() * 3) : Math.floor(rand() * 7);
        const hourOffset = Math.floor(rand() * 18) + 2;
        const citizenId = citizenIds[Math.floor(rand() * citizenIds.length)];
        records.push({
          citizen_id: citizenId,
          description: typeObj?.desc ?? 'तक्रार सोडवली आहे.',
          lng: pt.lng,
          lat: pt.lat,
          ward: pt.ward,
          type: picked,
          department: meta.department,
          severity: rand() < 0.22 ? 'high' : rand() < 0.72 ? 'medium' : 'low',
          officer_id: meta.officer_id,
          checklist: meta.checklist,
          urgency: Number((0.2 + rand() * 0.75).toFixed(2)),
          weeks_ago: weeksAgo,
          day_offset: dayOffset,
          hour_offset: hourOffset,
          deadline_hours: meta.deadline_hours,
        });
      }
    }

    // Batch insert via unnest/jsonb_to_recordset for fast, clean seeding.
    const BATCH = 500;
    let added = 0;
    for (let i = 0; i < records.length; i += BATCH) {
      const slice = records.slice(i, i + BATCH);
      await sql`
        INSERT INTO complaints (
          tracking_number, citizen_id, status, description, location, ward,
          type, department, severity, officer_id, checklist,
          suggestion, urgency, urgency_model,
          created_at, assigned_at, deadline_at, closed_at
        )
        SELECT
          'WP-' || to_char(ts.closed_ts, 'YYYY') || '-' || lpad(nextval('tracking_numbers')::text, 6, '0'),
          r.citizen_id,
          'closed',
          r.description,
          ST_SetSRID(ST_Point(r.lng, r.lat), 4326),
          r.ward::ward_code,
          r.type::complaint_type_code,
          r.department::department_code,
          r.severity::severity,
          r.officer_id,
          ARRAY(SELECT jsonb_array_elements_text(r.checklist)),
          'off',
          r.urgency,
          'demo',
          ts.closed_ts - make_interval(hours => r.hour_offset + 8),
          ts.closed_ts - make_interval(hours => r.hour_offset + 4),
          ts.closed_ts - make_interval(hours => r.hour_offset + 8) + make_interval(hours => r.deadline_hours),
          ts.closed_ts
        FROM jsonb_to_recordset(${sql.json(slice)}) AS r(
          citizen_id bigint,
          description text,
          lng double precision,
          lat double precision,
          ward text,
          type text,
          department text,
          severity text,
          officer_id bigint,
          checklist jsonb,
          urgency real,
          weeks_ago integer,
          day_offset integer,
          hour_offset integer,
          deadline_hours integer
        )
        CROSS JOIN LATERAL (
          SELECT LEAST(
            now() - interval '15 minutes',
            date_trunc('week', now()) - make_interval(weeks => r.weeks_ago) + make_interval(days => r.day_offset, hours => r.hour_offset)
          ) AS closed_ts
        ) AS ts`;
      added += slice.length;
    }
    console.log(`Added ${added} solved demo complaints across ${totalWeeks} weeks and 26 wards.`);
  }
  console.log(`Demo staff are present; their password is ${PASSWORD}.`);
} finally {
  await sql.end();
}
