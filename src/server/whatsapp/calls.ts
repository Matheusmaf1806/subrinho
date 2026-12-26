/**
 * Chamadas de voz pelo WhatsApp (Calling API da Meta), atendidas no navegador com WebRTC.
 *
 * Cliente liga: a Meta manda o webhook "connect" com a oferta SDP; o atendente atende no navegador,
 * que gera a resposta SDP; aqui mandamos pre_accept e accept com a mesma SDP. O áudio vai direto
 * entre o navegador e a Meta (o servidor só faz a sinalização).
 * Agência liga: precisa da permissão do cliente (pedido interativo, vale 7 dias ou para sempre).
 *
 * Requisitos da Meta: número só na Cloud API (não funciona em coexistência), limite de mensagens
 * de pelo menos 2.000 por dia (números de teste estão isentos) e o campo "calls" assinado no webhook.
 */
import { and, desc, eq, gt, inArray, isNull, or } from "drizzle-orm";
import { db } from "@/server/db";
import { affiliateUsers } from "@/server/db/schema";
import {
  waAccounts,
  waCalls,
  waContacts,
  waConversations,
  type WaAccount,
  type WaCall,
} from "@/server/db/whatsapp-schema";
import { GraphError } from "./graph";
import {
  addEvent,
  defaultStageId,
  ensureConversation,
  openConversation,
  sendMessage,
  upsertContact,
} from "./inbox";
import type { CallEvent } from "./parse";
import { windowOpen } from "./rules";
import { clientFor, publish, WaError } from "./store";

const TERMINAL = ["ENDED", "MISSED", "REJECTED", "FAILED"];

export function fmtDuration(sec: number | null | undefined): string {
  const s = Math.max(0, Math.round(sec ?? 0));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  return s % 60 ? `${m} min ${s % 60} s` : `${m} min`;
}

// ───────────── Webhook ─────────────

