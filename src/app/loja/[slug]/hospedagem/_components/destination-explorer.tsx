"use client";

/**
 * Antes da busca: escolher o destino passeando. Regiões em abas, fotos grandes e o globo que voa até onde a
 * pessoa aponta. Todo destino leva à busca com as datas e hóspedes já preenchidos no topo.
 */
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { cn } from "@/components/ui";
import { fit, photo } from "@/lib/images";
import { OFFERED_PLACES, REGIONS, type HotelPlace, type Region } from "@/lib/hotel-places";

const GlobeMap = dynamic(() => import("./globe-map").then((m) => m.GlobeMap), { ssr: false });

type Tab = "Mais procurados" | Region;
const TOP = ["orlando", "paris", "nova-york", "roma", "lisboa", "cancun", "dubai"];
const pick = (tab: Tab): HotelPlace[] => (tab === "Mais procurados" ? TOP.map((id) => OFFERED_PLACES.find((p) => p.id === id)!) : OFFERED_PLACES.filter((p) => p.region === tab));

/** Largura de cada foto (de 12 colunas): as linhas sempre fecham. */
function spans(n: number): string[] {
  if (n === 2) return ["lg:col-span-6", "lg:col-span-6"];
  if (n === 3) return ["lg:col-span-6", "lg:col-span-3", "lg:col-span-3"];
  if (n === 4) return ["lg:col-span-3", "lg:col-span-3", "lg:col-span-3", "lg:col-span-3"];
  const first = ["lg:col-span-6", "lg:col-span-3", "lg:col-span-3"];
  const second = ["lg:col-span-3", "lg:col-span-3", "lg:col-span-3", "lg:col-span-3"];
  return n >= 7 ? [...first, ...second] : n === 6 ? [...first, "lg:col-span-3", "lg:col-span-3", "lg:col-span-6"] : [...first, "lg:col-span-6", "lg:col-span-6"];
}

