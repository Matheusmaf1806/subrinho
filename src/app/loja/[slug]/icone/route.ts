import { getStore } from "../_lib/store";
import { monogram, resolveTheme } from "@/lib/theme";

/** Favicon padrão da loja: monograma da agência na cor da marca (quando não há favicon próprio). */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const a = await getStore(slug); // slug ou endereço próprio da loja
  const t = resolveTheme(a);
  const text = monogram(a.name).replace(/[^A-Z0-9?]/g, "");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="18" fill="${t.brand}"/><text x="32" y="42" text-anchor="middle" font-family="Inter Tight, Arial, sans-serif" font-size="28" font-weight="700" letter-spacing="-1.5" fill="${t.brandFg}">${text}</text></svg>`;
  return new Response(svg, { headers: { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=3600" } });
}
