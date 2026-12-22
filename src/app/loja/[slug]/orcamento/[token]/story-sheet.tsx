"use client";

/** "Conhecer por dentro": fotos, comodidades e arredores do hotel, casa ou passeio, sem sair do orçamento. */
import { MapPin } from "lucide-react";
import { Suspense, use } from "react";
import { formatDateBr } from "@/components/date-picker";
import { buttonClass } from "@/components/ui";
import { amenityIcon } from "../../_components/hotel/amenity-icon";
import { HotelGallery } from "../../_components/hotel/hotel-gallery";
import type { QuoteItemVM } from "../../_components/quote-vm";
import { Dialog } from "../../orcamentos/_components/dialog";
import { ChooseBar, honestAmenities, type Choice, type Story } from "./pieces";

export function StorySheet({ it, story, c, onClose }: { it: QuoteItemVM; story: Story; c: Choice; onClose: () => void }) {
  const when = [it.serviceDate, it.serviceEndDate].filter(Boolean).map((d) => formatDateBr(d, { year: false })).join(" a ");
  return (
    <Dialog title={it.title} eyebrow={when} onClose={onClose} wide footer={<div className="w-full"><ChooseBar it={it} c={c} /></div>}>
      <Suspense fallback={<div className="h-72 animate-pulse rounded-[1.5rem] bg-surface motion-reduce:animate-none" aria-label="Carregando fotos" />}>
        <Body it={it} story={story} />
      </Suspense>
    </Dialog>
  );
}

function Body({ it, story }: { it: QuoteItemVM; story: Story }) {
  const s = use(story);
  const photos = s?.photos.length ? s.photos : [{ url: it.imageUrl, tag: null }];
  const map = s?.map ? `https://www.google.com/maps/search/?api=1&query=${s.map.lat},${s.map.lng}` : null;
  const about = s?.about.length ? s.about : it.details.description ? [{ title: null, text: it.details.description }] : [];
  const all = [...new Set([...(s?.highlights ?? []), ...(s?.amenities ?? [])])];
  const lists = it.group === "LODGING" ? honestAmenities(all, it.details.board) : all;
  return (
    <div className="space-y-12 overflow-x-clip pb-4">
      <HotelGallery photos={photos} title={it.title} />
      {about.length > 0 && (
        <div className="max-w-[68ch] space-y-5">
          {about.map((a, i) => (
            <div key={i}>
              {a.title && <h3 className="mb-1 text-[17px] font-semibold">{a.title}</h3>}
              <p className="whitespace-pre-line text-[16px] leading-relaxed text-ink/80">{a.text}</p>
            </div>
          ))}
        </div>
      )}
      {lists.length > 0 && (
        <section>
          <h3 className="mb-5 text-[24px] font-semibold tracking-[-0.035em]">O que você encontra</h3>
          <ul className="grid gap-x-8 gap-y-3 text-[15px] sm:grid-cols-2 lg:grid-cols-3">
            {lists.map((t) => {
              const Icon = amenityIcon(t);
              return (
                <li key={t} className="flex gap-3">
                  <Icon className="mt-0.5 h-[18px] w-[18px] shrink-0 text-accent-ink" aria-hidden /> {t}
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {(map || !!s?.nearby.length) && (
        <section>
          <h3 className="mb-5 text-[24px] font-semibold tracking-[-0.035em]">Por perto</h3>
          <ul className="divide-y divide-line text-[15px]">
            {s!.nearby.map((n) => (
              <li key={n.name} className="flex justify-between gap-6 py-2.5">
                <span>{n.name}</span> <span className="shrink-0 text-muted tabular">{n.distance}</span>
              </li>
            ))}
          </ul>
          {map && (
            <a href={map} target="_blank" rel="noreferrer" className={buttonClass("light", "md", "mt-5")}>
              <MapPin className="h-4 w-4" /> Ver no mapa
            </a>
          )}
        </section>
      )}
      {!!s?.policies.length && (
        <section>
          <h3 className="mb-5 text-[24px] font-semibold tracking-[-0.035em]">Bom saber</h3>
          <div className="grid gap-8 text-[15px] sm:grid-cols-2">
            {s.policies.map((p) => (
              <div key={p.title}>
                <h4 className="font-semibold">{p.title}</h4>
                <ul className="mt-2 space-y-1.5 text-muted">
                  {p.items.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
