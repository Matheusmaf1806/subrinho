/**
 * Automações (fluxos e sequências): gatilho → etapas (enviar, esperar, condição, etiqueta, funil,
 * campo, atribuir, nota, fechar). Cada contato percorre a automação numa "execução" (wa_automation_runs)
 * que o agendador retoma quando a espera termina. Também cuida do que acontece depois de cada mensagem
 * recebida: descadastro, boas-vindas, ausência e distribuição automática.
 */
import { aiOnOpen, aiShouldHandle, scheduleAi } from "./ai";
import { csatFollowUp, sendCsat } from "./csat";
import { pushInbound } from "./push-notify";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/server/db";
import { affiliates, affiliateUsers } from "@/server/db/schema";
import {
  waAccounts,
  waAutomationRuns,
  waAutomations,
  waContacts,
  waContactTags,
  waConversations,
  waTeamMembers,
  type WaAccount,
  type WaAutomation,
  type WaRunLog,
  type WaStep,
  type WaTrigger,
} from "@/server/db/whatsapp-schema";
import { addTag, onCrmTrigger, removeTag, setField, setOptOut, setStage } from "./crm";
import { addNote, assign, closeConversation, ensureConversation, sendMessage, storeInboundMedia, SYSTEM, type Actor, type InboundResult } from "./inbox";
import { ALBUM_PREVIEW, evalCondition, isAlbumMarker, isWithinHours, keywordTrigger, matchesKeyword, nextOpening, renderVars, windowOpen } from "./rules";
import { WaError } from "./store";

export type TriggerEvent =
  | { type: "CONVERSATION_OPENED"; isNewContact: boolean }
  | { type: "KEYWORD"; text: string }
  | { type: "TAG_ADDED"; tagId: string }
  | { type: "STAGE_CHANGED"; stageId: string }
  | { type: "CONTACT_CREATED" }
  | { type: "FORM_LEAD" }
  | { type: "CONVERSATION_CLOSED" }
  | { type: "MANUAL"; automationId: string };

export function triggerMatches(t: WaTrigger, ev: TriggerEvent): boolean {
  if (t.type !== ev.type) return false;
  switch (t.type) {
    case "CONVERSATION_OPENED":
      return !t.onlyNewContacts || (ev as { isNewContact: boolean }).isNewContact;
    case "KEYWORD":
      return keywordTrigger((ev as { text: string }).text, t.keywords ?? [], t.match ?? "exact");
    case "TAG_ADDED":
      return t.tagId === (ev as { tagId: string }).tagId;
    case "STAGE_CHANGED":
      return t.stageId === (ev as { stageId: string }).stageId;
    default:
      return true;
  }
}

const MAX_DEPTH = 3;

/** Começa as automações que casam com o evento. Devolve as execuções criadas. */
export async function fireTrigger(ctx: { affiliateId: string; accountId: string | null; contactId: string; conversationId: string | null; depth?: number }, ev: TriggerEvent): Promise<string[]> {
  if ((ctx.depth ?? 0) > MAX_DEPTH) return [];
  const [contact] = await db.select({ blocked: waContacts.blocked }).from(waContacts).where(eq(waContacts.id, ctx.contactId));
  if (!contact || contact.blocked) return [];
  const list = await db
    .select()
    .from(waAutomations)
    .where(
      and(
        eq(waAutomations.affiliateId, ctx.affiliateId),
        ev.type === "MANUAL" ? eq(waAutomations.id, ev.automationId) : eq(waAutomations.active, true),
        sql`${waAutomations.trigger}->>'type' = ${ev.type}`,
      ),
    );
  const runs: string[] = [];
  for (const a of list) {
    if (ev.type !== "MANUAL" && !triggerMatches(a.trigger, ev)) continue;
    if (a.accountId && ctx.accountId && a.accountId !== ctx.accountId) continue;
    const id = await createRun(a, ctx, { once: a.oncePerContact && ev.type !== "MANUAL" });
    if (id) runs.push(id);
  }
  for (const id of runs) await processRun(id, { depth: (ctx.depth ?? 0) + 1 });
  return runs;
}

