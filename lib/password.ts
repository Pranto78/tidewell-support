import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

// Node's asynchronous scrypt, using OWASP's 32 MiB configuration.
function derive(password: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, (error, key) =>
      error ? reject(error) : resolve(key),
    );
  });
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await derive(password, salt);
  return ["scrypt-v1", salt.toString("hex"), key.toString("hex")].join("$");
}

export async function matchesPassword(password: string, encoded: string) {
  const [version, salt, hash] = encoded.split("$");
  if (version !== "scrypt-v1" || !salt || !hash) return false;
  const actual = await derive(password, Buffer.from(salt, "hex"));
  const expected = Buffer.from(hash, "hex");
  return expected.length === actual.length && timingSafeEqual(actual, expected);
}
