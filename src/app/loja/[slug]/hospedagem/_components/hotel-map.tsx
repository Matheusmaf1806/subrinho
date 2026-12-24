"use client";

/**
 * Mapa dos hotéis: cada hotel é um ponto e os que cabem na tela mostram o preço por noite. Aproximar abre
 * mais preços. Mover o mapa avisa a lista (onMove) para ela mostrar só o que está à vista.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { GeoJSONSource, Marker } from "maplibre-gl";
import { MapPinOff } from "lucide-react";
import type { Box, HotelVM } from "@/lib/hotel-filters";
import type { Landmark } from "@/lib/hotel-places";
import { calm, foldCredit, loadGl, themeColor, type Gl, type MapGl } from "./map-base";

const MAX_PRICES = 60;
const money = (n: number) => `R$ ${Math.round(n).toLocaleString("pt-BR")}`;

type Props = {
  hotels: HotelVM[];
  landmarks: Landmark[];
  near: Landmark | null;
  active: string | null;
  hover: string | null;
  box: Box | null;
  /** Muda quando é para enquadrar `box` de novo. */
  fit: number;
  onActive: (ref: string | null) => void;
  onMove: (b: Box) => void;
};

export function HotelMap(props: Props) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MapGl | null>(null);
  const gl = useRef<Gl | null>(null);
  const pills = useRef(new Map<string, { marker: Marker; el: HTMLButtonElement }>());
  const live = useRef(props);
  live.current = props;
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  /** Decide quais preços cabem sem se encostar (os primeiros da ordem escolhida têm preferência). */
  const layout = useCallback(() => {
    const m = map.current;
    if (!m || !gl.current) return;
    const { hotels, active, hover } = live.current;
    const size = m.getContainer().getBoundingClientRect();
    const first = hotels.filter((h) => h.ref === active || h.ref === hover);
    const placed: { x: number; y: number; w: number }[] = [];
    const keep = new Set<string>();
    for (const h of [...first, ...hotels]) {
      if (!h.geo || keep.has(h.ref)) continue;
      if (keep.size >= MAX_PRICES) break;
      const p = m.project([h.geo.lng, h.geo.lat]);
      if (p.x < -40 || p.y < -20 || p.x > size.width + 40 || p.y > size.height + 20) continue;
      const w = money(h.night).length * 7.6 + 26;
      const lead = h.ref === active || h.ref === hover;
      if (!lead && placed.some((q) => Math.abs(q.x - p.x) < (q.w + w) / 2 + 4 && Math.abs(q.y - p.y) < 36)) continue;
      placed.push({ x: p.x, y: p.y, w });
      keep.add(h.ref);
      let item = pills.current.get(h.ref);
      if (!item) {
        const el = document.createElement("button");
        el.type = "button";
        el.className = "map-pill";
        el.addEventListener("click", (e) => {
          e.stopPropagation();
          live.current.onActive(h.ref);
        });
        const marker = new gl.current.Marker({ element: el, anchor: "bottom" }).setLngLat([h.geo.lng, h.geo.lat]).addTo(m);
        item = { marker, el };
        pills.current.set(h.ref, item);
      }
      item.el.textContent = money(h.night);
      item.el.setAttribute("aria-label", `${h.title}, ${money(h.night)} por noite`);
      item.el.dataset.on = h.ref === active ? "active" : h.ref === hover ? "hover" : "";
      item.el.style.zIndex = lead ? "5" : "1";
    }
    for (const [ref, item] of pills.current)
      if (!keep.has(ref)) {
        item.marker.remove();
        pills.current.delete(ref);
      }
  }, []);

  useEffect(() => {
    let dead = false;
    const shown = pills.current;
    loadGl()
      .then(({ gl: lib, style }) => {
        if (dead || !box.current) return;
        gl.current = lib;
        const b = live.current.box;
        const m = new lib.Map({
          container: box.current,
          style,
          attributionControl: { compact: true },
          dragRotate: false,
          pitchWithRotate: false,
          minZoom: 2,
          ...(b ? { bounds: [b.west, b.south, b.east, b.north] as [number, number, number, number], fitBoundsOptions: { padding: 70, maxZoom: 14 } } : {}),
        });
        map.current = m;
        m.touchZoomRotate.disableRotation();
        m.addControl(new lib.NavigationControl({ showCompass: false }), "top-right");
        const bounds = () => {
          const v = m.getBounds();
          live.current.onMove({ west: v.getWest(), south: v.getSouth(), east: v.getEast(), north: v.getNorth() });
        };
        m.on("load", () => {
          if (dead) return;
          const accent = themeColor(box.current!, "--color-ink", "#0a0a0b");
          m.addSource("hotels", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
          m.addLayer({ id: "hotels", type: "circle", source: "hotels", paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 8, 3, 13, 6], "circle-color": accent, "circle-opacity": 0.75, "circle-stroke-width": 1.5, "circle-stroke-color": "#fff" } });
          m.on("click", "hotels", (e) => {
            const ref = e.features?.[0]?.properties?.ref as string | undefined;
            if (ref) live.current.onActive(ref);
          });
          m.on("mouseenter", "hotels", () => (m.getCanvas().style.cursor = "pointer"));
          m.on("mouseleave", "hotels", () => (m.getCanvas().style.cursor = ""));
          m.on("click", (e) => {
            if (!m.queryRenderedFeatures(e.point, { layers: ["hotels"] }).length) live.current.onActive(null);
          });
          m.on("moveend", () => {
            layout();
            bounds();
          });
          foldCredit(m);
          setReady(true);
          bounds();
        });
      })
      .catch(() => !dead && setFailed(true));
    return () => {
      dead = true;
      shown.clear();
      map.current?.remove();
      map.current = null;
    };
  }, [layout]);

  // pontos e preços acompanham os filtros
  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    (m.getSource("hotels") as GeoJSONSource | undefined)?.setData({
      type: "FeatureCollection",
      features: props.hotels.flatMap((h) => (h.geo ? [{ type: "Feature" as const, geometry: { type: "Point" as const, coordinates: [h.geo.lng, h.geo.lat] }, properties: { ref: h.ref } }] : [])),
    });
    // preço de um hotel que mudou de lugar na ordem: recalcula do zero
    layout();
  }, [ready, props.hotels, props.hover, layout]);

  // hotel escolhido na lista ou no mapa: traz para a tela se estiver fora
  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    layout();
    const h = live.current.hotels.find((x) => x.ref === props.active);
    if (h?.geo && !m.getBounds().contains([h.geo.lng, h.geo.lat])) m.easeTo({ center: [h.geo.lng, h.geo.lat], duration: calm() ? 0 : 600 });
  }, [ready, props.active, layout]);

  useEffect(() => {
    const m = map.current;
    const b = live.current.box;
    if (!ready || !m || !b || !props.fit) return;
    m.fitBounds([b.west, b.south, b.east, b.north], { padding: 70, maxZoom: 14, duration: calm() ? 0 : 800 });
  }, [ready, props.fit]);

  // pontos de referência (o escolhido em destaque)
  useEffect(() => {
    const m = map.current;
    const lib = gl.current;
    if (!ready || !m || !lib) return;
    const list = props.landmarks.map((l) => {
      const el = document.createElement("div");
      el.className = "map-place";
      el.dataset.on = l.id === props.near?.id ? "1" : "";
      el.textContent = l.name;
      return new lib.Marker({ element: el, anchor: "top" }).setLngLat([l.lng, l.lat]).addTo(m);
    });
    return () => list.forEach((x) => x.remove());
  }, [ready, props.landmarks, props.near]);

  useEffect(() => {
    const m = map.current;
    if (ready && m && props.near) m.easeTo({ center: [props.near.lng, props.near.lat], zoom: Math.max(m.getZoom(), 12), duration: calm() ? 0 : 900 });
  }, [ready, props.near]);

  if (failed)
    return (
      <div className="grid h-full place-items-center bg-surface p-8 text-center text-muted">
        <div>
          <MapPinOff className="mx-auto h-8 w-8" aria-hidden />
          <p className="mt-3 text-[15px] font-semibold text-ink">O mapa não abriu neste navegador.</p>
          <p className="mt-1 text-[14px]">Use a lista: o &quot;Perto de&quot; dos filtros mostra as distâncias.</p>
        </div>
      </div>
    );
  return (
    <div className="relative h-full w-full bg-surface">
      <div ref={box} className="h-full w-full" role="region" aria-label="Mapa dos hotéis" />
      {!ready && <div aria-hidden className="skeleton absolute inset-0 bg-surface-2" />}
    </div>
  );
}
