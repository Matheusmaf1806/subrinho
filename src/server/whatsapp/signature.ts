/** Assinatura dos webhooks da Meta (X-Hub-Signature-256). Só no servidor (usa node:crypto). */
import { createHmac, timingSafeEqual } from "node:crypto";

/** Confere X-Hub-Signature-256 (HMAC-SHA256 do corpo cru com a chave secreta do app). */
export function verifySignature(rawBody: string | Buffer, header: string | null | undefined, appSecret: string): boolean {
  if (!header || !appSecret) return false;
  const m = header.trim().match(/^sha256=([0-9a-f]{64})$/i);
  if (!m) return false;
  const want = createHmac("sha256", appSecret).update(rawBody).digest();
  const got = Buffer.from(m[1], "hex");
  return got.length === want.length && timingSafeEqual(got, want);
}

export function signBody(rawBody: string | Buffer, appSecret: string): string {
  return `sha256=${createHmac("sha256", appSecret).update(rawBody).digest("hex")}`;
}
