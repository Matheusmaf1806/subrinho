import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { waUserState } from "@/server/db/whatsapp-schema";
import { requireAffiliateUser } from "@/server/auth/session";
import { ensureDefaults } from "@/server/whatsapp/crm";
import { themeStyle } from "@/lib/theme";
import { ThemeRoot } from "@/components/theme-root";
import { PlainBackground } from "@/components/mesh-background";
import { PanelAside } from "@/components/panel-shell";
import { affiliateChrome } from "../_components/affiliate-chrome";
import { WA_LAYOUT_COOKIE } from "./_lib/layout";
import { CallProvider } from "./_components/calls";
import { PwaProvider } from "./_components/pwa";
import { Rail } from "./_components/rail";
import { ThemeScript, ToastProvider } from "./_components/ui";

export const metadata: Metadata = {
  title: { default: "WhatsApp", template: "%s · WhatsApp · Subrinho" },
  robots: { index: false, follow: false },
  // app instalável (PWA) só da área de atendimento
  manifest: "/afiliado/whatsapp/app.webmanifest",
  appleWebApp: {
    capable: true,
    title: "Atendimento",
    statusBarStyle: "black-translucent",
  },
  icons: { apple: "/afiliado/whatsapp/app-icon/180" },
};
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0b1014" },
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
  ],
};

/**
 * Área de atendimento do WhatsApp da agência: trilho de navegação à esquerda, tema claro por padrão
 * (escuro e automático no menu da conta). No computador abre ao lado do menu do painel da agência;
 * em tela cheia (escolha de cada pessoa, guardada em cookie) o menu do painel some. Em telas menores
 * (celular, tablet, notebook pequeno) e no app instalado é sempre tela cheia.
 */
export default async function WhatsappLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await requireAffiliateUser();
  const { user, affiliate } = session;
  await ensureDefaults(affiliate.id);
  const full = (await cookies()).get(WA_LAYOUT_COOKIE)?.value === "full";
  const [state] = await db
    .select({ away: waUserState.away })
    .from(waUserState)
    .where(eq(waUserState.userId, user.id));
  const app = (
    <div
      id="wa-root"
      data-theme="light"
      data-docked={full ? undefined : ""}
      suppressHydrationWarning
      style={themeStyle(affiliate)}
      className={
        full
          ? "wa fixed inset-0 flex bg-wa-bg font-sans text-wa-text antialiased"
          : "wa fixed inset-0 flex bg-wa-bg font-sans text-wa-text antialiased xl:relative xl:inset-auto xl:min-w-0 xl:flex-1 xl:overflow-hidden xl:rounded-[26px] xl:shadow-[0_24px_60px_-30px_rgba(20,20,40,0.45)] xl:ring-1 xl:ring-black/[0.06] [@media(display-mode:standalone)]:fixed [@media(display-mode:standalone)]:inset-0 [@media(display-mode:standalone)]:rounded-none"
      }
    >
      <ThemeRoot theme={affiliate} />
      <ThemeScript />
      <ToastProvider>
        <PwaProvider>
          <CallProvider userId={user.id}>
            <Rail
              user={{
                name: user.name,
                email: user.email,
                isAdmin: user.role === "ADMIN",
              }}
              agency={affiliate.name}
              logo={affiliate.logoUrl}
              initialAway={!!state?.away}
              fullscreen={full}
            />
            <main className="relative flex min-w-0 flex-1 flex-col">
              {children}
            </main>
          </CallProvider>
        </PwaProvider>
      </ToastProvider>
    </div>
  );
  if (full) return app;

  // dentro do painel: o mesmo menu em vidro do painel da agência, à esquerda (só em telas a partir de 1280 px)
  const chrome = affiliateChrome(session);
  return (
    <div style={themeStyle(affiliate)} className="fixed inset-0 flex gap-3 font-sans xl:p-3">
      <div className="hidden xl:contents [@media(display-mode:standalone)]:hidden">
        <PlainBackground />
        <PanelAside brand={chrome.brand} badge={chrome.badge} nav={chrome.nav} user={chrome.user} className="flex h-full w-[288px] shrink-0" />
      </div>
      {app}
    </div>
  );
}
