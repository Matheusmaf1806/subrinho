/** Manifesto do app instalável (PWA) do atendimento: abre direto na caixa de entrada, em tela cheia. */
export function GET() {
  const manifest = {
    id: "/afiliado/whatsapp",
    name: "WhatsApp · Subrinho",
    short_name: "Atendimento",
    description: "Atendimento pelo WhatsApp da agência: conversas, ligações e CRM.",
    lang: "pt-BR",
    start_url: "/afiliado/whatsapp?origem=app",
    scope: "/afiliado/whatsapp",
    display: "standalone",
    display_override: ["window-controls-overlay", "standalone"],
    orientation: "any",
    background_color: "#0b1014",
    theme_color: "#0b1014",
    categories: ["business", "productivity"],
    icons: [
      { src: "/afiliado/whatsapp/app-icon/192", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/afiliado/whatsapp/app-icon/512", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/afiliado/whatsapp/app-icon/512m", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Caixa de entrada", url: "/afiliado/whatsapp", icons: [{ src: "/afiliado/whatsapp/app-icon/96", sizes: "96x96", type: "image/png" }] },
      { name: "Contatos", url: "/afiliado/whatsapp/contatos", icons: [{ src: "/afiliado/whatsapp/app-icon/96", sizes: "96x96", type: "image/png" }] },
    ],
  };
  return new Response(JSON.stringify(manifest), { headers: { "Content-Type": "application/manifest+json; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
}