/** Grava o que a Meta avisou sobre uma ligação. */
export async function ingestCall(
  ev: CallEvent,
  acc: WaAccount,
): Promise<WaCall | null> {
  if (!ev.callId) return null;
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(waCalls)
      .where(and(eq(waCalls.waCallId, ev.callId), eq(waCalls.affiliateId, acc.affiliateId)))
      .for("update");

    if (ev.event === "connect" && ev.direction === "USER_INITIATED") {
      // a Meta pode repetir o "connect": a primeira vale
      if (existing) return existing;
      const stage = await defaultStageId(tx, acc.affiliateId);
      const { contact } = await upsertContact(tx, acc.affiliateId, ev.from, {
        profileName: ev.profileName,
        source: "INBOUND",
        defaultStageId: stage,
      });
      if (contact.blocked) return null;
      const { conv: found } = await ensureConversation(tx, acc, contact.id);
      // ligação do cliente abre a conversa, como uma mensagem
      const conv = await openConversation(tx, found, "CONTACT");
      // o cliente desligou e ligou de novo antes do "terminate" chegar: a anterior ficou sem resposta
      const stale = await tx
        .update(waCalls)
        .set({ status: "MISSED", endedAt: new Date() })
        .where(
          and(
            eq(waCalls.contactId, contact.id),
            eq(waCalls.direction, "IN"),
            eq(waCalls.status, "RINGING"),
            isNull(waCalls.endedAt),
          ),
        )
        .returning({ id: waCalls.id });
      if (stale.length)
        await addEvent(
          tx,
          conv,
          "Ligação perdida: ninguém atendeu",
          { id: null, name: null },
          { callId: stale[0].id },
        );
      const [call] = await tx
        .insert(waCalls)
        .values({
          affiliateId: acc.affiliateId,
          accountId: acc.id,
          conversationId: conv.id,
          contactId: contact.id,
          waCallId: ev.callId,
          direction: "IN",
          status: "RINGING",
          offerSdp: ev.sdp,
        })
        .returning();
      await addEvent(
        tx,
        conv,
        "O cliente está ligando pelo WhatsApp",
        { id: null, name: null },
        { callId: call.id },
      );
      await publish(tx, acc.affiliateId, conv.id, "call");
      return call;
    }
    if (!existing) return null;

    if (ev.event === "connect" && ev.direction === "BUSINESS_INITIATED") {
      // ligação da agência atendida: chega a resposta SDP do celular do cliente
      const [u] = await tx
        .update(waCalls)
        .set({
          answerSdp: ev.sdp ?? existing.answerSdp,
          status: "ACCEPTED",
          answeredAt: existing.answeredAt ?? new Date(),
        })
        .where(eq(waCalls.id, existing.id))
        .returning();
      await publish(tx, acc.affiliateId, existing.conversationId, "call");
      return u;
    }
    if (ev.event === "status") {
      if (TERMINAL.includes(existing.status)) return existing;
      const status =
        ev.status === "ACCEPTED"
          ? "ACCEPTED"
          : ev.status === "REJECTED"
            ? "REJECTED"
            : existing.status;
      const [u] = await tx
        .update(waCalls)
        .set({
          status,
          ...(status === "ACCEPTED" && !existing.answeredAt
            ? { answeredAt: new Date() }
            : {}),
          ...(status === "REJECTED" ? { endedAt: new Date() } : {}),
        })
        .where(eq(waCalls.id, existing.id))
        .returning();
      if (status === "REJECTED") {
        const [conv] = await tx
          .select()
          .from(waConversations)
          .where(eq(waConversations.id, existing.conversationId));
        if (conv)
          await addEvent(
            tx,
            conv,
            "O cliente recusou a ligação",
            { id: null, name: null },
            { callId: existing.id },
          );
      }
      await publish(tx, acc.affiliateId, existing.conversationId, "call");
      return u;
    }

    // terminate
    if (
      TERMINAL.includes(existing.status) &&
      existing.endedAt &&
      existing.status !== "ACCEPTED"
    )
      return existing;
    const answered = !!existing.answeredAt || (ev.duration ?? 0) > 0;
    const failed = ev.status === "FAILED";
    const status = answered
      ? "ENDED"
      : existing.status === "REJECTED"
        ? "REJECTED"
        : existing.direction === "IN"
          ? "MISSED"
          : failed
            ? "FAILED"
            : "MISSED";
    const duration =
      ev.duration ??
      (existing.answeredAt
        ? Math.round((Date.now() - existing.answeredAt.getTime()) / 1000)
        : null);
    const [u] = await tx
      .update(waCalls)
      .set({
        status,
        endedAt: ev.endTime ?? new Date(),
        duration: answered ? duration : null,
      })
      .where(eq(waCalls.id, existing.id))
      .returning();
    const [conv] = await tx
      .select()
      .from(waConversations)
      .where(eq(waConversations.id, existing.conversationId));
    if (conv && existing.status !== "REJECTED") {
      const text =
        status === "ENDED"
          ? `${existing.direction === "IN" ? "Ligação recebida" : "Ligação feita"}: ${fmtDuration(duration)}`
          : existing.direction === "IN"
            ? "Ligação perdida: ninguém atendeu"
            : "O cliente não atendeu a ligação";
      await addEvent(
        tx,
        conv,
        text,
        { id: null, name: null },
        { callId: existing.id, callStatus: status, duration },
      );
      if (status === "MISSED" && existing.direction === "IN")
        await tx
          .update(waConversations)
          .set({ awaitingReply: true, updatedAt: new Date() })
          .where(eq(waConversations.id, conv.id));
    }
    await publish(tx, acc.affiliateId, existing.conversationId, "call");
    return u;
  });
}

// ───────────── Painel do atendente ─────────────

export type CallView = {
  id: string;
  direction: "IN" | "OUT";
  status: string;
  conversationId: string;
  contactName: string;
  phone: string;
  offerSdp: string | null;
  answerSdp: string | null;
  agentId: string | null;
  agentName: string | null;
  createdAt: string;
  answeredAt: string | null;
};