/** Cria a execução do contato (nenhuma se já houver uma em andamento, ou se "once" e ele já passou por ela). */
async function createRun(a: WaAutomation, ctx: { affiliateId: string; contactId: string; conversationId: string | null }, o: { once: boolean; note?: string }): Promise<string | null> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`wa-run:${a.id}:${ctx.contactId}`}))`);
    const existing = await tx
      .select({ status: waAutomationRuns.status })
      .from(waAutomationRuns)
      .where(and(eq(waAutomationRuns.automationId, a.id), eq(waAutomationRuns.contactId, ctx.contactId)));
    if (existing.some((r) => r.status === "RUNNING" || r.status === "WAITING")) return null;
    if (o.once && existing.length) return null;
    const [run] = await tx
      .insert(waAutomationRuns)
      .values({ affiliateId: ctx.affiliateId, automationId: a.id, contactId: ctx.contactId, conversationId: ctx.conversationId, log: [{ at: new Date().toISOString(), msg: o.note ?? `Iniciada por ${triggerLabel(a.trigger)}` }] })
      .returning({ id: waAutomationRuns.id });
    return run.id;
  });
}

/** Começa uma automação já escolhida para o contato (comentário no Instagram: o gatilho foi conferido antes). */
export async function startAutomation(a: WaAutomation, ctx: { affiliateId: string; contactId: string; conversationId: string | null }, note: string): Promise<string | null> {
  if (!a.steps?.length) return null;
  const id = await createRun(a, ctx, { once: false, note });
  if (id) await processRun(id, { depth: 1 });
  return id;
}

export function triggerLabel(t: WaTrigger): string {
  switch (t.type) {
    case "CONVERSATION_OPENED":
      return t.onlyNewContacts ? "primeira conversa de um contato novo" : "conversa aberta";
    case "KEYWORD":
      return `palavra-chave (${(t.keywords ?? []).join(", ")})`;
    case "TAG_ADDED":
      return "etiqueta adicionada";
    case "STAGE_CHANGED":
      return "mudança de etapa do funil";
    case "CONTACT_CREATED":
      return "contato novo";
    case "FORM_LEAD":
      return "lead de formulário da Meta";
    case "CONVERSATION_CLOSED":
      return "conversa fechada";
    case "MANUAL":
      return "início manual";
    case "IG_COMMENT":
      return t.match === "any" || !t.keywords?.length ? "comentário no Instagram" : `comentário no Instagram (${t.keywords.join(", ")})`;
  }
}

// liga os gatilhos de CRM (etiqueta/etapa) sem import circular
onCrmTrigger(async (ev, c) => {
  await fireTrigger({ affiliateId: c.affiliateId, accountId: null, contactId: c.contactId, conversationId: null, depth: c.depth + 1 }, ev);
});

// ───────────── Execução ─────────────

const RUN_ACTOR: Actor = { id: null, name: "Automação" };

async function automatedSentLastMinute(accountId: string): Promise<number> {
  const r = await db.execute<{ n: number }>(sql`select count(*)::int as n from wa_messages where account_id = ${accountId} and direction = 'OUT' and source in ('AUTOMATION','BROADCAST') and created_at > now() - interval '60 seconds'`);
  return Number(r.rows[0]?.n ?? 0);
}

async function resolveConversation(run: { affiliateId: string; contactId: string; conversationId: string | null }, automation: WaAutomation) {
  if (run.conversationId) {
    // só uma conversa do próprio contato (e da mesma agência)
    const [c] = await db
      .select()
      .from(waConversations)
      .where(and(eq(waConversations.id, run.conversationId), eq(waConversations.contactId, run.contactId), eq(waConversations.affiliateId, run.affiliateId)));
    if (c) return c;
  }
  const conds = [eq(waConversations.contactId, run.contactId)];
  if (automation.accountId) conds.push(eq(waConversations.accountId, automation.accountId));
  const [recent] = await db.select().from(waConversations).where(and(...conds)).orderBy(desc(sql`coalesce(${waConversations.lastMessageAt}, ${waConversations.createdAt})`)).limit(1);
  if (recent) return recent;
  const [acc] = await db
    .select()
    .from(waAccounts)
    .where(and(eq(waAccounts.affiliateId, run.affiliateId), automation.accountId ? eq(waAccounts.id, automation.accountId) : and(sql`${waAccounts.status} <> 'DISABLED'`, eq(waAccounts.channel, "WHATSAPP"))))
    .orderBy(waAccounts.createdAt)
    .limit(1);
  if (!acc) return null;
  const { conv } = await db.transaction((tx) => ensureConversation(tx, acc, run.contactId));
  return conv;
}

export function stepLabel(s: WaStep): string {
  switch (s.type) {
    case "SEND_TEXT":
      return "Enviar mensagem";
    case "SEND_TEMPLATE":
      return "Enviar modelo";
    case "SEND_MEDIA":
      return "Enviar arquivo";
    case "WAIT":
      return `Esperar ${s.amount} ${s.unit === "minutes" ? "min" : s.unit === "hours" ? "h" : s.amount === 1 ? "dia" : "dias"}`;
    case "WAIT_HOURS":
      return "Esperar o horário de atendimento";
    case "CONDITION":
      return "Condição";
    case "ADD_TAG":
      return "Adicionar etiqueta";
    case "REMOVE_TAG":
      return "Remover etiqueta";
    case "SET_STAGE":
      return "Mudar etapa do funil";
    case "SET_FIELD":
      return "Preencher campo";
    case "ASSIGN":
      return "Atribuir";
    case "ADD_NOTE":
      return "Nota interna";
    case "CLOSE":
      return "Fechar conversa";
    case "STOP":
      return "Encerrar automação";
  }
}

/**
 * Roda uma execução até a próxima espera (ou o fim). Seguro para chamar de vários lugares ao mesmo
 * tempo: a execução é "travada" por 2 minutos enquanto roda.
 */
export async function processRun(runId: string, opts: { depth?: number; now?: Date } = {}): Promise<string | null> {
  const claimed = await db.execute<{ id: string }>(sql`
    update wa_automation_runs set locked_until = now() + interval '2 minutes'
    where id = ${runId} and status in ('RUNNING','WAITING') and next_run_at <= now()
      and (locked_until is null or locked_until < now())
    returning id`);
  if (!claimed.rows[0]) return null;
  const [run] = await db.select().from(waAutomationRuns).where(eq(waAutomationRuns.id, runId));
  const [automation] = await db.select().from(waAutomations).where(eq(waAutomations.id, run.automationId));
  const log: WaRunLog[] = [...(run.log ?? [])];
  const push = (msg: string, step?: string, ok = true) => log.push({ at: new Date().toISOString(), step, msg, ok });
  let idx = run.stepIndex;
  let status = "RUNNING";
  let nextRunAt = new Date();
  let attempts = run.attempts;
  let lastError: string | null = null;

  const finish = async () => {
    await db
      .update(waAutomationRuns)
      .set({
        status,
        stepIndex: idx,
        nextRunAt,
        attempts,
        log: log.slice(-60),
        lastError,
        lockedUntil: null,
        ...(status === "DONE" || status === "STOPPED" || status === "FAILED" ? { finishedAt: new Date() } : {}),
      })
      // uma parada que chegou enquanto rodava (cliente respondeu, descadastro) vale: não ressuscita
      .where(and(eq(waAutomationRuns.id, runId), inArray(waAutomationRuns.status, ["RUNNING", "WAITING"])));
    return status;
  };

  if (!automation || !automation.active) {
    if (!automation || run.log.every((l) => !l.msg.startsWith("Iniciada por início manual"))) {
      status = "STOPPED";
      push("Automação desligada");
      return finish();
    }
  }

  const conv = await resolveConversation(run, automation);
  if (!conv) {
    status = "FAILED";
    lastError = "Nenhum número de WhatsApp conectado";
    push(lastError, undefined, false);
    return finish();
  }
  if (!run.conversationId) await db.update(waAutomationRuns).set({ conversationId: conv.id }).where(eq(waAutomationRuns.id, runId));
  const [account] = await db.select().from(waAccounts).where(eq(waAccounts.id, conv.accountId));
  const steps = automation.steps ?? [];
  // automação de "conversa fechada" responde sem reabrir (senão a pesquisa de satisfação se perde)
  const keepClosed = automation.trigger?.type === "CONVERSATION_CLOSED";

  for (let guard = 0; guard < 60; guard++) {
    const step = steps[idx];
    if (!step) {
      status = "DONE";
      push("Concluída");
      break;
    }
    const label = stepLabel(step);
    const [contact] = await db.select().from(waContacts).where(eq(waContacts.id, run.contactId));
    if (!contact) {
      status = "STOPPED";
      break;
    }
    const isSend = step.type === "SEND_TEXT" || step.type === "SEND_TEMPLATE" || step.type === "SEND_MEDIA";

    if (isSend) {
      // trava de segurança contra desvios em círculo: uma execução não manda mais que 30 mensagens
      const [{ n: sent } = { n: 0 }] = (await db.execute<{ n: number }>(sql`select count(*)::int as n from wa_messages where automation_run_id = ${runId}`)).rows;
      if (Number(sent) >= 30) {
        status = "FAILED";
        lastError = "Parada: esta execução já mandou 30 mensagens. Confira se algum desvio volta para um envio sem espera.";
        push(lastError, step.id, false);
        break;
      }
      if (automation.onlyBusinessHours && !isWithinHours(account.businessHours, account.timezone)) {
        const at = nextOpening(account.businessHours, account.timezone);
        status = "WAITING";
        nextRunAt = at ?? new Date(Date.now() + 3600_000);
        push(`Fora do horário de atendimento: envio às ${fmt(nextRunAt, account.timezone)}`, step.id);
        break;
      }
      // o ritmo por minuto protege o número em mensagens que a agência inicia (modelos). Resposta a quem
      // acabou de escrever (texto ou arquivo, só com a janela de 24 h aberta) sai na hora: lead de anúncio
      // não pode esperar na fila. O teto técnico da Meta (80 por segundo) fica longe disso.
      if (step.type === "SEND_TEMPLATE" && (await automatedSentLastMinute(account.id)) >= account.sendRatePerMinute) {
        status = "WAITING";
        nextRunAt = new Date(Date.now() + 20_000);
        push("Limite de envios por minuto: tentando em instantes", step.id);
        break;
      }
      try {
        const [extra] = await db
          .select({ agency: affiliates.name, agent: affiliateUsers.name })
          .from(waConversations)
          .innerJoin(affiliates, eq(affiliates.id, waConversations.affiliateId))
          .leftJoin(affiliateUsers, eq(affiliateUsers.id, waConversations.assigneeId))
          .where(eq(waConversations.id, conv.id));
        const vars = { name: contact.name, profileName: contact.profileName, waId: contact.waId, email: contact.email, custom: contact.custom, agencyName: extra?.agency ?? "", agentName: extra?.agent ?? "" };
        const r =
          step.type === "SEND_TEXT"
            ? await sendMessage({ conversationId: conv.id, content: { type: "text", body: renderVars(step.text, vars) }, source: "AUTOMATION", actor: RUN_ACTOR, automationRunId: runId, keepClosed })
            : step.type === "SEND_TEMPLATE"
              ? await sendMessage({ conversationId: conv.id, content: { type: "template", templateId: step.templateId, params: step.params }, source: "AUTOMATION", actor: RUN_ACTOR, automationRunId: runId, keepClosed })
              : await sendMessage({ conversationId: conv.id, content: { type: step.mediaType, fileId: step.fileId, caption: step.caption ? renderVars(step.caption, vars) : null, filename: step.filename }, source: "AUTOMATION", actor: RUN_ACTOR, automationRunId: runId, keepClosed });
        if (!r.ok) {
          if (r.retryable && attempts < 5) {
            attempts++;
            status = "WAITING";
            nextRunAt = new Date(Date.now() + attempts * 60_000);
            push(`${label}: ${r.error}. Nova tentativa em ${attempts} min`, step.id, false);
            break;
          }
          push(`${label}: ${r.error}`, step.id, false);
        } else {
          attempts = 0;
          push(label, step.id);
        }
      } catch (e) {
        // fora da janela, descadastrado ou parâmetro: registra e segue para a próxima etapa
        push(`${label}: ${e instanceof Error ? e.message : String(e)}`, step.id, false);
      }
      idx++;
      continue;
    }

    try {
      switch (step.type) {
        case "WAIT": {
          const ms = step.amount * (step.unit === "minutes" ? 60_000 : step.unit === "hours" ? 3600_000 : 86400_000);
          idx++;
          status = "WAITING";
          nextRunAt = new Date(Date.now() + Math.max(ms, 0));
          push(`${label} (até ${fmt(nextRunAt, account.timezone)})`, step.id);
          break;
        }
        case "WAIT_HOURS": {
          idx++;
          if (isWithinHours(account.businessHours, account.timezone)) {
            push("Dentro do horário de atendimento", step.id);
            continue;
          }
          status = "WAITING";
          nextRunAt = nextOpening(account.businessHours, account.timezone) ?? new Date(Date.now() + 3600_000);
          push(`${label} (${fmt(nextRunAt, account.timezone)})`, step.id);
          break;
        }
        case "CONDITION": {
          const tags = (await db.select({ id: waContactTags.tagId }).from(waContactTags).where(eq(waContactTags.contactId, contact.id))).map((t) => t.id);
          const replied = await db.execute<{ n: number }>(sql`select count(*)::int as n from wa_messages where contact_id = ${contact.id} and direction = 'IN' and created_at > ${run.startedAt}`);
          const [fresh] = await db.select().from(waConversations).where(eq(waConversations.id, conv.id));
          const ctx = {
            tagIds: tags,
            stageId: contact.stageId,
            repliedSinceStart: Number(replied.rows[0]?.n ?? 0) > 0,
            windowOpen: windowOpen(fresh.lastInboundAt),
            withinHours: isWithinHours(account.businessHours, account.timezone),
            assigned: !!fresh.assigneeId,
            custom: contact.custom,
          };
          const ok = (step.all ?? []).every((c) => evalCondition(c, ctx));
          const target = ok ? step.then : step.else;
          push(`Condição ${ok ? "verdadeira" : "falsa"}`, step.id);
          if (target === "stop") {
            status = "DONE";
            push("Encerrada pela condição");
            idx = steps.length;
          } else if (target === "next" || !target) idx++;
          else {
            const j = steps.findIndex((s) => s.id === target);
            idx = j >= 0 ? j : idx + 1;
          }
          if (status === "DONE") break;
          continue;
        }
        case "ADD_TAG":
          await addTag(run.affiliateId, contact.id, step.tagId, RUN_ACTOR, opts.depth ?? 0);
          break;
        case "REMOVE_TAG":
          await removeTag(run.affiliateId, contact.id, step.tagId, RUN_ACTOR);
          break;
        case "SET_STAGE":
          await setStage(run.affiliateId, contact.id, step.stageId, RUN_ACTOR, opts.depth ?? 0);
          break;
        case "SET_FIELD":
          await setField(run.affiliateId, contact.id, step.key, renderVars(step.value, { name: contact.name, profileName: contact.profileName, waId: contact.waId, email: contact.email, custom: contact.custom }), RUN_ACTOR);
          break;
        case "ASSIGN": {
          const user = step.mode === "user" ? (step.userId ?? null) : step.mode === "unassign" ? null : await pickAgent(run.affiliateId, step.mode === "least_open" ? "LEAST_OPEN" : "ROUND_ROBIN", step.teamId ?? null);
          if (step.mode !== "unassign" && !user) push("Ninguém disponível para receber a conversa", step.id, false);
          else await assign(conv.id, user, RUN_ACTOR);
          break;
        }
        case "ADD_NOTE":
          await addNote(conv.id, renderVars(step.text, { name: contact.name, profileName: contact.profileName, waId: contact.waId, email: contact.email, custom: contact.custom }), [], RUN_ACTOR);
          break;
        case "CLOSE":
          await closeConversation(conv.id, RUN_ACTOR, { note: step.note ?? null });
          break;
        case "STOP":
          status = "DONE";
          idx = steps.length;
          push("Encerrada");
          break;
      }
    } catch (e) {
      push(`${label}: ${e instanceof Error ? e.message : String(e)}`, step.id, false);
    }
    if (status !== "RUNNING") break;
    if (step.type !== "WAIT" && step.type !== "WAIT_HOURS") {
      push(label, step.id);
      idx++;
    }
  }
  if (status === "RUNNING") {
    // passou do limite de etapas numa rodada (provável laço): continua daqui a pouco
    status = "WAITING";
    nextRunAt = new Date(Date.now() + 60_000);
  }
  return finish();
}

function fmt(d: Date, tz: string) {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: tz, dateStyle: "short", timeStyle: "short" }).format(d);
}

/** "hoje às 14:00", "amanhã às 09:00", "segunda-feira às 09:00" ou "02/01 às 09:00": como uma pessoa escreveria. */
export function opensLabel(d: Date, tz: string, now = new Date()): string {
  const day = (x: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(x);
  const hour = new Intl.DateTimeFormat("pt-BR", { timeZone: tz, hour: "2-digit", minute: "2-digit" }).format(d);
  const diff = Math.round((Date.parse(day(d)) - Date.parse(day(now))) / 86_400_000);
  if (diff <= 0) return `hoje às ${hour}`;
  if (diff === 1) return `amanhã às ${hour}`;
  if (diff < 7) return `${new Intl.DateTimeFormat("pt-BR", { timeZone: tz, weekday: "long" }).format(d)} às ${hour}`;
  return `${new Intl.DateTimeFormat("pt-BR", { timeZone: tz, day: "2-digit", month: "2-digit" }).format(d)} às ${hour}`;
}

/** Processa as execuções vencidas (chamado pelo agendador). */
/**
 * Anda com as execuções vencidas em lotes, várias ao mesmo tempo, até acabar o tempo: com volume (centenas de
 * leads na mesma hora) ninguém fica esperando na fila. Cada execução é travada antes (processRun), então
 * rodar em paralelo, ou em dois agendadores ao mesmo tempo, não repete passo.
 */
export async function processDueRuns(limit = 40, deadline = Date.now() + 20_000, parallel = 8): Promise<number> {
  let n = 0;
  while (Date.now() < deadline) {
    const due = await db.execute<{ id: string }>(sql`
      select id from wa_automation_runs
      where status in ('RUNNING','WAITING') and next_run_at <= now() and (locked_until is null or locked_until < now())
      order by next_run_at limit ${limit}`);
    if (!due.rows.length) break;
    const queue = due.rows.map((r) => r.id);
    let done = 0;
    await Promise.all(
      Array.from({ length: Math.min(parallel, queue.length) }, async () => {
        for (let id = queue.shift(); id; id = queue.shift()) {
          if (Date.now() > deadline) return;
          if (await processRun(id)) done++;
        }
      }),
    );
    n += done;
    if (!done || due.rows.length < limit) break;
  }
  return n;
}

export async function stopRuns(automationId: string, reason = "Parada manualmente"): Promise<number> {
  const r = await db
    .update(waAutomationRuns)
    .set({ status: "STOPPED", finishedAt: new Date(), lastError: reason, lockedUntil: null })
    .where(and(eq(waAutomationRuns.automationId, automationId), inArray(waAutomationRuns.status, ["RUNNING", "WAITING"])))
    .returning({ id: waAutomationRuns.id });
  return r.length;
}

// ───────────── Distribuição automática ─────────────

/** Atendente online com a vez (rodízio) ou com menos conversas abertas. */
export async function pickAgent(affiliateId: string, mode: "ROUND_ROBIN" | "LEAST_OPEN", teamId: string | null): Promise<string | null> {
  // uma escolha por vez na agência: com vários leads chegando juntos, cada um pega o próximo da fila
  // (sem isso, escolhas simultâneas viam a mesma "vez" e caíam todas no mesmo atendente)
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"wa-rr:" + affiliateId}))`);
    const r = await tx.execute<{ id: string }>(sql`
    select u.id
    from affiliate_users u
    join wa_user_state s on s.user_id = u.id
    ${teamId ? sql`join wa_team_members tm on tm.user_id = u.id and tm.team_id = ${teamId}` : sql``}
    where u.affiliate_id = ${affiliateId} and u.active and not s.away and s.last_seen_at > now() - interval '10 minutes'
    order by ${
      mode === "LEAST_OPEN"
        ? sql`(select count(*) from wa_conversations c where c.assignee_id = u.id and c.status <> 'CLOSED'), s.last_assigned_at nulls first`
        : sql`s.last_assigned_at nulls first`
    }
    limit 1`);
    const id = r.rows[0]?.id ?? null;
    if (id) await tx.execute(sql`update wa_user_state set last_assigned_at = now() where user_id = ${id}`);
    return id;
  });
}