export function DestinationExplorer({ base, query, others }: { base: string; /** datas e hóspedes atuais */ query: string; others: { id: string; label: string }[] }) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("Mais procurados");
  const [focus, setFocus] = useState<string | null>(null);
  const [near, setNear] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const href = (id: string, name: string) => `${base}?${new URLSearchParams({ destino: name, dest: `p:${id}` })}${query ? `&${query}` : ""}`;
  const list = pick(tab);
  const tiles = list.slice(0, 7);
  const span = spans(tiles.length);
  const current = OFFERED_PLACES.find((p) => p.id === focus) ?? null;

  // o globo só carrega quando está chegando na tela
  useEffect(() => {
    if (!stage.current) return;
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setNear(true), { rootMargin: "400px" });
    io.observe(stage.current);
    return () => io.disconnect();
  }, []);

  return (
    <div className="space-y-20">
      <section aria-labelledby="destinos-hotel">
        <div className="flex flex-wrap items-end justify-between gap-5">
          <h2 id="destinos-hotel" className="text-[clamp(2rem,4vw,3.25rem)] font-semibold leading-[1.02] tracking-[-0.045em] text-ink">
            Onde você vai <span className="marker whitespace-nowrap">acordar?</span>
          </h2>
          <div className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:px-0" role="group" aria-label="Região">
            {(["Mais procurados", ...REGIONS] as Tab[]).map((r) => (
              <button key={r} type="button" aria-pressed={tab === r} onClick={() => setTab(r)} className={cn("h-10 shrink-0 rounded-full px-4 text-[14px] font-semibold transition", tab === r ? "bg-ink text-white" : "bg-surface text-ink hover:bg-surface-2")}>
                {r}
              </button>
            ))}
          </div>
        </div>
        <ul key={tab} className="mt-7 grid auto-rows-[190px] grid-cols-2 gap-3 sm:auto-rows-[250px] sm:gap-4 lg:grid-cols-12">
          {tiles.map((p, i) => (
            <li key={p.id} data-enter style={{ "--d": `${i * 45}ms` } as React.CSSProperties} className={cn("group relative overflow-hidden rounded-card bg-ink", i === 0 && tiles.length % 2 === 1 && "col-span-2", span[i])}>
              <Link href={href(p.id, p.name)} className="absolute inset-0 text-white">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img {...fit(photo(p.image, 1000, 640), i === 0 ? "(max-width: 1023px) 100vw, 700px" : "(max-width: 1023px) 50vw, 345px", 1280)} alt="" loading="lazy" className="h-full w-full object-cover transition duration-[1.2s] ease-out group-hover:scale-[1.07]" />
                <span aria-hidden className="absolute inset-0 bg-[linear-gradient(to_top,rgba(0,0,0,.72),rgba(0,0,0,.08)_60%)]" />
                <ArrowUpRight aria-hidden className="absolute right-4 top-4 h-6 w-6 opacity-80 transition duration-300 group-hover:-translate-y-1 group-hover:translate-x-1 sm:right-6 sm:top-6" />
                <span className="absolute inset-x-4 bottom-4 sm:inset-x-6 sm:bottom-5">
                  <span className="block text-[1.45rem] font-semibold leading-none tracking-[-0.04em] sm:text-[1.9rem]">{p.name}</span>
                  <span className="mt-1.5 block text-[13px] text-white/80">{p.country}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
        {tab === "Europa" && list.length > 7 && (
          <div className="mt-4 flex flex-wrap gap-2">
            {list.slice(7).map((p) => (
              <Link key={p.id} href={href(p.id, p.name)} className="rounded-full bg-surface px-4 py-2.5 text-[14px] font-semibold text-ink transition hover:bg-ink hover:text-white">
                {p.name}
              </Link>
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="globo-hotel" className="relative scroll-mt-[calc(var(--store-top,72px)+12px)] overflow-hidden rounded-card bg-ink text-white sm:rounded-card">
        <div aria-hidden className="pointer-events-none absolute -right-32 top-1/2 h-[640px] w-[640px] -translate-y-1/2 rounded-full bg-accent opacity-25 blur-[130px]" />
        <div className="relative grid lg:grid-cols-[minmax(0,400px)_minmax(0,1fr)]">
          <div className="p-7 pb-2 sm:p-10 lg:flex lg:max-h-[540px] lg:flex-col lg:pb-10">
            <h2 id="globo-hotel" className="text-[clamp(1.9rem,3.2vw,2.9rem)] font-semibold leading-[1.02] tracking-[-0.045em]">Gire o mundo.</h2>
            <p className="mt-3 text-[16px] leading-relaxed text-white/75">Toque em uma foto para abrir os hotéis do lugar, com as suas datas.</p>
            <ul className="no-scrollbar mt-6 min-h-0 max-lg:hidden lg:flex-1 lg:overflow-y-auto">
              {OFFERED_PLACES.map((p) => (
                <li key={p.id}>
                  <Link href={href(p.id, p.name)} prefetch={false} onMouseEnter={() => setFocus(p.id)} onFocus={() => setFocus(p.id)} className={cn("flex items-center justify-between gap-3 border-b border-white/10 py-2.5 transition", focus === p.id ? "text-white" : "text-white/75 hover:text-white")}>
                    <span className="text-[17px] font-semibold tracking-[-0.02em]">{p.name}</span>
                    <span className="text-[13px] text-white/75">{p.country}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
          <div ref={stage} className="relative [mask-image:linear-gradient(to_bottom,transparent,#000_8%)] lg:[mask-image:linear-gradient(to_right,transparent,#000_16%)] h-[400px] sm:h-[540px]">
            {near && <GlobeMap places={OFFERED_PLACES} focus={current} onPick={(p) => router.push(href(p.id, p.name))} />}
          </div>
        </div>
      </section>

      {others.length > 0 && (
        <section aria-labelledby="mais-destinos">
          <h2 id="mais-destinos" className="text-[clamp(1.9rem,3vw,2.75rem)] font-semibold tracking-[-0.035em] text-ink">Mais destinos</h2>
          <div className="mt-4 flex flex-wrap gap-2">
            {others.map((p) => (
              <Link key={p.id} href={href(p.id, p.label)} prefetch={false} className="rounded-full bg-surface px-4 py-2.5 text-[14px] font-semibold text-ink transition hover:bg-ink hover:text-white">
                {p.label}
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
