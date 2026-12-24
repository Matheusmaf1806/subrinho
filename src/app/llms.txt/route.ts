/** llms.txt por endereço: no domínio da loja, o dela; na plataforma, a lista das lojas. */
import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { classifyHost, domainConfig, normalizeHost } from "@/lib/store-domains";
import { db } from "@/server/db";
import { affiliates } from "@/server/db/schema";
import { storePublicUrl } from "@/server/store-links";
import { GET as storeText } from "../loja/[slug]/llms.txt/route";

export async function GET(req: Request) {
  const host = normalizeHost((await headers()).get("host") ?? "");
  const cfg = domainConfig();
  const kind = classifyHost(host, cfg);
  if (kind.kind !== "platform") return storeText(req, { params: Promise.resolve({ slug: kind.kind === "subdomain" ? `${kind.subdomain}.${cfg.root}` : kind.host }) });
  const stores = await db.select().from(affiliates).where(eq(affiliates.active, true));
  const text = `# Subrinho\n\n> Plataforma de lojas on-line para agências de viagem no Brasil: ingressos, hospedagem, casas de temporada e chip internacional, com preços em reais.\n\n## Lojas\n${stores.map((s) => `- [${s.name}](${storePublicUrl(s)}): resumo em ${storePublicUrl(s, "/llms.txt")}`).join("\n")}\n`;
  return new Response(text, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
}
