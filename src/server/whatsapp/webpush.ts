/**
 * Notificações push do app instalável (PWA), pelo padrão Web Push:
 * VAPID (RFC 8292) para se identificar e aes128gcm (RFC 8291) para cifrar a mensagem.
 * Sem dependência extra: usa o crypto do Node.
 *
 * Chaves em variáveis de ambiente (gere uma vez com `npx tsx scripts/vapid-keys.ts`):
 *   WHATSAPP_VAPID_PUBLIC_KEY, WHATSAPP_VAPID_PRIVATE_KEY, WHATSAPP_VAPID_SUBJECT (mailto: ou https:)
 * Sem as chaves, o app continua instalável; só não manda push.
 */
import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/server/db";
import { waPushSubs } from "@/server/db/whatsapp-schema";

const b64u = (b: Buffer | Uint8Array) => Buffer.from(b).toString("base64url");
const fromB64u = (s: string) => Buffer.from(s.replace(/=+$/, ""), "base64url");

export type VapidKeys = { publicKey: string; privateKey: string; subject: string };

export function vapidKeys(): VapidKeys | null {
  const publicKey = process.env.WHATSAPP_VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.WHATSAPP_VAPID_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) return null;
  return { publicKey, privateKey, subject: process.env.WHATSAPP_VAPID_SUBJECT?.trim() || "mailto:suporte@subrinho.com.br" };
}

/** Par de chaves VAPID novo (P-256), em base64url. */
export function generateVapidKeys(): { publicKey: string; privateKey: string } {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return { publicKey: b64u(ecdh.getPublicKey()), privateKey: b64u(ecdh.getPrivateKey()) };
}

/** Cabeçalho Authorization do VAPID: JWT ES256 assinado com a chave privada. */
export function vapidAuthorization(endpoint: string, keys: VapidKeys, now = Date.now()): string {
  const pub = fromB64u(keys.publicKey);
  if (pub.length !== 65 || pub[0] !== 4) throw new Error("WHATSAPP_VAPID_PUBLIC_KEY inválida");
  const key = createPrivateKey({ key: { kty: "EC", crv: "P-256", d: keys.privateKey.replace(/=+$/, ""), x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) }, format: "jwk" });
  const header = b64u(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64u(Buffer.from(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: keys.subject })));
  const signature = sign("sha256", Buffer.from(`${header}.${claims}`), { key, dsaEncoding: "ieee-p1363" });
  return `vapid t=${header}.${claims}.${b64u(signature)}, k=${keys.publicKey}`;
}

/** Cifra a mensagem para a inscrição do navegador (aes128gcm, um registro só). */
export function encryptPayload(payload: Buffer, p256dh: string, auth: string, opts: { salt?: Buffer; serverKeys?: ReturnType<typeof createECDH> } = {}): Buffer {
  const uaPublic = fromB64u(p256dh);
  const authSecret = fromB64u(auth);
  if (uaPublic.length !== 65 || authSecret.length < 16) throw new Error("Inscrição de push inválida");
  const server = opts.serverKeys ?? createECDH("prime256v1");
  if (!opts.serverKeys) server.generateKeys();
  const asPublic = server.getPublicKey();
  const shared = server.computeSecret(uaPublic);
  const ikm = Buffer.from(hkdfSync("sha256", shared, authSecret, Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic]), 32));
  const salt = opts.salt ?? randomBytes(16);
  const cek = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  // 0x02: delimitador do último (e único) registro
  const body = Buffer.concat([cipher.update(Buffer.concat([payload, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, body]);
}

export type PushPayload = { title: string; body: string; url: string; tag?: string; badge?: number; kind?: "message" | "call" | "mention"; renotify?: boolean };

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

/** Manda para todas as inscrições das pessoas. Inscrição que o navegador cancelou (404/410) é apagada. */
export async function pushToUsers(userIds: string[], payload: PushPayload, fetcher: Fetcher = fetch): Promise<{ sent: number; removed: number }> {
  const keys = vapidKeys();
  if (!keys || !userIds.length) return { sent: 0, removed: 0 };
  const subs = await db.select().from(waPushSubs).where(inArray(waPushSubs.userId, [...new Set(userIds)]));
  let sent = 0;
  const dead: string[] = [];
  const body = Buffer.from(JSON.stringify(payload).slice(0, 3500));
  await Promise.all(
    subs.map(async (s) => {
      try {
        const r = await fetcher(s.endpoint, {
          method: "POST",
          headers: {
            Authorization: vapidAuthorization(s.endpoint, keys),
            "Content-Encoding": "aes128gcm",
            "Content-Type": "application/octet-stream",
            TTL: payload.kind === "call" ? "60" : "86400",
            Urgency: payload.kind === "call" ? "high" : "normal",
            ...(payload.tag ? { Topic: payload.tag.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32) } : {}),
          },
          body: new Uint8Array(encryptPayload(body, s.p256dh, s.auth)),
          signal: AbortSignal.timeout(8000),
        });
        if (r.status === 404 || r.status === 410) dead.push(s.id);
        else if (r.ok) {
          sent++;
          await db.update(waPushSubs).set({ lastOkAt: new Date() }).where(eq(waPushSubs.id, s.id));
        }
      } catch {
        // serviço de push fora do ar: tenta na próxima
      }
    }),
  );
  if (dead.length) await db.delete(waPushSubs).where(inArray(waPushSubs.id, dead));
  return { sent, removed: dead.length };
}

export async function saveSubscription(affiliateId: string, userId: string, sub: { endpoint?: string; keys?: { p256dh?: string; auth?: string } }, userAgent: string | null) {
  const endpoint = String(sub.endpoint ?? "");
  const p256dh = String(sub.keys?.p256dh ?? "");
  const auth = String(sub.keys?.auth ?? "");
  if (!/^https:\/\//.test(endpoint) || endpoint.length > 1000) throw new Error("Endereço de push inválido");
  if (fromB64u(p256dh).length !== 65 || fromB64u(auth).length < 16) throw new Error("Chaves de push inválidas");
  await db
    .insert(waPushSubs)
    .values({ affiliateId, userId, endpoint, p256dh, auth, userAgent: userAgent?.slice(0, 300) ?? null })
    .onConflictDoUpdate({ target: waPushSubs.endpoint, set: { affiliateId, userId, p256dh, auth, userAgent: userAgent?.slice(0, 300) ?? null } });
}

export async function removeSubscription(userId: string, endpoint: string) {
  await db.delete(waPushSubs).where(and(eq(waPushSubs.userId, userId), eq(waPushSubs.endpoint, endpoint)));
}
