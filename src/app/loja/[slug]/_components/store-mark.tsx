import { monogram } from "@/lib/theme";
import { cn } from "@/components/ui";
import type { Store } from "../_lib/store";

/** Logo da agência; sem logo, monograma com as iniciais na cor da marca (nunca a marca Subrinho). */
export function StoreMark({ store, className, onDark, swap }: { store: Pick<Store, "name" | "logoUrl" | "logoOnDarkUrl">; className?: string; onDark?: boolean; /** topo da loja: versão clara enquanto ele está sobre a foto (ver .logo-dark) */ swap?: boolean }) {
  const src = onDark ? store.logoOnDarkUrl : store.logoUrl;
  if (src && swap && store.logoOnDarkUrl)
    return (
      <>
        {[store.logoUrl!, store.logoOnDarkUrl].map((u, i) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={u} src={u} alt="" className={cn("h-8 w-auto min-w-0 max-w-[min(240px,44vw,100%)] object-contain object-left sm:h-9", i ? "logo-dark" : "logo-light", className)} />
        ))}
      </>
    );
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt={store.name} className={cn("h-9 w-auto min-w-0 max-w-[min(240px,44vw,100%)] object-contain object-left", className)} />;
  }
  return (
    <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-[30%] bg-brand text-[16px] font-semibold tracking-[-0.04em] text-brand-fg", className)} aria-hidden>
      {monogram(store.name)}
    </span>
  );
}
