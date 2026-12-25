"use client";

/**
 * Carrinho flutuante: o botão "Carrinho" do topo abre uma gaveta com os itens e os totais, sem sair da
 * página. Abre sozinho quando um item é adicionado (openCartDrawer). Os dados vêm do servidor na hora
 * de abrir — mesmos preços da página do carrinho.
 */
import { atWidth } from "@/lib/images";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { CalendarDays, CircleCheck, Loader2, ShoppingBag, Trash2, Users, X } from "lucide-react";
import { cn } from "@/components/ui";
import { crossSellAction, miniCartAction, removeMiniCartItemAction, type MiniCart } from "../actions";
import type { CrossSell } from "../_lib/cross-sell";
import { useModal } from "@/components/use-modal";
import { OPEN_CART_EVENT, openCartDrawer } from "./cart-events";
import { CrossSellBlock, CrossSellSkeleton } from "./cross-sell";

const fmt = (v: string | number) => Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export { openCartDrawer };

export function CartDrawer({
  slug,
  base,
  count,
  cartHref,
  pixAvailable,
  categories,
}: {
  slug: string;
  /** Prefixo dos links da loja ("" no endereço próprio). */
  base: string;
  count: number;
  cartHref: string;
  pixAvailable: boolean;
  categories: { slug: string; short: string }[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [added, setAdded] = useState(false);
  const [cart, setCart] = useState<MiniCart | null | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  // sugestões chegam depois dos itens (a busca no fornecedor pode levar uns segundos)
  const [cross, setCross] = useState<CrossSell | null>(null);
  const [crossLoading, setCrossLoading] = useState(false);
  const crossSeq = useRef(0);
  const [, start] = useTransition();
  const closeRef = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  // a gaveta vai direto no <body>: o topo tem desfoque (backdrop-filter), que prenderia o "fixed" dentro dele
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const loadCross = useCallback(async () => {
    const seq = ++crossSeq.current;
    setCrossLoading(true);
    try {
      const x = await crossSellAction(slug);
      if (seq === crossSeq.current) setCross(x);
    } catch {
      if (seq === crossSeq.current) setCross(null);
    } finally {
      if (seq === crossSeq.current) setCrossLoading(false);
    }
  }, [slug]);

  const load = useCallback(async () => {
    void loadCross();
    setLoading(true);
    try {
      setCart(await miniCartAction(slug));
    } catch {
      setCart(null);
    } finally {
      setLoading(false);
    }
  }, [slug, loadCross]);

  const show = useCallback(
    (justAdded = false) => {
      setAdded(justAdded);
      // item novo muda o que sugerir: não mostra as sugestões antigas enquanto carrega
      if (justAdded) setCross(null);
      setOpen(true);
      void load();
    },
    [load],
  );

  useEffect(() => {
    const onOpen = (e: Event) => show(!!(e as CustomEvent<{ added?: boolean }>).detail?.added);
    window.addEventListener(OPEN_CART_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_CART_EVENT, onOpen);
  }, [show]);

  const box = useRef<HTMLDivElement>(null);
  useModal(box, open);

  // Esc fecha, a página atrás não rola, o foco vai para a gaveta e volta ao botão ao fechar
  useEffect(() => {
    if (!open) return;
    // com o "Adicionar" aberto por cima, o Esc fecha só ele
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !document.querySelector("[data-quick-dialog]") && setOpen(false);
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    const btn = trigger.current;
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      btn?.focus();
    };
  }, [open]);

  async function remove(id: string) {
    setRemoving(id);
    try {
      setCart(await removeMiniCartItemAction(slug, id));
      setAdded(false);
      void loadCross();
      start(() => router.refresh());
    } finally {
      setRemoving(null);
    }
  }

  const items = cart?.items ?? [];
  const n = cart ? items.length : count;

  return (
    <>
      <button
        ref={trigger}
        type="button"
        onClick={() => show(false)}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="relative inline-flex h-11 items-center gap-2 rounded-full bg-accent px-5 text-[16px] font-semibold text-accent-fg transition hover:brightness-110 max-sm:h-14 max-sm:flex-col max-sm:justify-center max-sm:gap-1 max-sm:rounded-2xl max-sm:px-3 max-sm:text-[14px] max-sm:leading-none"
      >
        <ShoppingBag className="h-4 w-4 max-sm:h-5 max-sm:w-5" aria-hidden />
        <span>Carrinho</span>
        {count > 0 && (
          <span key={count} className="pop grid h-6 min-w-6 place-items-center rounded-full bg-accent-fg px-1.5 text-[14px] font-semibold text-accent-ink max-sm:absolute max-sm:-right-1.5 max-sm:-top-1.5 max-sm:shadow-[0_2px_8px_rgba(0,0,0,0.3)]">
            {count}
          </span>
        )}
        <span className="sr-only">{count === 1 ? "1 item" : `${count} itens`}</span>
      </button>

      {mounted &&
        createPortal(
      <div className={cn("store-portal fixed inset-0 z-[60]", open ? "visible" : "pointer-events-none invisible transition-[visibility] delay-300")} inert={!open}>
        <div className={cn("absolute inset-0 bg-black/40 backdrop-blur-[2px] transition-opacity duration-300", open ? "opacity-100" : "opacity-0")} onClick={() => setOpen(false)} />
        <div
          ref={box}
          role="dialog"
          aria-modal="true"
          aria-label="Seu carrinho"
          className={cn(
            "absolute inset-y-0 right-0 flex w-full max-w-[440px] flex-col bg-paper shadow-[0_0_80px_-20px_rgba(0,0,0,0.45)] transition-transform duration-300 ease-out sm:inset-y-3 sm:right-3 sm:rounded-card",
            open ? "translate-x-0" : "translate-x-[105%]",
          )}
        >
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line py-2.5 pl-5 pr-3">
            <h2 className="flex items-baseline gap-2 text-[1.9rem] font-semibold leading-none tracking-[-0.03em] text-ink">
              Seu carrinho <span className="font-sans text-[15px] font-medium tracking-normal text-muted">{n === 0 ? "" : n === 1 ? "1 item" : `${n} itens`}</span>
            </h2>
            <button ref={closeRef} type="button" onClick={() => setOpen(false)} className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full px-3 text-[15px] font-semibold text-ink transition hover:bg-surface">
              Fechar<span className="sr-only"> carrinho</span> <X className="h-5 w-5" aria-hidden />
            </button>
          </div>

          {added && cart && items.length > 0 && (
            <p className="flex shrink-0 items-center gap-2 bg-emerald-50 px-5 py-2 text-[14px] font-semibold text-emerald-800" role="status">
              <CircleCheck className="h-4 w-4 shrink-0" aria-hidden /> Adicionado, com o preço confirmado.
            </p>
          )}
          {cart && cart.removed > 0 && (
            <p className="shrink-0 bg-amber-50 px-5 py-2 text-[14px] text-amber-900">
              Alguns itens saíram do carrinho (data passou ou esgotou). <Link href={cartHref} className="font-semibold underline">Ver detalhes</Link>
            </p>
          )}

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-4">
            {cart === undefined || (loading && !cart) ? (
              <ul className="space-y-2 pt-3" aria-busy="true">
                {Array.from({ length: Math.max(1, Math.min(count, 3)) }, (_, i) => (
                  <li key={i} className="flex gap-3 rounded-2xl p-1">
                    <span className="h-16 w-16 shrink-0 animate-pulse rounded-xl bg-surface" />
                    <span className="flex-1 space-y-2 py-1">
                      <span className="block h-3 w-1/3 animate-pulse rounded bg-surface" />
                      <span className="block h-4 w-4/5 animate-pulse rounded bg-surface" />
                      <span className="block h-3 w-1/2 animate-pulse rounded bg-surface" />
                    </span>
                  </li>
                ))}
              </ul>
            ) : items.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center py-12 text-center">
                <span className="grid h-16 w-16 place-items-center rounded-full bg-surface text-ink">
                  <ShoppingBag className="h-7 w-7" aria-hidden />
                </span>
                <p className="mt-5 text-lg font-semibold text-ink">Seu carrinho está vazio</p>
                <p className="mt-1 max-w-[16rem] text-[15px] text-muted">Monte a viagem inteira aqui: tudo no mesmo pagamento.</p>
                <div className="mt-6 flex flex-wrap justify-center gap-2">
                  {categories.map((c) => (
                    <Link key={c.slug} href={`${base}/${c.slug}`} onClick={() => setOpen(false)} className="rounded-full bg-surface px-4 py-2 text-[14px] font-semibold text-ink transition hover:bg-surface-2">
                      {c.short}
                    </Link>
                  ))}
                </div>
              </div>
            ) : (
              <ul className="divide-y divide-line">
                {items.map((i) => (
                  <li key={i.id} className={cn("flex gap-3 py-3 transition-opacity", removing === i.id && "opacity-40")}>
                    <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-surface">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {i.imageUrl && <img src={atWidth(i.imageUrl, 320)} alt="" className="h-full w-full object-cover" loading="lazy" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start gap-2">
                        <p className="line-clamp-2 min-w-0 flex-1 text-[15px] font-semibold leading-[1.3] text-ink">
                          <span className="sr-only">{i.category}: </span>
                          {i.title}
                        </p>
                        <button
                          type="button"
                          onClick={() => remove(i.id)}
                          disabled={!!removing}
                          className="-mr-2 -mt-1.5 grid h-11 w-11 shrink-0 place-items-center rounded-full text-muted transition hover:bg-red-50 hover:text-red-700 disabled:opacity-50"
                          aria-label={`Remover ${i.title}`}
                          title="Remover"
                        >
                          {removing === i.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Trash2 className="h-4 w-4" aria-hidden />}
                        </button>
                      </div>
                      <div className="mt-1 flex items-end justify-between gap-3">
                        <p className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[14px] text-muted">
                          {i.when && (
                            <span className="inline-flex items-center gap-1">
                              <CalendarDays className="h-3.5 w-3.5" aria-hidden /> {i.when}
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1">
                            <Users className="h-3.5 w-3.5" aria-hidden /> {i.pax}
                          </span>
                        </p>
                        <p className="shrink-0 text-right leading-tight">
                          <span className="whitespace-nowrap text-[16px] font-semibold text-ink tabular">{fmt(pixAvailable ? i.pix : i.installment)}</span>
                          {i.commission && <span data-commission className="block text-[14px] font-semibold text-emerald-700 tabular">comissão {fmt(i.commission)}</span>}
                        </p>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {cart && items.length > 0 && (cross ? <CrossSellBlock slug={slug} data={cross} pixAvailable={pixAvailable} onNavigate={() => setOpen(false)} /> : crossLoading ? <CrossSellSkeleton /> : null)}
          </div>

          {cart && items.length > 0 && (
            <div className="shrink-0 border-t border-line px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3.5">
              {Number(cart.discount) > 0 && (
                <p className="mb-1.5 flex justify-between text-[14px] font-semibold text-success">
                  <span>Descontos</span> <span className="tabular">− {fmt(cart.discount)}</span>
                </p>
              )}
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <p className="flex items-baseline gap-2">
                  <span className="whitespace-nowrap text-[14px] text-muted">{pixAvailable ? "Total no Pix" : "Total"}</span>
                  <span className="text-[1.45rem] font-semibold leading-none tracking-[-0.04em] text-ink tabular">{fmt(pixAvailable ? cart.pix : cart.installment)}</span>
                </p>
                <p className="whitespace-nowrap text-[14px] text-muted">
                  {pixAvailable ? "ou " : ""}
                  {cart.planCount}x de <span className="font-semibold text-ink tabular">{fmt(cart.planInstallment)}</span> sem juros
                </p>
              </div>
              {cart.commission && <p data-commission className="mt-2 rounded-xl bg-emerald-50 px-3 py-1.5 text-[14px] font-semibold text-emerald-800 tabular">Comissão da agência: {fmt(cart.commission)}</p>}
              <div className="mt-3 grid grid-cols-[auto_1fr] gap-2">
                <Link href={`${base}/carrinho/${cart.token}`} onClick={() => setOpen(false)} className="flex h-12 items-center justify-center rounded-full bg-surface px-5 text-[15px] font-semibold text-ink transition hover:bg-surface-2">
                  Ver carrinho
                </Link>
                <Link href={`${base}/checkout/${cart.token}`} onClick={() => setOpen(false)} className="flex h-12 items-center justify-center rounded-full bg-accent px-4 text-[16px] font-semibold text-accent-fg transition hover:brightness-110">
                  Finalizar compra <span className="ml-1.5" aria-hidden>→</span>
                </Link>
              </div>
            </div>
          )}
        </div>
      </div>,
          document.body,
        )}
    </>
  );
}
