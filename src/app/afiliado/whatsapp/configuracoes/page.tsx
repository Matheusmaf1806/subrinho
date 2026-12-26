import { aiModel, aiProvider } from "@/server/whatsapp/ai";
import type { Metadata } from "next";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/server/db";
import { affiliateUsers } from "@/server/db/schema";
import { waFields, waSnippets, waStages, waTags, waTeamMembers, waTeams } from "@/server/db/whatsapp-schema";
import { pageContext } from "../_lib/context";
import { listAccounts } from "@/server/whatsapp/admin";
import { appUrl } from "@/server/store-links";
import { Settings, type SettingsData } from "./settings";

export const metadata: Metadata = { title: "Configurações" };

export default async function WhatsappSettingsPage() {
  const ctx = await pageContext();
  const a = ctx.affiliateId;
  const [accounts, tags, stages, fields, snippets, teams, members, users] = await Promise.all([
    ctx.isAdmin ? listAccounts(a) : Promise.resolve([]),
    db.select().from(waTags).where(eq(waTags.affiliateId, a)).orderBy(asc(waTags.name)),
    db.select().from(waStages).where(eq(waStages.affiliateId, a)).orderBy(asc(waStages.position)),
    db.select().from(waFields).where(eq(waFields.affiliateId, a)).orderBy(asc(waFields.position)),
    db.select().from(waSnippets).where(eq(waSnippets.affiliateId, a)).orderBy(asc(waSnippets.shortcut)),
    db.select().from(waTeams).where(eq(waTeams.affiliateId, a)).orderBy(asc(waTeams.name)),
    db.select({ teamId: waTeamMembers.teamId, userId: waTeamMembers.userId }).from(waTeamMembers).innerJoin(waTeams, eq(waTeams.id, waTeamMembers.teamId)).where(eq(waTeams.affiliateId, a)),
    db.select({ id: affiliateUsers.id, name: affiliateUsers.name, role: affiliateUsers.role }).from(affiliateUsers).where(and(eq(affiliateUsers.affiliateId, a), eq(affiliateUsers.active, true))).orderBy(asc(affiliateUsers.name)),
  ]);
  const base = appUrl();
  const data: SettingsData = {
    isAdmin: ctx.isAdmin,
    // nunca mandar o token nem o segredo do app para o navegador
    accounts: accounts.map((x) => ({
      id: x.id,
      label: x.label,
      channel: x.channel === "INSTAGRAM" ? ("INSTAGRAM" as const) : ("WHATSAPP" as const),
      phoneNumberId: x.phoneNumberId,
      wabaId: x.wabaId,
      displayPhone: x.displayPhone,
      verifiedName: x.verifiedName,
      status: x.status,
      statusDetail: x.statusDetail,
      qualityRating: x.qualityRating,
      messagingLimit: x.messagingLimit,
      nameStatus: x.nameStatus,
      graphVersion: x.graphVersion,
      webhookUrl: `${base}/api/whatsapp/webhook/${x.webhookKey}`,
      verifyToken: x.verifyToken,
      webhookVerifiedAt: x.webhookVerifiedAt?.toISOString() ?? null,
      lastWebhookAt: x.lastWebhookAt?.toISOString() ?? null,
      lastCheckedAt: x.lastCheckedAt?.toISOString() ?? null,
      settings: {
        label: x.label,
        timezone: x.timezone,
        businessHours: x.businessHours,
        welcomeEnabled: x.welcomeEnabled,
        welcomeText: x.welcomeText,
        awayEnabled: x.awayEnabled,
        awayText: x.awayText,
        awayCooldownMinutes: x.awayCooldownMinutes,
        autoCloseHours: x.autoCloseHours,
        autoAssign: x.autoAssign as "NONE" | "ROUND_ROBIN" | "LEAST_OPEN",
        autoAssignTeamId: x.autoAssignTeamId,
        agentVisibility: x.agentVisibility as "ALL" | "MINE",
        optOutKeywords: x.optOutKeywords,
        optOutReply: x.optOutReply,
        optInKeywords: x.optInKeywords,
        optInReply: x.optInReply,
        sendRatePerMinute: x.sendRatePerMinute,
        csatEnabled: x.csatEnabled,
        csatQuestion: x.csatQuestion,
        csatAskComment: x.csatAskComment,
        csatThanks: x.csatThanks,
        aiEnabled: x.aiEnabled,
        aiName: x.aiName,
        aiInstructions: x.aiInstructions,
        aiKnowledge: x.aiKnowledge,
        aiMode: x.aiMode as "ALWAYS" | "OUT_OF_HOURS" | "UNASSIGNED",
        aiHandoffKeywords: x.aiHandoffKeywords,
        aiMaxReplies: x.aiMaxReplies,
        aiHandoffTeamId: x.aiHandoffTeamId,
        callIconVisible: x.callIconVisible,
        coexistence: x.coexistence,
      },
      calling: { enabled: x.callingEnabled, syncedAt: x.callingSyncedAt?.toISOString() ?? null },
      historyRequestedAt: x.historyRequestedAt?.toISOString() ?? null,
      historyProgress: x.historyProgress,
    })),
    tags: tags.map((t) => ({ id: t.id, name: t.name, color: t.color })),
    stages: stages.map((s) => ({ id: s.id, name: s.name, color: s.color, isDefault: s.isDefault, isLost: s.isLost })),
    fields: fields.map((f) => ({ id: f.id, key: f.key, label: f.label, type: f.type, options: (f.options as string[] | null) ?? [] })),
    snippets: snippets.map((s) => ({ id: s.id, shortcut: s.shortcut, title: s.title, body: s.body, fileId: s.fileId })),
    teams: teams.map((t) => ({ id: t.id, name: t.name, memberIds: members.filter((m) => m.teamId === t.id).map((m) => m.userId) })),
    users,
    ai: { provider: aiProvider(), model: aiModel() },
  };
  return <Settings data={data} />;
}