/** Ligações tocando ou em andamento na agência (para a faixa de ligação em todas as telas). */
export async function liveCalls(affiliateId: string): Promise<CallView[]> {
  const rows = await db
    .select({
      call: waCalls,
      contact: waContacts,
      agentName: affiliateUsers.name,
    })
    .from(waCalls)
    .innerJoin(waContacts, eq(waContacts.id, waCalls.contactId))
    .leftJoin(affiliateUsers, eq(affiliateUsers.id, waCalls.agentId))
    .where(
      and(
        eq(waCalls.affiliateId, affiliateId),
        inArray(waCalls.status, ["RINGING", "ACCEPTED"]),
        isNull(waCalls.endedAt),
        gt(waCalls.createdAt, new Date(Date.now() - 3 * 3_600_000)),
      ),
    )
    .orderBy(desc(waCalls.createdAt))
    .limit(10);
  return (
    rows
      // tocando há mais de 2 minutos: a Meta já desistiu
      .filter(
        (r) =>
          r.call.status !== "RINGING" ||
          Date.now() - r.call.createdAt.getTime() < 120_000,
      )
      .map((r) => ({
        id: r.call.id,
        direction: r.call.direction as "IN" | "OUT",
        status: r.call.status,
        conversationId: r.call.conversationId,
        contactName:
          r.contact.name || r.contact.profileName || `+${r.contact.waId}`,
        phone: r.contact.waId,
        offerSdp: r.call.offerSdp,
        answerSdp: r.call.answerSdp,
        agentId: r.call.agentId,
        agentName: r.agentName,
        createdAt: r.call.createdAt.toISOString(),
        answeredAt: r.call.answeredAt?.toISOString() ?? null,
      }))
  );
}

async function callWithAccount(affiliateId: string, callId: string) {
  const [row] = await db
    .select({ call: waCalls, account: waAccounts })
    .from(waCalls)
    .innerJoin(waAccounts, eq(waAccounts.id, waCalls.accountId))
    .where(and(eq(waCalls.id, callId), eq(waCalls.affiliateId, affiliateId)));
  if (!row) throw new WaError("Ligação não encontrada", "NOT_FOUND");
  return row;
}

function graphMessage(e: unknown): string {
  return e instanceof GraphError || e instanceof Error ? e.message : String(e);
}

/** Atende: pre_accept e accept com a mesma SDP de resposta gerada pelo navegador. */
export async function answerCall(
  affiliateId: string,
  callId: string,
  agent: { id: string; name: string },
  sdp: string,
): Promise<void> {
  if (!sdp || !sdp.startsWith("v="))
    throw new WaError("Resposta de áudio inválida");
  const { call, account } = await callWithAccount(affiliateId, callId);
  // só um atendente atende
  const [claimed] = await db
    .update(waCalls)
    .set({ agentId: agent.id, answerSdp: sdp })
    .where(
      and(
        eq(waCalls.id, call.id),
        eq(waCalls.status, "RINGING"),
        or(isNull(waCalls.agentId), eq(waCalls.agentId, agent.id)),
      ),
    )
    .returning();
  if (!claimed) throw new WaError("Outra pessoa já atendeu ou a ligação caiu");
  const client = clientFor(account);
  try {
    const session = { sdp_type: "answer", sdp };
    await client.callAction({
      call_id: call.waCallId,
      action: "pre_accept",
      session,
    });
    await client.callAction({
      call_id: call.waCallId,
      action: "accept",
      session,
    });
  } catch (e) {
    await db
      .update(waCalls)
      .set({
        status: "FAILED",
        error: graphMessage(e).slice(0, 300),
        endedAt: new Date(),
      })
      .where(eq(waCalls.id, call.id));
    await db.transaction((tx) =>
      publish(tx, affiliateId, call.conversationId, "call"),
    );
    throw new WaError(`Não deu para atender: ${graphMessage(e)}`);
  }
  await db.transaction(async (tx) => {
    await tx
      .update(waCalls)
      .set({ status: "ACCEPTED", answeredAt: new Date() })
      .where(eq(waCalls.id, call.id));
    const [conv] = await tx
      .select()
      .from(waConversations)
      .where(eq(waConversations.id, call.conversationId));
    if (conv) {
      await addEvent(tx, conv, `${agent.name} atendeu a ligação`, agent, {
        callId: call.id,
      });
      if (!conv.assigneeId)
        await tx
          .update(waConversations)
          .set({ assigneeId: agent.id })
          .where(eq(waConversations.id, conv.id));
    }
    await publish(tx, affiliateId, call.conversationId, "call");
  });
}

