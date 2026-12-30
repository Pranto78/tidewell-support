import { readFile } from "node:fs/promises";
import { z } from "zod";
import { db } from "../lib/db";
import { hashPassword, matchesPassword } from "../lib/password";

async function seed() {
  const config = z
    .object({
      STAFF_EMAIL: z.string().trim().toLowerCase().pipe(z.email()),
      STAFF_PASSWORD: z.string().min(16).max(128),
      SESSION_SECRET: z.string().regex(/^[a-fA-F0-9]{64}$/),
    })
    .safeParse(process.env);
  if (!config.success) throw new Error("Invalid staff seed configuration");
  const { STAFF_EMAIL: email, STAFF_PASSWORD: password } = config.data;
  const schema = await readFile("scripts/staff.sql", "utf8");
  const pool = db();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(schema);
    const {
      rows: [staff],
    } = await client.query("SELECT email, password_hash FROM staff_users WHERE id = 1 FOR UPDATE");
    const same = staff && staff.email === email && (await matchesPassword(password, staff.password_hash));
    if (staff && !same && !process.argv.includes("--rotate")) {
      throw new Error("Rotation required");
    }
    if (!same) {
      await client.query(
        `INSERT INTO staff_users (id, email, password_hash) VALUES (1, $1, $2)
         ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email,
           password_hash = EXCLUDED.password_hash, attempts = 0, window_start = now()`,
        [email, await hashPassword(password)],
      );
      await client.query("DELETE FROM staff_sessions WHERE staff_id = 1");
    }
    await client.query("COMMIT");
    console.log(same ? "Staff account verified. No changes." : "Staff credentials saved.");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

seed().catch((error) => {
  console.error(
    error.message === "Rotation required"
      ? "Staff account exists. Use --rotate only for an intentional credential change."
      : "Staff seed failed. Check database access, email, password length and session secret.",
  );
  process.exitCode = 1;
});
