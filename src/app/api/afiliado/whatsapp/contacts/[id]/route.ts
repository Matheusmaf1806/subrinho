import { and, eq } from "drizzle-orm";
import { db } from "@/server/db";
import { waContacts } from "@/server/db/whatsapp-schema";
import { jsonError, waContext } from "@/server/whatsapp/access";
import { fireTrigger } from "@/server/whatsapp/automations";
import { addTag, deleteContact, removeTag, setBlocked, setField, setOptOut, setStage, updateContact } from "@/server/whatsapp/crm";
import { senderName } from "@/server/whatsapp/inbox";
import { saveTag } from "@/server/whatsapp/admin";
import { WaError } from "@/server/whatsapp/store";

type Body =
  | { action: "tag_add" | "tag_remove"; tagId: string }
  | { action: "tag_new"; name: string }
  | { action: "stage"; stageId: string | null }
  | { action: "field"; key: string; value: string }
  | { action: "update"; name?: string | null; email?: string | null }
  | { action: "optout"; value: boolean }
  | { action: "block"; value: boolean }
  | { action: "delete" }
  | { action: "run"; automationId: string; conversationId?: string | null };

/** Ações de CRM no contato. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const ctx = await waContext();
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new WaError("Contato não encontrado", "NOT_FOUND");
    const [c] = await db.select({ id: waContacts.id }).from(waContacts).where(and(eq(waContacts.id, id), eq(waContacts.affiliateId, ctx.affiliateId)));
    if (!c) throw new WaError("Contato não encontrado", "NOT_FOUND");
    const b = (await req.json()) as Body;
    const actor = await senderName(ctx.userId);
    switch (b.action) {
      case "tag_add":
        await addTag(ctx.affiliateId, id, b.tagId, actor);
        break;
      case "tag_new": {
        // cria a etiqueta ali mesmo (só administradores, como em Configurações) e já põe no contato
        if (!ctx.isAdmin) throw new WaError("Apenas administradores podem criar etiquetas", "FORBIDDEN");
        const palette = ["#0EA5E9", "#22C55E", "#F59E0B", "#EF4444", "#8B5CF6", "#EC4899", "#14B8A6", "#64748B"];
        const name = String(b.name ?? "").trim();
        const tagId = await saveTag(ctx.affiliateId, { name, color: palette[[...name].reduce((h, ch) => h + ch.charCodeAt(0), 0) % palette.length] });
        await addTag(ctx.affiliateId, id, tagId, actor);
        break;
      }
      case "tag_remove":
        await removeTag(ctx.affiliateId, id, b.tagId, actor);
        break;
      case "stage":
        await setStage(ctx.affiliateId, id, b.stageId ?? null, actor);
        break;
      case "field":
        await setField(ctx.affiliateId, id, String(b.key), String(b.value ?? ""), actor);
        break;
      case "update":
        await updateContact(ctx.affiliateId, id, { name: b.name, email: b.email }, actor);
        break;
      case "optout":
        await setOptOut(ctx.affiliateId, id, !!b.value, actor, `por ${actor.name}`);
        break;
      case "block":
        await setBlocked(ctx.affiliateId, id, !!b.value, actor);
        break;
      case "delete":
        if (!ctx.isAdmin) throw new WaError("Apenas administradores podem excluir contatos", "FORBIDDEN");
        await deleteContact(ctx.affiliateId, id);
        break;
      case "run": {
        const runs = await fireTrigger({ affiliateId: ctx.affiliateId, accountId: null, contactId: id, conversationId: typeof b.conversationId === "string" ? b.conversationId : null }, { type: "MANUAL", automationId: b.automationId });
        if (!runs.length) throw new WaError("A automação já está rodando para este contato");
        break;
      }
      default:
        throw new WaError("Ação desconhecida");
    }
    return Response.json({ ok: true });
  } catch (e) {
    return jsonError(e);
  }
}
