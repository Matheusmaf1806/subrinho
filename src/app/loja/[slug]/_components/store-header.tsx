import Link from "next/link";
import { Eye, FileText, LogOut, ShieldCheck, Undo2, User } from "lucide-react";
import type { StoreViewer } from "@/server/auth/session";
import type { Store } from "../_lib/store";
import { clientViewAction, logoutAction, toggleAdminModeAction } from "../actions";
import type { AgencyView } from "../_lib/insight";
import type { StoreCategory } from "../_lib/categories";
import { StoreMark } from "./store-mark";
import { CartDrawer } from "./cart-drawer";
import { NavLinks } from "./nav-links";

export function StoreHeader({
  store,
  base,
  viewer,
  agency,
  cartCount,
  cartHref,
  categories,
  pixAvailable,
}: {
  store: Store;
  /** Prefixo dos links: "" no endereço próprio da loja; "/loja/<slug>" na plataforma. */
  base: string;
  viewer: StoreViewer | null;
  /** ADMIN da agência vendo a própria loja (logado aqui ou só no painel). */
  agency: AgencyView | null;
  cartCount: number;
  cartHref: string;
  categories: StoreCategory[];
  pixAvailable: boolean;
}) {
  const pill = "inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-semibold";
  const links = categories.map((c) => ({ slug: c.slug, short: c.short }));
  const asClient = !!agency?.asClient;
  const fromPanel = agency?.via === "painel" && !asClient;
  return (
    <header className="store-header sticky top-0 z-40 print:static bg-paper/95 text-ink backdrop-blur-xl">
      {asClient ? (
        <div className="bg-ink text-white print:hidden">
          <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 px-4 py-2 text-[13px] sm:px-8">
            <span className="inline-flex min-w-0 items-center gap-2">
              <Eye className="h-4 w-4 shrink-0 text-white/70" aria-hidden />
              <span className="truncate">Vendo como cliente<span className="text-white/60 max-sm:hidden"> · é exatamente assim que ele vê a loja</span></span>
            </span>
            <form action={clientViewAction.bind(null, store.slug, false)}>
              <button className={`${pill} bg-white text-ink hover:bg-white/90`}>
                <Undo2 className="h-3.5 w-3.5" aria-hidden /> Voltar<span className="max-sm:hidden"> para a visão da agência</span>
              </button>
            </form>
          </div>
        </div>
      ) : fromPanel && viewer?.kind !== "AFFILIATE" ? (
        <div className="bg-ink text-white print:hidden">
          <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 px-4 py-2 text-[13px] sm:px-8">
            <span className="inline-flex min-w-0 items-center gap-2">
              <ShieldCheck className="h-4 w-4 shrink-0 text-white/70" aria-hidden />
              <span className="truncate">
                <strong className="font-semibold">Visão da agência</strong>
                <span className="text-white/60 max-md:hidden"> · você está logado no painel; só você vê a comissão</span>
              </span>
            </span>
            <form action={clientViewAction.bind(null, store.slug, true)}>
              <button className={`${pill} bg-white text-ink hover:bg-white/90`}>
                <Eye className="h-3.5 w-3.5" aria-hidden /> Ver como cliente
              </button>
            </form>
          </div>
        </div>
      ) : null}
      {viewer?.kind === "AFFILIATE" && !asClient && (
        <div className="bg-ink text-white print:hidden">
          <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 px-4 py-2 text-[13px] sm:px-8">
            <span className="inline-flex min-w-0 items-center gap-2 whitespace-nowrap">
              <span className={`h-2 w-2 shrink-0 rounded-full ${viewer.adminMode ? "bg-brand" : "bg-white/40"}`} aria-hidden />
              <ShieldCheck className="h-4 w-4 shrink-0 text-white/70 max-sm:hidden" />
              {viewer.adminMode ? (
                <span>
                  <strong className="font-semibold">Modo ADMIN</strong> <span className="text-white/60 max-lg:hidden">· altere a margem dos itens no checkout, só neste carrinho</span>
                </span>
              ) : (
                <span className="truncate">
                  Agência<span className="max-sm:hidden"> · {viewer.user.name}</span>
                </span>
              )}
            </span>
            <span className="flex shrink-0 items-center gap-2">
              <Link href={`${base}/orcamentos`} className="inline-flex h-7 items-center gap-1.5 rounded-full bg-white/15 px-3 text-xs font-semibold hover:bg-white/25">
                <FileText className="h-3.5 w-3.5" /> Orçamentos
              </Link>
            {viewer.canAdmin && (
              <form action={clientViewAction.bind(null, store.slug, true)}>
                <button className={`${pill} bg-white/15 hover:bg-white/25`} aria-label="Ver como cliente" title="Ver como cliente">
                  <Eye className="h-3.5 w-3.5" aria-hidden /> <span className="max-md:hidden">Ver como cliente</span>
                </button>
              </form>
            )}
            {viewer.canAdmin && (
              <form action={toggleAdminModeAction.bind(null, store.slug)}>
                <button className="h-7 rounded-full bg-white px-3 text-xs font-semibold text-ink hover:bg-white/90">{viewer.adminMode ? "Desligar" : "Ligar"}
                  <span className={viewer.adminMode ? "max-sm:hidden" : ""}> modo ADMIN</span></button>
              </form>
            )}
            </span>
          </div>
        </div>
      )}
      <div className="mx-auto flex h-[72px] max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-8 xl:gap-6">
        <Link href={base || "/"} aria-label={`${store.name}, página inicial`} className="flex min-w-0 items-center gap-3">
          <StoreMark store={store} swap />
          {!store.logoUrl && (
            <span className="min-w-0 leading-none">
              <span className="block truncate pb-0.5 leading-[1.25] text-[21px] font-semibold tracking-[-0.045em]">{store.name}</span>
            </span>
          )}
        </Link>
        <nav aria-label="Categorias" className="store-nav hidden items-center gap-7 lg:flex print:hidden">
          <NavLinks base={base} categories={links} />
        </nav>
        {/* o orçamento põe aqui as partes da viagem */}
        <div data-header-slot className="contents" />
        <div className="flex items-center gap-2 print:hidden">
          {viewer ? (
            <div className="flex items-center gap-1">
              <Link
                href={viewer.kind === "CUSTOMER" ? `${base}/minha-conta` : "/afiliado"}
                className="hidden h-11 items-center gap-2 rounded-full px-3 text-[16px] font-medium transition hover:bg-current/10 sm:inline-flex"
              >
                <User className="h-4 w-4" />
                <span className="lg:max-xl:sr-only">{(viewer.kind === "CUSTOMER" ? viewer.customer.name : viewer.user.name).split(" ")[0]}</span>
              </Link>
              <form action={logoutAction.bind(null, store.slug)}>
                <button className="grid h-11 w-11 place-items-center rounded-full transition hover:bg-current/10 max-sm:flex max-sm:h-14 max-sm:w-auto max-sm:flex-col max-sm:items-center max-sm:justify-center max-sm:gap-1 max-sm:px-2 max-sm:text-[14px] max-sm:font-medium max-sm:leading-none" title="Sair">
                  <LogOut className="h-4 w-4 max-sm:h-5 max-sm:w-5" aria-hidden />
                  <span className="sm:sr-only">Sair</span>
                </button>
              </form>
            </div>
          ) : fromPanel ? (
            <a href="/afiliado" aria-label="Abrir o painel da agência" className="inline-flex h-11 items-center gap-2 rounded-full px-3 text-[16px] font-medium transition hover:bg-current/10" title="Abrir o painel da agência">
              <User className="h-4 w-4" aria-hidden /> <span className="hidden sm:inline">{agency.name.split(" ")[0]}</span>
            </a>
          ) : (
            <Link href={`${base}/entrar`} className="inline-flex h-11 items-center gap-2 rounded-full px-3 text-[16px] font-medium transition hover:bg-current/10 max-sm:h-14 max-sm:flex-col max-sm:justify-center max-sm:gap-1 max-sm:px-2 max-sm:text-[14px] max-sm:leading-none">
              <User className="h-4 w-4 max-sm:h-5 max-sm:w-5" aria-hidden /> <span>Entrar</span>
            </Link>
          )}
          <CartDrawer slug={store.slug} base={base} count={cartCount} cartHref={cartHref} pixAvailable={pixAvailable} categories={links} />
        </div>
      </div>
      <nav aria-label="Categorias" className="store-tabs no-scrollbar flex justify-between gap-3 overflow-x-auto px-4 pb-2 sm:justify-start sm:gap-7 lg:hidden print:hidden">
        <NavLinks base={base} categories={links} phone />
      </nav>
    </header>
  );
}
