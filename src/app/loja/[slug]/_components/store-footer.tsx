/**
 * Rodapé da loja: primeiro o que a pessoa procura quando chega aqui (ajuda, pedido, pagamento), depois
 * os dados da agência. Uma escala de texto só, sem nada por cima de nada.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import { AtSign, BadgeCheck, CreditCard, Mail, MessageCircle, Phone, QrCode } from "lucide-react";
import { SubrinhoLogo } from "@/components/brand";
import type { Store } from "../_lib/store";
import type { StoreCategory } from "../_lib/categories";
import { StoreMark } from "./store-mark";
import { CookiePrefsButton } from "./tracking";

function Column({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <p className="text-[16px] font-semibold tracking-[-0.01em] text-white">{title}</p>
      <ul className="mt-4 space-y-1">{children}</ul>
    </div>
  );
}
const link = "inline-flex min-h-9 items-center gap-2.5 text-[16px] text-white/80 transition hover:text-white [overflow-wrap:anywhere]";

export function StoreFooter({
  store,
  base,
  tagline,
  instagram,
  categories,
  cartHref,
  signedIn,
  maxInstallments,
  pixAvailable,
  tracking,
}: {
  store: Store;
  base: string;
  tagline: string;
  instagram: string | null;
  categories: StoreCategory[];
  cartHref: string;
  signedIn: boolean;
  maxInstallments: number;
  pixAvailable: boolean;
  tracking: boolean;
}) {
  const wa = store.whatsapp ? `https://wa.me/${store.whatsapp.replace(/\D/g, "")}` : null;
  const promises = [
    { icon: CreditCard, title: `Até ${maxInstallments}x sem juros`, text: "No cartão, em todos os produtos" },
    ...(pixAvailable ? [{ icon: QrCode, title: "Desconto no Pix", text: "O menor preço da loja" }] : []),
    { icon: BadgeCheck, title: "Preço confirmado", text: "Conferido antes de você pagar" },
    ...(pixAvailable ? [] : [{ icon: QrCode, title: "Tudo no celular", text: "Ingressos e reservas na página do pedido" }]),
  ];
  const legal = [store.legalName || store.name, store.document && `CNPJ ${store.document}`, store.cadastur && `Cadastur ${store.cadastur}`, store.address].filter(Boolean).join(" · ");
  return (
    <footer className="mt-24 bg-ink text-white print:hidden">
      <div className="mx-auto max-w-[1440px] px-5 sm:px-8">
        {/* o que vale para toda compra */}
        <ul className="grid gap-x-8 gap-y-6 border-b border-white/12 py-9 sm:grid-cols-3 sm:py-10">
          {promises.map((p) => (
            <li key={p.title} className="flex items-center gap-4">
              <p.icon className="h-6 w-6 shrink-0" strokeWidth={1.5} aria-hidden />
              <span>
                <span className="block text-[16px] font-semibold tracking-[-0.02em]">{p.title}</span>
                <span className="mt-0.5 block text-[15px] text-white/75">{p.text}</span>
              </span>
            </li>
          ))}
        </ul>

        <div className="grid grid-cols-2 gap-x-6 gap-y-11 py-12 sm:py-16 lg:grid-cols-[1.7fr_1fr_1fr_1.2fr] lg:gap-x-10">
          <div className="col-span-2 lg:col-span-1">
            <div className="flex items-center gap-3">
              <StoreMark store={store} onDark className={store.logoOnDarkUrl ? "h-11" : "h-11 w-11"} />
              {!store.logoOnDarkUrl && <span className="text-[1.4rem] font-semibold tracking-[-0.04em]">{store.name}</span>}
            </div>
            <p className="mt-5 max-w-[22rem] serif text-[2rem] font-semibold leading-[1.02] tracking-[-0.03em] [text-wrap:balance]">{tagline}</p>
            {wa && (
              <a href={wa} target="_blank" rel="noreferrer" className="mt-7 inline-flex h-12 items-center gap-2.5 rounded-full bg-accent px-6 text-[16px] font-semibold text-accent-fg transition hover:brightness-110">
                <MessageCircle className="h-5 w-5" aria-hidden /> Falar no WhatsApp
              </a>
            )}
          </div>
          <Column title="Comprar">
            {categories.map((c) => (
              <li key={c.slug}>
                <Link className={link} href={`${base}/${c.slug}`}>
                  {c.short}
                </Link>
              </li>
            ))}
            <li>
              <Link className={link} href={`${base}/destinos`}>
                Guias de destino
              </Link>
            </li>
          </Column>
          <Column title="Seu pedido">
            <li>
              <Link className={link} href={signedIn ? `${base}/minha-conta` : `${base}/entrar`}>
                {signedIn ? "Minha conta" : "Entrar na conta"}
              </Link>
            </li>
            <li>
              <Link className={link} href={cartHref}>
                Meu carrinho
              </Link>
            </li>
            <li>
              <Link className={link} href={`${base}/cancelamento`}>
                Cancelar ou reembolsar
              </Link>
            </li>
          </Column>
          {(store.email || store.phone || instagram) && (
            <div className="col-span-2 sm:col-span-1">
              <Column title={`Fale com a ${store.name}`}>
                {store.phone && (
                  <li>
                    <a className={link} href={`tel:${store.phone.replace(/[^\d+]/g, "")}`}>
                      <Phone className="h-4 w-4 shrink-0" aria-hidden /> {store.phone}
                    </a>
                  </li>
                )}
                {store.email && (
                  <li>
                    <a className={link} href={`mailto:${store.email}`}>
                      <Mail className="h-4 w-4 shrink-0" aria-hidden /> {store.email}
                    </a>
                  </li>
                )}
                {instagram && (
                  <li>
                    <a className={link} href={`https://instagram.com/${instagram}`} target="_blank" rel="noreferrer" aria-label={`Instagram @${instagram}`}>
                      <AtSign className="h-4 w-4 shrink-0" aria-hidden /> {instagram}
                    </a>
                  </li>
                )}
              </Column>
            </div>
          )}
        </div>

        {/* assinatura: a marca de ponta a ponta */}
        <div aria-hidden className="pb-10 sm:pb-14">
          {store.logoOnDarkUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={store.logoOnDarkUrl} alt="" loading="lazy" className="max-h-[260px] w-full object-contain object-left" />
          ) : (
            <p className="display overflow-hidden whitespace-nowrap pb-[0.12em] text-[clamp(3rem,13vw,13rem)] !leading-[0.95] text-accent">{store.name}</p>
          )}
        </div>

        <div className="flex flex-col gap-x-10 gap-y-5 border-t border-white/12 py-7 text-[14px] text-white/75 lg:flex-row lg:items-center lg:justify-between">
          <p className="max-w-2xl leading-relaxed">{legal}</p>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <nav aria-label="Políticas" className="flex flex-wrap gap-x-6 gap-y-2">
              <Link href={`${base}/termos`} className="transition hover:text-white">
                Termos de uso
              </Link>
              <Link href={`${base}/privacidade`} className="transition hover:text-white">
                Privacidade
              </Link>
              {tracking && <CookiePrefsButton className="hover:text-white" />}
            </nav>
            {store.showPoweredBy && (
              <span className="inline-flex items-center gap-2.5">
                Tecnologia <SubrinhoLogo tone="light" size="sm" className="opacity-80" />
              </span>
            )}
          </div>
        </div>
      </div>
    </footer>
  );
}
