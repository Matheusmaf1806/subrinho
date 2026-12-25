import { Suspense } from "react";
import type { Metadata, Viewport } from "next";
import { cartBadgeCount, currentCartToken, getStore, storeBase, storeBrand, storePublicUrl, viewerFor } from "./_lib/store";
import { fontOf, themeStyle } from "@/lib/theme";
import { ThemeRoot } from "@/components/theme-root";
import { StoreFooter } from "./_components/store-footer";
import { StoreHeader } from "./_components/store-header";
import { NavFeedback } from "./_components/nav-feedback";
import { agencyView } from "./_lib/insight";
import { HelpButton } from "./_components/help-button";
import { ScrollState } from "./_components/scroll-state";
import { StoreTracking } from "./_components/tracking";
import { storeCategories } from "./_lib/categories";
import { paymentProvider } from "@/server/payments/provider";
import { db } from "@/server/db";
import { getSettings } from "@/server/settings";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const store = await getStore((await params).slug);
  const brand = storeBrand(store, await storeBase(store));
  return {
    title: { absolute: store.name, template: `%s · ${store.name}` },
    // endereço oficial da loja (domínio próprio verificado ou subdomínio), para buscadores e prévias de link
    metadataBase: new URL(storePublicUrl(store)),
    description: `${store.name} · ${brand.tagline}`,
    icons: { icon: brand.favicon, apple: brand.favicon },
    openGraph: { title: store.name, description: brand.tagline, images: [brand.heroImage] },
  };
}

export async function generateViewport({ params }: { params: Promise<{ slug: string }> }): Promise<Viewport> {
  const store = await getStore((await params).slug);
  return { themeColor: store.brandColor };
}

export default async function StoreLayout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const store = await getStore(slug);
  const [viewer, agency, count, token, cats, settings] = await Promise.all([viewerFor(store), agencyView(store.id), cartBadgeCount(store), currentCartToken(store), storeCategories(), getSettings(db)]);
  const base = await storeBase(store);
  const brand = storeBrand(store, base);
  const cartHref = token ? `${base}/carrinho/${token}` : `${base}/carrinho`;
  const pixAvailable = paymentProvider().pixAvailable;
  const tracking = !!(store.metaPixelId || store.ga4Id);
  return (
    <div style={themeStyle(store)} data-serif={fontOf(store.fontFamily).display ? "" : undefined} data-agency={agency && !agency.asClient ? "" : undefined} className="store-root flex min-h-screen flex-col bg-paper font-sans text-ink">
      <ThemeRoot theme={store} />
      <a href="#conteudo" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-full focus:bg-ink focus:px-5 focus:py-3 focus:text-[16px] focus:font-semibold focus:text-white">
        Pular para o conteúdo
      </a>
      <Suspense fallback={null}>
        <NavFeedback />
      </Suspense>
      <StoreHeader store={store} base={base} viewer={viewer} agency={agency} cartCount={count} cartHref={cartHref} categories={cats.live} pixAvailable={pixAvailable} />
      <div id="conteudo" tabIndex={-1} className="flex-1 outline-none">
        {children}
      </div>
      <ScrollState />
      {store.whatsapp && <HelpButton number={store.whatsapp.replace(/\D/g, "")} storeName={store.name} base={base} />}
      <StoreFooter
        store={store}
        base={base}
        tagline={brand.tagline}
        instagram={brand.instagram}
        categories={cats.live}
        cartHref={cartHref}
        signedIn={viewer?.kind === "CUSTOMER"}
        maxInstallments={settings.maxInstallments}
        pixAvailable={pixAvailable}
        tracking={tracking}
      />
      <StoreTracking pixelId={store.metaPixelId} ga4Id={store.ga4Id} privacyHref={`${base}/privacidade`} />
    </div>
  );
}
