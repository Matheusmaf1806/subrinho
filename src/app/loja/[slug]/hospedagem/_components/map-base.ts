/** MapLibre + OpenFreeMap (mapa aberto, sem chave e com uso comercial liberado), carregado só quando o mapa aparece. */
import type { Map as MapGl, StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

const STYLE = "https://tiles.openfreemap.org/styles/positron";

export type Gl = typeof import("maplibre-gl");

export async function loadGl(): Promise<{ gl: Gl; style: StyleSpecification }> {
  const [gl, res] = await Promise.all([import("maplibre-gl"), fetch(STYLE)]);
  if (!res.ok) throw new Error("mapa indisponível");
  const style = (await res.json()) as StyleSpecification;
  // nomes dos lugares em português quando existir
  for (const l of style.layers) {
    if (l.type !== "symbol" || !l.layout?.["text-field"]) continue;
    if (JSON.stringify(l.layout["text-field"]).includes("name")) l.layout["text-field"] = ["coalesce", ["get", "name:pt"], ["get", "name:latin"], ["get", "name"]];
  }
  return { gl: ("default" in gl && (gl as { default?: Gl }).default?.Map ? (gl as { default: Gl }).default : gl) as Gl, style };
}

/** Versão noturna e limpa do mapa para o globo: só terra, mar, fronteiras e nomes de países. */
export function nightStyle(style: StyleSpecification): StyleSpecification {
  const layers: StyleSpecification["layers"] = [];
  for (const l of style.layers) {
    const src = "source-layer" in l ? l["source-layer"] : undefined;
    if (l.type === "background") layers.push({ ...l, paint: { "background-color": "#3a3a40" } });
    else if (l.type === "fill" && src === "water") layers.push({ ...l, paint: { "fill-color": "#17171a" } });
    else if (l.type === "line" && src === "boundary") layers.push({ ...l, paint: { "line-color": "#5a5a62", "line-width": 0.7 } });
  }
  return { ...style, layers };
}

/** O crédito do mapa abre inteiro e recolhe para o "i" depois de alguns segundos. */
export function foldCredit(m: MapGl) {
  setTimeout(() => m.getContainer().querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show"), 5000);
}

/** Cor da agência para as camadas do mapa (o canvas não entende variável de CSS). */
export function themeColor(el: Element, name: string, fallback: string): string {
  const probe = document.createElement("span");
  probe.style.color = `var(${name}, ${fallback})`;
  el.appendChild(probe);
  const c = getComputedStyle(probe).color;
  probe.remove();
  return /^rgb/.test(c) ? c : fallback;
}

export const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
export type { MapGl };
