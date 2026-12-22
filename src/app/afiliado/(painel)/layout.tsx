import type { Metadata, Viewport } from "next";
import { themeStyle } from "@/lib/theme";
import { ThemeRoot } from "@/components/theme-root";
import { PanelShell } from "@/components/panel-shell";
import { requireAffiliateUser } from "@/server/auth/session";
import { QuickSearch, QuickSearchButton } from "../_components/quick-search";
import { affiliateChrome } from "../_components/affiliate-chrome";

export async function generateMetadata(): Promise<Metadata> {
  const { affiliate } = await requireAffiliateUser();
  const icon = affiliate.faviconUrl || `/loja/${affiliate.slug}/icone?v=${affiliate.brandColor.slice(1)}`;
  return { title: { default: "Painel do Afiliado", template: "%s · Painel do Afiliado · Subrinho" }, icons: { icon, apple: icon } };
}

/** Barra do navegador no celular na cor da agência. */
export async function generateViewport(): Promise<Viewport> {
  return { themeColor: (await requireAffiliateUser()).affiliate.brandColor };
}

export default async function PainelAfiliadoLayout({ children }: { children: React.ReactNode }) {
  const session = await requireAffiliateUser();
  const { nav, brand, badge, user } = affiliateChrome(session);

  // White-label: o painel do afiliado usa a identidade da agência (cores, fonte e logo).
  return (
    <div style={themeStyle(session.affiliate)} className="font-sans">
      <ThemeRoot theme={session.affiliate} />
      <PanelShell plain brand={brand} badge={badge} search={<QuickSearchButton />} searchCompact={<QuickSearchButton compact />} nav={nav} user={user}>
        {children}
      </PanelShell>
      <QuickSearch nav={nav} />
    </div>
  );
}
