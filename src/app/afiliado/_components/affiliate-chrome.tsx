import Link from "next/link";
import {
  ExternalLink,
  LayoutDashboard,
  LogOut,
  Percent,
  FileText, Receipt,
  ShoppingCart,
  Store,
  TicketPercent,
  Users,
  Wallet, History, ShieldCheck, MessageCircle } from "lucide-react";
import { SubrinhoLogo } from "@/components/brand";
import { monogram } from "@/lib/theme";
import type { NavItem } from "@/components/panel-shell";
import type { requireAffiliateUser } from "@/server/auth/session";
import { ROLE_LABEL, storeHref } from "../_lib/helpers";
import { logoutAction } from "../(painel)/actions";

type Session = Awaited<ReturnType<typeof requireAffiliateUser>>;

/**
 * Menu lateral do painel da agência (marca, links, usuário). O mesmo menu aparece no painel e ao lado do
 * WhatsApp, quando ele não está em tela cheia.
 */
export function affiliateChrome({ user, affiliate }: Session) {
  const isAdmin = user.role === "ADMIN";

  const [sell, cash, shop, account] = ["Vender", "Dinheiro", "Minha agência", "Conta"];
  const nav: NavItem[] = [
    { href: "/afiliado", label: "Início", icon: <LayoutDashboard />, exact: true, tab: true },
    { href: "/afiliado/pedidos", label: "Pedidos", icon: <Receipt />, group: sell, tab: true },
    { href: `${storeHref(affiliate)}/orcamentos`, label: "Orçamentos", icon: <FileText />, group: sell },
    { href: "/afiliado/carrinhos", label: "Carrinhos", icon: <ShoppingCart />, group: sell },
    { href: "/afiliado/whatsapp", label: "WhatsApp", icon: <MessageCircle />, group: sell, tab: true },
    { href: "/afiliado/financeiro", label: "Financeiro", icon: <Wallet />, group: cash, tab: true },
    { href: "/afiliado/margens", label: "Margens", icon: <Percent />, group: cash },
    { href: "/afiliado/cupons", label: "Cupons", icon: <TicketPercent />, group: cash },
    { href: "/afiliado/loja", label: "Minha loja", icon: <Store />, group: shop },
    ...(isAdmin ? [{ href: "/afiliado/usuarios", label: "Usuários", icon: <Users />, group: shop }] : []),
    { href: "/afiliado/historico", label: "Histórico", icon: <History />, group: account },
    { href: "/afiliado/seguranca", label: "Segurança", icon: <ShieldCheck />, group: account },
  ];

  const brand = (
    <Link href="/afiliado" aria-label={`${affiliate.name}, início`} className="flex min-w-0 items-center gap-3">
      {affiliate.logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={affiliate.logoUrl} alt={affiliate.name} className="h-9 w-auto max-w-[170px] object-contain" />
      ) : (
        <>
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[30%] bg-brand text-[14px] font-semibold tracking-[-0.04em] text-brand-fg shadow-[0_6px_14px_-6px_var(--color-brand)]">
            {monogram(affiliate.name)}
          </span>
          <span className="truncate text-[17px] font-semibold tracking-[-0.03em] text-ink">{affiliate.name}</span>
        </>
      )}
    </Link>
  );

  const badge = (
    <p className="mt-1.5 inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-medium text-ink/45">
      Painel da agência · por <SubrinhoLogo tone="brand" size="sm" className="-ml-0.5 origin-left scale-[0.55]" />
    </p>
  );

  const round = "grid h-8 w-8 place-items-center rounded-lg text-ink/60 transition hover:bg-ink/[0.06] hover:text-ink";
  const userBox = (
    <div className="flex items-center gap-2.5">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-ink text-[12px] font-semibold text-white" aria-hidden>
        {monogram(user.name)}
      </span>
      <div className="min-w-0 flex-1 leading-tight">
        <p className="truncate font-semibold text-ink" title={`${user.name} · ${user.email}`}>
          {user.name}
        </p>
        <p className="mt-0.5 truncate text-xs text-ink/55">{ROLE_LABEL[user.role]}</p>
      </div>
      <a href={storeHref(affiliate)} target="_blank" rel="noopener noreferrer" className={round} title="Abrir minha loja" aria-label="Abrir minha loja em nova aba">
        <ExternalLink className="h-4 w-4" aria-hidden />
      </a>
      <form action={logoutAction}>
        <button type="submit" className={round} title="Sair" aria-label="Sair">
          <LogOut className="h-4 w-4" aria-hidden />
        </button>
      </form>
    </div>
  );

  return { nav, brand, badge, user: userBox };
}