// ───────────── Depois de cada mensagem recebida ─────────────

export async function afterInbound(r: InboundResult): Promise<void> {
  if (r.skipped || !r.account || !r.contact || !r.conversation) return;
  const { account, contact, conversation, message } = r;

  if (message?.media?.state === "PENDING") await storeInboundMedia(message.id).catch(() => null);
  if (!message) return; // reação: nada além do selo
  // eco do app do celular (coexistência): é a equipe falando, não o cliente
  if (message.direction !== "IN") return;
  if (r.csat) {
    await csatFollowUp(conversation.id, r.csat);
    return;
  }

  const text = ["text", "button", "interactive"].includes(message.type) ? (message.body ?? "") : "";

  // descadastro / volta
  if (text && matchesKeyword(text, account.optOutKeywords)) {
    if (await setOptOut(account.affiliateId, contact.id, true, SYSTEM, `respondeu "${text.trim().slice(0, 30)}"`)) {
      if (account.optOutReply) await sendMessage({ conversationId: conversation.id, content: { type: "text", body: account.optOutReply }, source: "SYSTEM", actor: { id: null, name: "Descadastro" } }).catch(() => null);
    }
    return;
  }
  if (text && contact.optedOut && matchesKeyword(text, account.optInKeywords)) {
    if (await setOptOut(account.affiliateId, contact.id, false, SYSTEM, `respondeu "${text.trim().slice(0, 30)}"`)) {
      if (account.optInReply) await sendMessage({ conversationId: conversation.id, content: { type: "text", body: account.optInReply }, source: "SYSTEM", actor: { id: null, name: "Descadastro" } }).catch(() => null);
    }
    return;
  }

  // link de captação: etiqueta e etapa antes das boas-vindas (automações por etiqueta já valem)
  if (r.entry?.tagId) await addTag(account.affiliateId, contact.id, r.entry.tagId, { id: null, name: "Link de captação" }).catch(() => null);
  if (r.entry?.stageId) await setStage(account.affiliateId, contact.id, r.entry.stageId, { id: null, name: "Link de captação" }).catch(() => null);

  // sequências que param quando o contato responde
  await db.execute(sql`
    update wa_automation_runs r set status = 'STOPPED', finished_at = now(), last_error = 'O contato respondeu', locked_until = null
    from wa_automations a
    where a.id = r.automation_id and a.stop_on_reply and r.contact_id = ${contact.id} and r.status in ('RUNNING','WAITING') and r.started_at < ${message.createdAt}`);

  // agente de IA: liga ao abrir a conversa; enquanto atende, boas-vindas, ausência e distribuição esperam a passagem
  const aiWill = r.conversationOpened ? await aiOnOpen(account, conversation.id) : aiShouldHandle(account, conversation);

  const within = isWithinHours(account.businessHours, account.timezone);
  const needsVars = (r.conversationOpened && account.welcomeEnabled) || (account.awayEnabled && !within);
  const [agency] = needsVars ? await db.select({ name: affiliates.name }).from(affiliates).where(eq(affiliates.id, account.affiliateId)) : [];
  const vars = { name: contact.name, profileName: contact.profileName, waId: contact.waId, email: contact.email, custom: contact.custom as Record<string, string>, agencyName: agency?.name ?? "" };

  if (r.conversationOpened) {
    // distribuição automática
    if (!aiWill && !conversation.assigneeId && account.autoAssign !== "NONE") {
      const user = await pickAgent(account.affiliateId, account.autoAssign === "LEAST_OPEN" ? "LEAST_OPEN" : "ROUND_ROBIN", account.autoAssignTeamId);
      if (user) await assign(conversation.id, user, { id: null, name: "Distribuição automática" }).catch(() => null);
    }
    if (!aiWill && account.welcomeEnabled && account.welcomeText && within) {
      await sendMessage({ conversationId: conversation.id, content: { type: "text", body: renderVars(account.welcomeText, vars) }, source: "SYSTEM", actor: { id: null, name: "Boas-vindas" } }).catch(() => null);
    }
  }

  if (!aiWill && account.awayEnabled && account.awayText && !within) {
    const [fresh] = await db.select({ awaySentAt: waConversations.awaySentAt }).from(waConversations).where(eq(waConversations.id, conversation.id));
    const last = fresh?.awaySentAt?.getTime() ?? 0;
    if (Date.now() - last > account.awayCooldownMinutes * 60_000) {
      await db.update(waConversations).set({ awaySentAt: new Date() }).where(eq(waConversations.id, conversation.id));
      const opens = nextOpening(account.businessHours, account.timezone);
      // {{abre}} primeiro: renderVars apaga variáveis que não conhece
      const body = renderVars(account.awayText.replace(/\{\{\s*abre\s*\}\}/gi, opens ? opensLabel(opens, account.timezone) : "em breve"), vars);
      await sendMessage({ conversationId: conversation.id, content: { type: "text", body }, source: "SYSTEM", actor: { id: null, name: "Ausência" } }).catch(() => null);
    }
  }

  const ctx = { affiliateId: account.affiliateId, accountId: account.id, contactId: contact.id, conversationId: conversation.id };
  if (r.contactCreated) await fireTrigger(ctx, { type: "CONTACT_CREATED" });
  if (r.conversationOpened) await fireTrigger(ctx, { type: "CONVERSATION_OPENED", isNewContact: !!r.firstConversation });
  if (text) await fireTrigger(ctx, { type: "KEYWORD", text });
  if (aiWill) await scheduleAi(conversation.id);
  else await pushInbound(conversation.id, message.type, isAlbumMarker(message.type, message.payload) ? ALBUM_PREVIEW : message.body).catch(() => null);
}

