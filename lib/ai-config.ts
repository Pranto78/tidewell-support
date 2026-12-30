import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import Groq from "groq-sdk";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";

export const models = ["openai/gpt-oss-120b", "openai/gpt-oss-20b"] as const;
const model = z.enum(models);
type Model = z.infer<typeof model>;
export const configInput = z
  .object({
    model,
    key: z
      .string()
      .trim()
      .regex(/^gsk_[a-zA-Z0-9_-]{20,180}$/)
      .optional(),
    remove: z.boolean().optional(),
  })
  .strict()
  .refine((v) => !(v.key && v.remove));

function storageKey() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || !/^[\da-f]{64}$/i.test(secret)) throw Error("Missing server secret");
  return Buffer.from(hkdfSync("sha256", Buffer.from(secret, "hex"), "", "tidewell/groq-key/v1", 32));
}

export function sealKey(key: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", storageKey(), iv);
  const data = Buffer.concat([cipher.update(key, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]);
}

export function openKey(data: Buffer) {
  const cipher = createDecipheriv("aes-256-gcm", storageKey(), data.subarray(0, 12));
  cipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString("utf8");
}

type Config = { model: Model; key?: string; unreadable: boolean };
export type PublicConfig = {
  model: Model;
  models: readonly Model[];
  custom: boolean;
  unreadable: boolean;
  fallback: boolean;
};

export async function readConfig(client: Pool | PoolClient): Promise<Config> {
  const {
    rows: [row],
  } = await client.query("SELECT model, encrypted_key FROM ai_config WHERE id=1");
  return configFromRow(row);
}

export function configFromRow(row?: { model: string | null; encrypted_key: Buffer | null }): Config {
  const selected = model.safeParse(row?.model ?? process.env.AI_MODEL).data ?? models[0];
  try {
    return {
      model: selected,
      key: row?.encrypted_key ? openKey(row.encrypted_key) : undefined,
      unreadable: false,
    };
  } catch {
    // A rotated server secret invalidates the stored key. Continue with the environment.
    return { model: selected, unreadable: true };
  }
}

export function publicConfig(config: Config): PublicConfig {
  return {
    model: config.model,
    models,
    custom: !!config.key,
    unreadable: config.unreadable,
    fallback: !!process.env.GROQ_API_KEY,
  };
}

export async function saveConfig(pool: Pool, input: z.infer<typeof configInput>) {
  if (input.key) {
    // Check credentials against Groq without sending any customer messages.
    const { data } = await new Groq({ apiKey: input.key, maxRetries: 0, timeout: 6000 }).models.list();
    if (!data.some((item) => item.id === input.model)) return null;
  }
  await pool.query(
    `INSERT INTO ai_config(id,model,encrypted_key) VALUES (1,$1,$2)
     ON CONFLICT(id) DO UPDATE SET model=excluded.model,
       encrypted_key=CASE WHEN $3 THEN NULL ELSE coalesce(excluded.encrypted_key,ai_config.encrypted_key) END`,
    [input.model, input.key ? sealKey(input.key) : null, !!input.remove],
  );
  return publicConfig(await readConfig(pool));
}

// One retry at most. Prefer the environment credential on auth or quota errors.
export async function withFallback<T>(
  config: Config,
  run: (model: Model, key: string) => Promise<T>,
): Promise<T> {
  const env = process.env.GROQ_API_KEY;
  const key = config.key || env;
  if (!key) throw Error("No Groq credential available");
  try {
    return await run(config.model, key);
  } catch (error) {
    if (!(error instanceof Groq.APIError)) throw error;
    const status = error.status;
    const alternate = config.model === models[0] ? models[1] : models[0];
    if (env && env !== key && (status === 401 || status === 403 || status === 429))
      return run(config.model, env);
    if (status === 400 || status === 429 || status === 404 || !status || status >= 500)
      return run(alternate, env || key);
    throw error;
  }
}
