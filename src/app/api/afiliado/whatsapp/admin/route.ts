import { and, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { after } from "next/server";
import { db } from "@/server/db";
import { waAccounts, waTemplates, type WaAudience } from "@/server/db/whatsapp-schema";
import { jsonError, waContext, type WaCtx } from "@/server/whatsapp/access";
import { checkAccount, createTemplate, deleteTemplate, saveAccount, syncTemplates, type AccountInput, type TemplateDraft } from "@/server/whatsapp/accounts";
import * as admin from "@/server/whatsapp/admin";
import { previewAi } from "@/server/whatsapp/ai";
import { setCalling } from "@/server/whatsapp/calls";
import { requestAppSync } from "@/server/whatsapp/coexistence";
import { findDuplicates, importContacts, mergeContacts, type ImportInput, type MergeInput } from "@/server/whatsapp/contact-tools";
import { deleteLink, saveLink } from "@/server/whatsapp/entry-links";
import { FB_COOKIE_PATH, FB_LOGIN_COOKIE, facebookLoginConfig, openLogin } from "@/server/whatsapp/facebook-login";
import { checkLeadPage, connectLeadPage, disconnectLeadPage, findLeadPages, instagramCommentsSetup, leadPageOf, retryLead, saveLeadSettings, sendTestLead, setInstagramDirect, syncLeadPage, tickLeads } from "@/server/whatsapp/leads";
import { instagramPosts, recentComments } from "@/server/whatsapp/instagram-comments";
import { GraphError } from "@/server/whatsapp/graph";
import { cancelBroadcast, countAudience, pauseBroadcast } from "@/server/whatsapp/broadcasts";
import { runTick } from "@/server/whatsapp/scheduler";
import { WaError } from "@/server/whatsapp/store";

export const maxDuration = 60;

type Body = { op: string } & Record<string, unknown>;

const s = (v: unknown) => (typeof v === "string" ? v : "");
const id = (v: unknown) => {
  const x = s(v);
  if (!/^[0-9a-f-]{36}$/i.test(x)) throw new WaError("Item não encontrado", "NOT_FOUND");
  return x;
};

async function accountOf(ctx: WaCtx, accountId: unknown) {
  const [a] = await db.select().from(waAccounts).where(and(eq(waAccounts.id, id(accountId)), eq(waAccounts.affiliateId, ctx.affiliateId)));
  if (!a) throw new WaError("Número não encontrado", "NOT_FOUND");
  return a;
}

/** Endereço público da plataforma: é para onde a Meta manda o aviso de lead. */
const baseUrl = (req: Request) => (process.env.APP_URL || `${req.headers.get("x-forwarded-proto") ?? "http"}://${req.headers.get("host")}`).replace(/\/+$/, "");

/** O que o atendente (não administrador) pode fazer aqui: só consultar. */
const AGENT_OPS = new Set(["audience.count", "automation.runs", "broadcast.failures"]);

/**
 * Gestão do WhatsApp da agência (conexão, CRM, automações, disparos, modelos).
 * Tudo filtrado pela agência de quem está logado; escrever exige administrador da agência.
 */
export async function POST(req: Request) {
  try {
    const b = (await req.json().catch(() => ({}))) as Body;
    const op = s(b.op);
    const ctx = await waContext({ admin: !AGENT_OPS.has(op) });
    const a = ctx.affiliateId;
    let out: unknown = { ok: true };
    switch (op) {
      // ───── conexão ─────
      case "account.save": {
        const input: AccountInput = { label: s(b.label) || null, phoneNumberId: s(b.phoneNumberId), wabaId: s(b.wabaId), accessToken: s(b.accessToken) || null, appSecret: s(b.appSecret) || null, graphVersion: s(b.graphVersion) || null };
        let acc = await saveAccount(a, input, b.id ? id(b.id) : null);
        acc = await checkAccount(acc);
        // número novo só fica guardado se a Meta aceitar o token: ninguém "segura" o número de outra agência
        if (!b.id && acc.status !== "CONNECTED") {
          await db.delete(waAccounts).where(and(eq(waAccounts.id, acc.id), eq(waAccounts.affiliateId, a)));
          throw new WaError(acc.statusDetail || "A Meta não aceitou essas credenciais. Confira o token e o ID do número.");
        }
        let templates: number | null = null;
        if (acc.status === "CONNECTED") templates = await syncTemplates(acc).then((r) => r.total).catch(() => null);
        out = { id: acc.id, status: acc.status, error: acc.statusDetail, templates };
        break;
      }
      case "account.check": {
        const acc = await checkAccount(await accountOf(ctx, b.id), baseUrl(req));
        out = { status: acc.status, error: acc.statusDetail };
        break;
      }
      case "ai.preview":
        out = { decision: await previewAi(a, (b.settings ?? {}) as { aiName?: string; aiInstructions?: string; aiKnowledge?: string }, Array.isArray(b.turns) ? (b.turns as { role: string; content: string }[]) : []) };
        break;
      case "calling.set":
        await setCalling(a, id(b.id), !!b.enabled, b.iconVisible !== false);
        break;
      case "coexistence.sync":
        await requestAppSync(a, id(b.id));
        break;
      case "account.settings":
        await admin.updateAccountSettings(a, id(b.id), (b.settings ?? {}) as admin.AccountSettings);
        break;
      case "account.enable":
        await admin.setAccountEnabled(a, id(b.id), !!b.enabled);
        break;
      case "account.delete":
        await admin.deleteAccount(a, id(b.id));
        break;

      // ───── modelos ─────
      case "templates.sync": {
        const acc = await accountOf(ctx, b.accountId);
        out = await syncTemplates(acc);
        break;
      }
      case "template.create": {
        const acc = await accountOf(ctx, b.accountId);
        out = await createTemplate(acc, b.draft as TemplateDraft);
        break;
      }
      case "template.delete": {
        const [t] = await db.select({ accountId: waTemplates.accountId }).from(waTemplates).where(and(eq(waTemplates.id, id(b.id)), eq(waTemplates.affiliateId, a)));
        if (!t) throw new WaError("Modelo não encontrado", "NOT_FOUND");
        await deleteTemplate(await accountOf(ctx, t.accountId), id(b.id));
        break;
      }

      // ───── CRM ─────
      case "tag.save":
        out = { id: await admin.saveTag(a, { id: b.id ? id(b.id) : null, name: s(b.name), color: s(b.color) || null }) };
        break;
      case "tag.delete":
        await admin.deleteTag(a, id(b.id));
        break;
      // ───── captação ─────
      case "link.save":
        out = await saveLink(a, {
          id: b.id ? id(b.id) : null,
          name: s(b.name),
          message: s(b.message),
          accountId: b.accountId ? id(b.accountId) : null,
          tagId: b.tagId ? id(b.tagId) : null,
          stageId: b.stageId ? id(b.stageId) : null,
          active: b.active !== false,
        });
        break;
      case "link.delete":
        await deleteLink(a, id(b.id));
        break;
      // ───── formulários da Meta ─────
      case "leads.pages":
        out = await findLeadPages(a, s(b.token), s(b.secret));
        break;
      case "leads.fbPages":
      case "leads.fbConnect": {
        // token do "Entrar com o Facebook": vem do cookie cifrado, a chave secreta vem do servidor
        const cfg = facebookLoginConfig();
        if (!cfg) throw new WaError("O login com o Facebook não está configurado no servidor");
        const jar = await cookies();
        const token = openLogin(jar.get(FB_LOGIN_COOKIE)?.value, { affiliateId: a, userId: ctx.userId });
        if (op === "leads.fbPages") {
          out = await findLeadPages(a, token, cfg.secret);
          break;
        }
        const p = await connectLeadPage(a, { token, secret: cfg.secret, pageId: s(b.pageId), includePast: !!b.includePast, accountId: b.accountId ? id(b.accountId) : null, tagId: b.tagId ? id(b.tagId) : null, stageId: b.stageId ? id(b.stageId) : null }, baseUrl(req));
        jar.set(FB_LOGIN_COOKIE, "", { httpOnly: true, sameSite: "lax", path: FB_COOKIE_PATH, maxAge: 0 });
        after(() => tickLeads(Date.now() + 45_000, a).catch(() => null));
        out = { id: p.id, status: p.status, error: p.statusDetail, checks: p.checks };
        break;
      }
      case "leads.connect": {
        const p = await connectLeadPage(a, { token: s(b.token), secret: s(b.secret), pageId: s(b.pageId), includePast: !!b.includePast, accountId: b.accountId ? id(b.accountId) : null, tagId: b.tagId ? id(b.tagId) : null, stageId: b.stageId ? id(b.stageId) : null }, baseUrl(req));
        after(() => tickLeads(Date.now() + 45_000, a).catch(() => null));
        out = { id: p.id, status: p.status, error: p.statusDetail, checks: p.checks };
        break;
      }
      case "leads.settings":
        await saveLeadSettings(a, id(b.id), { accountId: b.accountId ? id(b.accountId) : null, tagId: b.tagId ? id(b.tagId) : null, stageId: b.stageId ? id(b.stageId) : null });
        break;
      case "leads.check": {
        const p = await checkLeadPage(await leadPageOf(a, id(b.id)), baseUrl(req), !!b.force);
        out = { status: p.status, error: p.statusDetail, checks: p.checks };
        break;
      }
      case "leads.sync": {
        try {
          out = await syncLeadPage(await leadPageOf(a, id(b.id)));
        } catch (e) {
          if (e instanceof GraphError) throw new WaError(e.message);
          throw e;
        }
        after(() => tickLeads(Date.now() + 45_000, a).catch(() => null));
        break;
      }
      case "leads.test":
        await sendTestLead(a, id(b.id), s(b.formId), s(b.phone) || null);
        break;
      case "leads.retry":
        out = { status: await retryLead(a, id(b.id)) };
        break;
      case "leads.disconnect":
        await disconnectLeadPage(a, id(b.id), baseUrl(req));
        break;
      case "leads.instagram": {
        const p = await setInstagramDirect(a, id(b.id), !!b.on, baseUrl(req));
        out = { status: p.status, error: p.statusDetail, checks: p.checks };
        break;
      }
      case "stage.save":
        out = { id: await admin.saveStage(a, { id: b.id ? id(b.id) : null, name: s(b.name), color: s(b.color) || null, isLost: !!b.isLost }) };
        break;
      case "stage.move":
        await admin.moveStage(a, id(b.id), b.dir === -1 ? -1 : 1);
        break;
      case "stage.default":
        await admin.setDefaultStage(a, id(b.id));
        break;
      case "stage.delete":
        await admin.deleteStage(a, id(b.id), b.moveTo ? id(b.moveTo) : null);
        break;
      case "field.save":
        out = { id: await admin.saveField(a, { id: b.id ? id(b.id) : null, label: s(b.label), type: s(b.type), options: Array.isArray(b.options) ? b.options.map(String) : [] }) };
        break;
      case "field.delete":
        await admin.deleteField(a, id(b.id));
        break;
      case "snippet.save":
        out = { id: await admin.saveSnippet(a, { id: b.id ? id(b.id) : null, shortcut: s(b.shortcut), title: s(b.title), body: s(b.body), fileId: b.fileId ? id(b.fileId) : null }) };
        break;
      case "snippet.delete":
        await admin.deleteSnippet(a, id(b.id));
        break;
      case "team.save":
        out = { id: await admin.saveTeam(a, { id: b.id ? id(b.id) : null, name: s(b.name), memberIds: Array.isArray(b.memberIds) ? b.memberIds.map(id) : [] }) };
        break;
      case "team.delete":
        await admin.deleteTeam(a, id(b.id));
        break;

      // ───── automações ─────
      case "automation.save": {
        const input = b.automation as admin.AutomationInput;
        const saved = await admin.saveAutomation(a, ctx.userId, input);
        // comentário no Instagram: liga o aviso de comentários na página e diz o que ainda falta
        const ready = input.trigger?.type === "IG_COMMENT" && input.accountId ? await instagramCommentsSetup(a, id(input.accountId), baseUrl(req)).catch(() => null) : null;
        out = { id: saved, ready };
        break;
      }
      case "instagram.posts": {
        const accountId = id(b.accountId);
        const [ready, posts] = await Promise.all([instagramCommentsSetup(a, accountId, baseUrl(req)), instagramPosts(a, accountId)]);
        out = { ready, ...posts };
        break;
      }
      case "automation.active":
        await admin.setAutomationActive(a, id(b.id), !!b.active);
        break;
      case "automation.delete":
        await admin.deleteAutomation(a, id(b.id));
        break;
      case "automation.duplicate":
        out = { id: await admin.duplicateAutomation(a, ctx.userId, id(b.id)) };
        break;
      case "automation.runs":
        out = { runs: await admin.automationRuns(a, id(b.id)), comments: await recentComments(a, id(b.id)) };
        break;

      // ───── base de contatos ─────
      case "contacts.import":
        out = await importContacts(a, { id: ctx.userId, name: ctx.userName }, b.input as ImportInput);
        break;
      case "contacts.duplicates":
        out = { groups: await findDuplicates(a) };
        break;
      case "contacts.merge": {
        const m = b.input as MergeInput;
        out = await mergeContacts(a, { id: ctx.userId, name: ctx.userName }, { primaryId: id(m?.primaryId), otherIds: (Array.isArray(m?.otherIds) ? m.otherIds : []).map(id), pick: m?.pick });
        break;
      }

      // ───── disparos ─────
      case "audience.count":
        out = await countAudience(a, (b.audience ?? {}) as WaAudience, typeof b.accountId === "string" ? b.accountId : undefined);
        break;
      case "broadcast.create": {
        const r = await admin.createBroadcast(a, ctx.userId, b.broadcast as admin.BroadcastInput);
        // começa a enviar já, sem esperar o próximo ciclo do agendador
        if (!r.scheduled) after(() => runTick(25_000).catch(() => null));
        out = r;
        break;
      }
      case "broadcast.pause":
        await pauseBroadcast(a, id(b.id), !!b.pause);
        if (!b.pause) after(() => runTick(25_000).catch(() => null));
        break;
      case "broadcast.cancel":
        await cancelBroadcast(a, id(b.id));
        break;
      case "broadcast.delete":
        await admin.deleteBroadcast(a, id(b.id));
        break;
      case "broadcast.failures":
        out = { rows: await admin.broadcastFailures(a, id(b.id)) };
        break;
      default:
        throw new WaError("Ação desconhecida");
    }
    return Response.json(out ?? { ok: true });
  } catch (e) {
    return jsonError(e);
  }
}

