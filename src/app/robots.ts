/**
 * robots.txt por endereço: cada loja (subdomínio ou domínio próprio) tem o seu, com o sitemap dela;
 * na plataforma, painéis e áreas privadas ficam de fora dos buscadores.
 */
import type { MetadataRoute } from "next";
import { headers } from "next/headers";
import { classifyHost, domainConfig, normalizeHost } from "@/lib/store-domains";

const PRIVATE = ["/carrinho", "/checkout", "/orcamento", "/pedido", "/minha-conta", "/entrar", "/esqueci-senha", "/redefinir-senha", "/api/"];

/** Buscadores de IA, citados pelo nome: seguem as mesmas regras dos outros. */
const AGENTS = ["*", "GPTBot", "OAI-SearchBot", "ChatGPT-User", "ClaudeBot", "Claude-User", "Claude-SearchBot", "PerplexityBot", "Google-Extended", "Applebot-Extended", "Bingbot"];

export default async function robots(): Promise<MetadataRoute.Robots> {
  const host = normalizeHost((await headers()).get("host") ?? "");
  const kind = classifyHost(host, domainConfig());
  if (kind.kind === "platform") {
    const origin = (process.env.APP_URL ?? `https://${host}`).replace(/\/+$/, "");
    return {
      rules: [{ userAgent: AGENTS, allow: "/", disallow: ["/afiliado", "/subrinho", "/api/", ...PRIVATE.filter((p) => p !== "/api/").map((p) => `/loja/*${p}`)] }],
      sitemap: `${origin}/sitemap.xml`,
    };
  }
  return { rules: [{ userAgent: AGENTS, allow: "/", disallow: PRIVATE }], sitemap: `https://${host}/sitemap.xml`, host: `https://${host}` };
}
