import {
  scrypt as scryptCallback,
  randomBytes,
  timingSafeEqual,
  createHash,
  createCipheriv,
  createDecipheriv,
} from "node:crypto";
import { promisify } from "node:util";
import { getEnv } from "../lib/env";
const scrypt = promisify(scryptCallback);
export async function hashPassword(value: string) {
  const salt = randomBytes(16).toString("hex");
  const hash = (await scrypt(value, salt, 64)) as Buffer;
  return `scrypt:${salt}:${hash.toString("hex")}`;
}
export async function verifyPassword(value: string, stored: string | null) {
  if (!stored) {
    await scrypt(value, "ouyi-constant-dummy-salt", 64);
    return false;
  }
  const [scheme, salt, hash] = stored.split(":");
  if (scheme !== "scrypt" || !salt || !/^[a-f0-9]{128}$/.test(hash || ""))
    return false;
  const actual = (await scrypt(value, salt, 64)) as Buffer;
  return timingSafeEqual(actual, Buffer.from(hash, "hex"));
}
export const tokenHash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export const rootFingerprint = () =>
  tokenHash(`${getEnv().ADMIN_EMAIL}\0${getEnv().ADMIN_PASSWORD}`);
export function constantEquals(a: string, b: string) {
  return timingSafeEqual(
    Buffer.from(tokenHash(a), "hex"),
    Buffer.from(tokenHash(b), "hex"),
  );
}
function encryptionKey() {
  const secret = getEnv().NOTIFICATION_SECRET;
  if (!secret) throw new Error("配置通知渠道前请设置 NOTIFICATION_SECRET");
  return createHash("sha256").update(secret).digest();
}
export function encrypt(value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data]
    .map((v) => v.toString("base64url"))
    .join(".");
}
export function decrypt(value: string) {
  const [iv, tag, data] = value
    .split(".")
    .map((v) => Buffer.from(v, "base64url"));
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString(
    "utf8",
  );
}