export async function rejectCall(
  affiliateId: string,
  callId: string,
  agent: { id: string; name: string },
): Promise<void> {
  const { call, account } = await callWithAccount(affiliateId, callId);
  if (call.status !== "RINGING") return;
  await clientFor(account)
    .callAction({ call_id: call.waCallId, action: "reject" })
    .catch(() => null);
  await db.transaction(async (tx) => {
    await tx
      .update(waCalls)
      .set({ status: "REJECTED", agentId: agent.id, endedAt: new Date() })
      .where(eq(waCalls.id, call.id));
    const [conv] = await tx
      .select()
      .from(waConversations)
      .where(eq(waConversations.id, call.conversationId));
    if (conv)
      await addEvent(tx, conv, `${agent.name} recusou a ligação`, agent, {
        callId: call.id,
      });
    await publish(tx, affiliateId, call.conversationId, "call");
  });
}

/** Desliga (o webhook "terminate" da Meta grava a duração). */
export async function endCall(
  affiliateId: string,
  callId: string,
): Promise<void> {
  const { call, account } = await callWithAccount(affiliateId, callId);
  if (TERMINAL.includes(call.status)) return;
  await clientFor(account)
    .callAction({ call_id: call.waCallId, action: "terminate" })
    .catch(() => null);
  // se o webhook não vier, a ligação não fica presa como "em andamento"
  await db
    .update(waCalls)
    .set({ endedAt: call.endedAt ?? new Date() })
    .where(and(eq(waCalls.id, call.id), isNull(waCalls.endedAt)));
  await db.transaction((tx) =>
    publish(tx, affiliateId, call.conversationId, "call"),
  );
}

/** Liga para o cliente (precisa da permissão dele). O navegador manda a oferta SDP. */
export async function startCall(
  affiliateId: string,
  conversationId: string,
  agent: { id: string; name: string },
  sdp: string,
): Promise<{ callId: string }> {
  if (!sdp || !sdp.startsWith("v="))
    throw new WaError("Oferta de áudio inválida");
  const [row] = await db
    .select({ conv: waConversations, account: waAccounts, contact: waContacts })
    .from(waConversations)
    .innerJoin(waAccounts, eq(waAccounts.id, waConversations.accountId))
    .innerJoin(waContacts, eq(waContacts.id, waConversations.contactId))
    .where(
      and(
        eq(waConversations.id, conversationId),
        eq(waConversations.affiliateId, affiliateId),
      ),
    );
  if (!row) throw new WaError("Conversa não encontrada", "NOT_FOUND");
  const { account, contact } = row;
  if (!account.callingEnabled)
    throw new WaError(
      "As ligações não estão ligadas neste número (Configurações, Números)",
    );
  if (contact.blocked) throw new WaError("Contato bloqueado");
  if (!contact.callPermissionUntil || contact.callPermissionUntil < new Date())
    throw new WaError(
      "O cliente ainda não autorizou ligações. Peça a permissão primeiro.",
      "PERMISSION",
    );
  let waCallId: string;
  try {
    const r = await clientFor(account).callAction({
      to: contact.waId,
      action: "connect",
      session: { sdp_type: "offer", sdp },
    });
    waCallId = r.calls?.[0]?.id ?? "";
    if (!waCallId)
      throw new WaError("A Meta não devolveu o identificador da ligação");
  } catch (e) {
    if (e instanceof GraphError && e.code === 138006)
      await db
        .update(waContacts)
        .set({ callPermissionUntil: null })
        .where(eq(waContacts.id, contact.id));
    throw new WaError(graphMessage(e));
  }
  const call = await db.transaction(async (tx) => {
    const [c] = await tx
      .insert(waCalls)
      .values({
        affiliateId,
        accountId: account.id,
        conversationId,
        contactId: contact.id,
        waCallId,
        direction: "OUT",
        status: "RINGING",
        offerSdp: sdp,
        agentId: agent.id,
      })
      .returning();
    await addEvent(tx, row.conv, `${agent.name} ligou para o cliente`, agent, {
      callId: c.id,
    });
    await publish(tx, affiliateId, conversationId, "call");
    return c;
  });
  return { callId: call.id };
}

