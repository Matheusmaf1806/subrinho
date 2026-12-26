/**
 * Direct do Instagram: recebe as mensagens que chegam pelo aviso da página (objeto "instagram") e as põe na
 * caixa de entrada pela mesma porta do WhatsApp (ingestInbound). Ligar e desligar fica em leads.ts, junto da página.
 */
import { and, count, eq, inArray, lte, sql } from "drizzle-orm";
import { db } from "@/server/db";
import { waAccounts, waContacts, waLeadPages, waMessages, waWebhookLog, type WaAccount, type WaContact, type WaLeadPage } from "@/server/db/whatsapp-schema";
import { applyStatus, ingestInbound, type InboundResult } from "./inbox";
import { recordComments } from "./instagram-comments";
import { igRawId, parseInstagram, parseInstagramComments } from "./instagram-rules";
import { igClientFor, publish } from "./store";

/** Falta buscar o nome e o @ (a Meta não manda no aviso)? Decidido logo ao receber, antes das mensagens seguintes. */
async function needsProfile(contact: WaContact): Promise<boolean> {
  // quem veio de um comentário só tem o @: na primeira resposta pelo Direct, busca o nome do perfil
  const fromComment = contact.originKind === "COMMENT" && !contact.name && contact.profileName === contact.igUsername;
  if (!fromComment) return !(contact.igUsername || contact.profileName);
  const [{ n }] = await db.select({ n: count() }).from(waMessages).where(and(eq(waMessages.contactId, contact.id), eq(waMessages.direction, "IN")));
  return n <= 1;
}

/** Busca na Meta o nome e o @ de quem escreveu. */
async function fillProfile(acc: WaAccount, contact: WaContact, conversationId: string | null): Promise<void> {
  try {
    const p = await igClientFor(acc).profile(igRawId(contact.waId));
    if (!p.name && !p.username) return;
    await db.update(waContacts).set({ profileName: p.name ?? p.username, igUsername: p.username, updatedAt: new Date() }).where(eq(waContacts.id, contact.id));
    await db.transaction((tx) => publish(tx, acc.affiliateId, conversationId, "contact"));
  } catch {
    // sem o perfil o contato aparece como "Instagram" até a próxima mensagem
  }
}

/** O Instagram avisa só a última mensagem lida: as anteriores também foram. */
async function markReadUpTo(waMessageId: string, at: Date): Promise<void> {
  const [m] = await db.select({ conversationId: waMessages.conversationId, affiliateId: waMessages.affiliateId, createdAt: waMessages.createdAt }).from(waMessages).where(eq(waMessages.waMessageId, waMessageId));
  if (!m) return;
  const r = await db
    .update(waMessages)
    .set({ status: "READ", readAt: at })
    .where(and(eq(waMessages.conversationId, m.conversationId), eq(waMessages.direction, "OUT"), inArray(waMessages.status, ["SENT", "DELIVERED"]), lte(waMessages.createdAt, m.createdAt)))
    .returning({ id: waMessages.id });
  if (r.length) await db.transaction((tx) => publish(tx, m.affiliateId, m.conversationId, "message"));
}

/**
 * Trata um aviso do Instagram que chegou pelo endereço da página `p` (assinatura já conferida com a chave do app).
 * O mesmo app pode servir Instagrams de várias páginas: cada evento vai para a conta do Instagram dele.
 */
export async function receiveInstagram(p: WaLeadPage, body: unknown): Promise<{ effects: InboundResult[]; comments: string[]; followUps: (() => Promise<void>)[] }> {
  const effects: InboundResult[] = [];
  const comments: string[] = [];
  const followUps: (() => Promise<void>)[] = [];
  const profiled = new Set<string>();
  const accounts = new Map<string, WaAccount | null>();
  const accountOf = async (phoneNumberId: string) => {
    let acc = accounts.get(phoneNumberId);
    if (acc === undefined) {
      const [row] = await db
        .select({ a: waAccounts })
        .from(waAccounts)
        .innerJoin(waLeadPages, eq(waLeadPages.id, waAccounts.leadPageId))
        .where(and(eq(waAccounts.phoneNumberId, phoneNumberId), eq(waAccounts.channel, "INSTAGRAM"), eq(waLeadPages.appId, p.appId)));
      acc = row?.a ?? null;
      accounts.set(phoneNumberId, acc);
      if (acc) {
        await db.update(waAccounts).set({ lastWebhookAt: new Date() }).where(eq(waAccounts.id, acc.id));
        await db.insert(waWebhookLog).values({ accountId: acc.id, signatureOk: true, payload: body as Record<string, unknown> });
      }
    }
    return acc;
  };
  // comentários: só registra aqui (rápido); a resposta no Direct sai depois do 200
  const byAccount = new Map<string, ReturnType<typeof parseInstagramComments>>();
  for (const c of parseInstagramComments(body)) byAccount.set(c.phoneNumberId, [...(byAccount.get(c.phoneNumberId) ?? []), c]);
  for (const [phoneNumberId, list] of byAccount) {
    try {
      const acc = await accountOf(phoneNumberId);
      if (acc && acc.status !== "DISABLED") comments.push(...(await recordComments(acc, list)));
    } catch (e) {
      console.error("[whatsapp] comentário do instagram:", e instanceof Error ? e.message : e);
    }
  }
  for (const ev of parseInstagram(body)) {
    try {
      const acc = await accountOf(ev.phoneNumberId);
      if (!acc || acc.status === "DISABLED") continue;
      if (ev.kind === "status") {
        await applyStatus(ev, acc.affiliateId);
        await markReadUpTo(ev.waMessageId, ev.timestamp);
        continue;
      }
      const r = await ingestInbound(ev, acc);
      // o perfil é buscado na Meta depois da resposta ao aviso (uma busca lenta não pode atrasar o 200)
      const contact = r.contact;
      if (contact && !profiled.has(contact.id) && (await needsProfile(contact))) {
        profiled.add(contact.id);
        followUps.push(() => fillProfile(acc, contact, r.conversation?.id ?? null));
      }
      effects.push(r);
    } catch (e) {
      console.error("[whatsapp] instagram:", e instanceof Error ? e.message : e);
    }
  }
  return { effects, comments, followUps };
}

/** Conta do Direct criada a partir desta página (ligada ou desligada). */
export async function instagramAccountOf(leadPageId: string): Promise<WaAccount | null> {
  const [a] = await db.select().from(waAccounts).where(and(eq(waAccounts.leadPageId, leadPageId), eq(waAccounts.channel, "INSTAGRAM"))).orderBy(sql`${waAccounts.status} = 'DISABLED'`);
  return a ?? null;
}
