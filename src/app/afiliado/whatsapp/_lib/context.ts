import { redirect } from "next/navigation";
import { waContext, type WaCtx } from "@/server/whatsapp/access";

/**
 * Contexto das páginas do WhatsApp. Sem login vai para o login; tela só de gerente manda o
 * atendente de volta para a caixa de entrada (em vez de mostrar erro).
 */
export async function pageContext(opts: { admin?: boolean } = {}): Promise<WaCtx> {
  let ctx: WaCtx;
  try {
    ctx = await waContext();
  } catch {
    redirect("/afiliado/login");
  }
  if (opts.admin && !ctx.isAdmin) redirect("/afiliado/whatsapp");
  return ctx;
}
