// Creates an administrator, or resets one, from the server:
//   docker compose exec web node scripts/admin.mjs ADM002 "Name"
import { randomBytes } from 'node:crypto';
import postgres from 'postgres';

const [id, name] = process.argv.slice(2);
const staffId = id?.trim().toUpperCase();
if (!/^[A-Z0-9]{3,16}$/.test(staffId ?? '')) {
  console.error('Usage: node scripts/admin.mjs STAFF_ID ["Name"]');
  process.exit(1);
}

const sql = postgres(process.env.DATABASE_URL);
const password = randomBytes(12).toString('base64url');
try {
  await sql.begin(async (tx) => {
    const [existing] = await tx`SELECT id, role FROM users WHERE staff_id = ${staffId} FOR UPDATE`;
    if (existing) {
      if (existing.role !== 'administrator') throw new Error(`${staffId} is not an administrator`);
      await tx`UPDATE users SET password_hash = crypt(${password}, gen_salt('bf', 12)), active = true,
                 must_change_password = true, reset_required = false, failed_attempts = 0
               WHERE id = ${existing.id}`;
      await tx`UPDATE sessions SET revoked_at = now() WHERE user_id = ${existing.id} AND revoked_at IS NULL`;
      await tx`INSERT INTO audit_log (actor, action, target) VALUES ('server', 'password_reset', ${staffId})`;
    } else {
      if (!name?.trim()) throw new Error('A new administrator needs a name');
      await tx`INSERT INTO users (role, name, staff_id, password_hash, designation, must_change_password)
               VALUES ('administrator', ${name.trim()}, ${staffId}, crypt(${password}, gen_salt('bf', 12)), 'administrator', true)`;
      await tx`INSERT INTO audit_log (actor, action, target) VALUES ('server', 'account_created', ${staffId})`;
    }
  });
  console.log(`Temporary password for ${staffId}: ${password}\nIt must be changed at first sign-in.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await sql.end();
}
