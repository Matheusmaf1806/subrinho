/** Infra do WhatsApp: fila do tempo real, arquivos da agência, credenciais e erros. */
import { and, eq, gt, sql } from "drizzle-orm";
import { db, type Tx } from "@/server/db";
import { files } from "@/server/db/schema";
import { waAccounts, waFeed, waFiles, type WaAccount } from "@/server/db/whatsapp-schema";
import { openSecret } from "@/server/auth/totp";
import { GraphClient } from "./graph";
import { InstagramClient } from "./instagram-client";

/** Erro mostrado ao atendente como veio (já em português). */
export class WaError extends Error {
  constructor(
    message: string,
    readonly code: string = "WA",
  ) {
    super(message);
    this.name = "WaError";
  }
}

// ───────────── Tempo real ─────────────

export type FeedKind = "message" | "conversation" | "contact" | "mention" | "account" | "broadcast" | "call";

export async function publish(tx: Tx, affiliateId: string, conversationId: string | null, kind: FeedKind) {
  await tx.insert(waFeed).values({ affiliateId, conversationId, kind });
}

export async function feedSince(affiliateId: string, seq: number, limit = 500) {
  return db
    .select({ seq: waFeed.seq, conversationId: waFeed.conversationId, kind: waFeed.kind })
    .from(waFeed)
    .where(and(eq(waFeed.affiliateId, affiliateId), gt(waFeed.seq, seq)))
    .orderBy(waFeed.seq)
    .limit(limit);
}

export async function feedHead(affiliateId: string): Promise<number> {
  const [r] = await db.select({ m: sql<number>`coalesce(max(${waFeed.seq}), 0)::bigint` }).from(waFeed).where(eq(waFeed.affiliateId, affiliateId));
  return Number(r?.m ?? 0);
}

// ───────────── Arquivos ─────────────

export async function saveFile(tx: Tx, affiliateId: string, f: { data: Buffer; mime: string; filename: string; userId?: string | null }): Promise<string> {
  const [row] = await tx
    .insert(files)
    .values({ filename: f.filename.slice(0, 200) || "arquivo", mimeType: f.mime || "application/octet-stream", size: f.data.length, data: f.data, isPublic: false, uploadedByType: f.userId ? "AFFILIATE" : null, uploadedById: f.userId ?? null })
    .returning({ id: files.id });
  await tx.insert(waFiles).values({ fileId: row.id, affiliateId });
  return row.id;
}

export async function fileOf(affiliateId: string, fileId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(fileId)) return null;
  const [f] = await db
    .select({ id: files.id, filename: files.filename, mimeType: files.mimeType, size: files.size, data: files.data })
    .from(files)
    .innerJoin(waFiles, eq(waFiles.fileId, files.id))
    .where(and(eq(files.id, fileId), eq(waFiles.affiliateId, affiliateId)));
  return f ?? null;
}

export async function fileMeta(affiliateId: string, fileId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(fileId)) return null;
  const [f] = await db
    .select({ id: files.id, filename: files.filename, mimeType: files.mimeType, size: files.size })
    .from(files)
    .innerJoin(waFiles, eq(waFiles.fileId, files.id))
    .where(and(eq(files.id, fileId), eq(waFiles.affiliateId, affiliateId)));
  return f ?? null;
}

// ───────────── Credenciais ─────────────

/** Conta do Direct do Instagram (não tem número, modelos, ligações nem coexistência). */
export const isInstagram = (a: { channel?: string | null; phoneNumberId?: string | null }) => a.channel === "INSTAGRAM" || !!a.phoneNumberId?.startsWith("ig:");

export function clientFor(account: Pick<WaAccount, "accessToken" | "graphVersion" | "phoneNumberId" | "wabaId">): GraphClient {
  if (isInstagram(account)) throw new WaError("Isto só existe no WhatsApp, não no Instagram", "CHANNEL");
  const token = openSecret(account.accessToken);
  if (!token) throw new WaError("Token da Meta ilegível: cole o token de novo em Configurações › Conexão", "TOKEN");
  return new GraphClient({ token, version: account.graphVersion, phoneNumberId: account.phoneNumberId, wabaId: account.wabaId });
}

/** Cliente do Direct: token da página (wabaId guarda o id da página). */
export function igClientFor(account: Pick<WaAccount, "accessToken" | "appSecret" | "graphVersion" | "wabaId">): InstagramClient {
  const token = openSecret(account.accessToken);
  if (!token) throw new WaError("Acesso da página ilegível: em Captação, entre com o Facebook de novo", "TOKEN");
  return new InstagramClient(token, openSecret(account.appSecret), account.wabaId, account.graphVersion);
}

/** Só para baixar anexo recebido: o endereço da Meta já vem assinado, então serve mesmo sem o código de acesso
 * (que sai da conta quando o Direct é desligado ou a página é desconectada). */
export function igMediaClient(account: Pick<WaAccount, "accessToken" | "appSecret" | "graphVersion" | "wabaId">): InstagramClient {
  return new InstagramClient(openSecret(account.accessToken) ?? "", null, account.wabaId, account.graphVersion);
}

export async function accountById(id: string) {
  const [a] = await db.select().from(waAccounts).where(eq(waAccounts.id, id));
  return a ?? null;
}

/** Limite de tamanho para guardar mídia recebida (MB). Acima disso fica só o aviso com o nome do arquivo. */
export function maxStoredBytes(): number {
  return Number(process.env.WHATSAPP_MEDIA_MAX_MB || 100) * 1024 * 1024;
}