/** Avisa as automações de "conversa fechada". */
export async function afterClose(conversationId: string): Promise<void> {
  const [c] = await db.select().from(waConversations).where(eq(waConversations.id, conversationId));
  if (!c) return;
  await sendCsat(c.id).catch((e) => console.error("[whatsapp] pesquisa de satisfação:", e instanceof Error ? e.message : e));
  await fireTrigger({ affiliateId: c.affiliateId, accountId: c.accountId, contactId: c.contactId, conversationId: c.id }, { type: "CONVERSATION_CLOSED" });
}

/** Membros (ids) de uma equipe. */
export async function teamMemberIds(teamId: string): Promise<string[]> {
  return (await db.select({ id: waTeamMembers.userId }).from(waTeamMembers).where(eq(waTeamMembers.teamId, teamId))).map((r) => r.id);
}

export async function activeUsers(affiliateId: string) {
  return db.select({ id: affiliateUsers.id, name: affiliateUsers.name }).from(affiliateUsers).where(and(eq(affiliateUsers.affiliateId, affiliateId), eq(affiliateUsers.active, true)));
}

export function assertSteps(steps: WaStep[]): void {
  if (!Array.isArray(steps)) throw new WaError("Etapas inválidas");
  if (steps.length > 100) throw new WaError("Máximo de 100 etapas por automação");
  const ids = new Set<string>();
  for (const s of steps) {
    if (!s.id || ids.has(s.id)) throw new WaError("Etapa com identificador repetido");
    ids.add(s.id);
    if (s.type === "SEND_TEXT" && !s.text?.trim()) throw new WaError("Escreva o texto da etapa Enviar mensagem");
    if (s.type === "SEND_TEMPLATE" && !s.templateId) throw new WaError("Escolha o modelo da etapa Enviar modelo");
    if (s.type === "SEND_MEDIA" && !s.fileId) throw new WaError("Escolha o arquivo da etapa Enviar arquivo");
    if (s.type === "WAIT" && !(s.amount > 0 && s.amount <= 365)) throw new WaError("Tempo de espera inválido");
    if ((s.type === "ADD_TAG" || s.type === "REMOVE_TAG") && !s.tagId) throw new WaError("Escolha a etiqueta");
    if (s.type === "SET_STAGE" && !s.stageId) throw new WaError("Escolha a etapa do funil");
    if (s.type === "SET_FIELD" && !s.key) throw new WaError("Escolha o campo");
    if (s.type === "ASSIGN" && s.mode === "user" && !s.userId) throw new WaError("Escolha o atendente");
    if (s.type === "ADD_NOTE" && !s.text?.trim()) throw new WaError("Escreva a nota");
  }
  for (const s of steps)
    if (s.type === "CONDITION") {
      if (!s.all?.length) throw new WaError("A condição precisa de pelo menos uma regra");
      for (const t of [s.then, s.else]) if (t && t !== "next" && t !== "stop" && !ids.has(t)) throw new WaError("Condição aponta para uma etapa que não existe");
    }
}

export type { WaAccount };