/** Pede ao cliente permissão para a agência ligar (a Meta limita a 1 por dia e 2 por semana). */
export async function requestCallPermission(
  affiliateId: string,
  conversationId: string,
  agent: { id: string; name: string },
): Promise<void> {
  const [row] = await db
    .select({ conv: waConversations, account: waAccounts, contact: waContacts })
    .from(waConversations)
    .innerJoin(waAccounts, eq(waAccounts.id, waConversations.accountId))
    .innerJoin(waContacts, eq(waContacts.id, waConversations.contactId))
    .where(
      and(
        eq(waConversations.id, conversationId),
        eq(waConversations.affiliateId, affiliateId),
      ),
    );
  if (!row) throw new WaError("Conversa não encontrada", "NOT_FOUND");
  if (!row.account.callingEnabled)
    throw new WaError(
      "As ligações não estão ligadas neste número (Configurações, Números)",
    );
  if (!windowOpen(row.conv.lastInboundAt))
    throw new WaError(
      "Fora da janela de 24 horas: o pedido de permissão só vai com a conversa aberta",
    );
  if (
    row.contact.callPermissionAskedAt &&
    Date.now() - row.contact.callPermissionAskedAt.getTime() < 24 * 3_600_000
  )
    throw new WaError(
      "Já pedimos permissão nas últimas 24 horas. A Meta permite um pedido por dia.",
    );
  const text =
    "Podemos te ligar pelo WhatsApp para falar sobre a sua viagem? Assim fica mais rápido.";
  const r = await sendMessage({
    conversationId,
    content: {
      type: "interactive",
      interactive: {
        type: "call_permission_request",
        action: { name: "call_permission_request" },
        body: { text },
      },
      preview: text,
    },
    actor: agent,
    source: "AGENT",
  });
  if (!r.ok) throw new WaError(r.error ?? "Não foi possível pedir a permissão");
  await db
    .update(waContacts)
    .set({ callPermissionAskedAt: new Date() })
    .where(eq(waContacts.id, row.contact.id));
}

/** Resposta do cliente ao pedido de permissão (vem como mensagem interativa). */
export async function applyCallPermission(
  contactId: string,
  payload: Record<string, unknown> | null,
): Promise<void> {
  if (payload?.interactiveType !== "call_permission_reply") return;
  const accepted = payload.response === "accept";
  const until = accepted
    ? payload.permanent
      ? new Date("2099-12-31T00:00:00Z")
      : payload.expiresAt
        ? new Date(String(payload.expiresAt))
        : new Date(Date.now() + 7 * 86_400_000)
    : null;
  await db
    .update(waContacts)
    .set({ callPermissionUntil: until, updatedAt: new Date() })
    .where(eq(waContacts.id, contactId));
}

/** Liga ou desliga as chamadas do número na Meta (e o ícone de telefone na conversa do cliente). */
export async function setCalling(
  affiliateId: string,
  accountId: string,
  enabled: boolean,
  iconVisible: boolean,
): Promise<void> {
  const [acc] = await db
    .select()
    .from(waAccounts)
    .where(
      and(
        eq(waAccounts.id, accountId),
        eq(waAccounts.affiliateId, affiliateId),
      ),
    );
  if (!acc) throw new WaError("Número não encontrado", "NOT_FOUND");
  if (acc.channel === "INSTAGRAM") throw new WaError("Ligações existem só no WhatsApp");
  if (enabled && acc.coexistence)
    throw new WaError(
      "A Meta não permite ligações em números que também usam o app do WhatsApp Business (coexistência)",
    );
  try {
    await clientFor(acc).updateSettings({
      calling: {
        status: enabled ? "ENABLED" : "DISABLED",
        ...(enabled
          ? {
              call_icon_visibility: iconVisible ? "DEFAULT" : "DISABLE_ALL",
              callback_permission_status: "ENABLED",
            }
          : {}),
      },
    });
  } catch (e) {
    throw new WaError(`A Meta não aceitou: ${graphMessage(e)}`);
  }
  await db.transaction(async (tx) => {
    await tx
      .update(waAccounts)
      .set({
        callingEnabled: enabled,
        callIconVisible: iconVisible,
        callingSyncedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(waAccounts.id, acc.id));
    await publish(tx, affiliateId, null, "account");
  });
}
