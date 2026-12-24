"use client";

/** Globo com os destinos em fotos: gira devagar, para quando a pessoa mexe e voa até o destino escolhido. */
import { useEffect, useRef, useState } from "react";
import { photo } from "@/lib/images";
import type { HotelPlace } from "@/lib/hotel-places";
import { calm, foldCredit, loadGl, nightStyle, type MapGl } from "./map-base";

export function GlobeMap({ places, focus, onPick }: { places: HotelPlace[]; focus: HotelPlace | null; onPick: (p: HotelPlace) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MapGl | null>(null);
  const pins = useRef(new Map<string, HTMLElement>());
  const spin = useRef(true);
  const live = useRef(onPick);
  live.current = onPick;
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");

  useEffect(() => {
    let dead = false;
    let raf = 0;
    const shown = pins.current;
    loadGl()
      .then(({ gl, style }) => {
        if (dead || !box.current) return;
        const small = box.current.clientWidth < 560;
        const m = new gl.Map({
          container: box.current,
          style: { ...nightStyle(style), projection: { type: "globe" } },
          center: [-28, 22],
          zoom: small ? 0.9 : 1.75,
          minZoom: 0.6,
          maxZoom: 5,
          attributionControl: { compact: true },
          scrollZoom: false, // a página continua rolando com o mouse em cima do globo
          // no celular, um dedo rola a página e dois giram o globo
          cooperativeGestures: small,
          locale: { "CooperativeGesturesHandler.MobileHelpText": "Use dois dedos para girar o globo" },
          dragRotate: false,
          pitchWithRotate: false,
        });
        map.current = m;
        m.on("load", () => {
          if (dead) return;
          for (const p of places) {
            const el = document.createElement("button");
            el.type = "button";
            el.className = "globe-pin";
            el.setAttribute("aria-label", `Hotéis em ${p.name}`);
            const img = document.createElement("img");
            img.src = photo(p.image, 96, 96);
            img.alt = "";
            const name = document.createElement("span");
            name.textContent = p.name;
            el.append(img, name);
            el.addEventListener("click", () => live.current(p));
            new gl.Marker({ element: el, anchor: "top", opacityWhenCovered: "0" }).setLngLat([p.lng, p.lat]).addTo(m);
            shown.set(p.id, el);
          }
          foldCredit(m);
          setState("ready");
          const stop = () => (spin.current = false);
          m.on("mousedown", stop);
          m.on("touchstart", stop);
          let last = 0;
          const turn = (t: number) => {
            raf = requestAnimationFrame(turn);
            const dt = Math.min(64, t - last);
            last = t;
            if (!spin.current || calm() || m.isMoving() || document.hidden) return;
            const c = m.getCenter();
            m.jumpTo({ center: [c.lng + dt * 0.0035, c.lat] });
          };
          raf = requestAnimationFrame(turn);
        });
      })
      .catch(() => !dead && setState("failed"));
    return () => {
      dead = true;
      cancelAnimationFrame(raf);
      shown.clear();
      map.current?.remove();
      map.current = null;
    };
  }, [places]);

  useEffect(() => {
    for (const [id, el] of pins.current) el.dataset.on = id === focus?.id ? "1" : "";
    const m = map.current;
    if (state !== "ready" || !m || !focus) return;
    spin.current = false;
    m.easeTo({ center: [focus.lng, focus.lat], zoom: focus.region === "Europa" ? 3.1 : 2.3, duration: calm() ? 0 : 1100 });
  }, [focus, state]);

  if (state === "failed") return null;
  return <div ref={box} className={`h-full w-full transition-opacity duration-700 ${state === "ready" ? "opacity-100" : "opacity-0"}`} role="region" aria-label="Globo com os destinos" />;
}
