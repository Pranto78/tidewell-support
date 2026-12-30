import { Pool } from "pg";

let pool: Pool | undefined;

export function db() {
  if (pool) return pool;
  const connection = process.env.DATABASE_URL;
  if (!connection) throw new Error("DATABASE_URL is missing");
  const url = new URL(connection);
  if (url.hostname.endsWith(".neon.tech")) url.searchParams.set("sslmode", "verify-full");
  pool = new Pool({
    connectionString: url.toString(),
    max: 4,
    connectionTimeoutMillis: 8000,
    idleTimeoutMillis: 10000,
  });
  pool.on("error", () => console.error("Idle database connection failed"));
  return pool;
}
