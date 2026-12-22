/**
 * Ir para uma parte do orçamento. Perto, a página desliza; longe, troca de cena na hora (deslizar por cima
 * da abertura, do globo e do filme cansaria). O endereço ganha #parte: o "voltar" do navegador funciona.
 */
export const START = "viagem";

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

let stop = () => {};

/** Desliza a página (ou a fita `rail`, na horizontal) até o ponto. A rolagem suave do navegador espera fotos novas e chega a demorar 1 s para sair do lugar. */
export function glideTo(to: number, { time, rail }: { time?: number; rail?: HTMLElement } = {}) {
  stop();
  const put = (v: number) => (rail ? rail.scrollTo({ left: v, behavior: "instant" }) : window.scrollTo({ top: v, behavior: "instant" }));
  if (calm()) return put(to);
  const from = rail ? rail.scrollLeft : window.scrollY;
  const t0 = performance.now();
  const ms = time ?? Math.min(700, 320 + Math.abs(to - from) * 0.3);
  let frame = 0;
  // o dedo, a roda e o teclado mandam mais
  const hands = ["wheel", "touchstart", "keydown"] as const;
  stop = () => {
    cancelAnimationFrame(frame);
    hands.forEach((h) => window.removeEventListener(h, stop));
    rail?.style.removeProperty("scroll-snap-type");
  };
  hands.forEach((h) => window.addEventListener(h, stop, { passive: true }));
  // o encaixe automático dos cartões brigaria com o movimento
  rail?.style.setProperty("scroll-snap-type", "none");
  const run = (now: number) => {
    const k = Math.min(1, Math.max(0, (now - t0) / ms));
    put(from + (to - from) * (1 - (1 - k) ** 3));
    if (k < 1) frame = requestAnimationFrame(run);
    else stop();
  };
  frame = requestAnimationFrame(run);
}

/** `scene`: o que aparece aos poucos quando o salto é longo. */
export function scrollToY(top: number, scene?: Element | null) {
  const far = Math.abs(top - window.scrollY) > window.innerHeight * 1.6;
  if (!far) return glideTo(top);
  stop();
  window.scrollTo({ top, behavior: "instant" });
  if (!calm()) scene?.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: 280, easing: "ease-out" });
}

/** Onde a página precisa parar para a parte aparecer inteira abaixo do topo. */
const topOf = (el: Element) => Math.max(0, el.getBoundingClientRect().top + window.scrollY - (Number.parseFloat(getComputedStyle(el).scrollMarginTop) || 0));

export function jumpTo(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  if (location.hash !== `#${id}`) history.pushState(null, "", `#${id}`);
  // sem sair do lugar (parte vizinha) não haveria aviso para o menu
  window.dispatchEvent(new Event("scroll"));
  scrollToY(topOf(el), el.childElementCount ? el : el.nextElementSibling);
  // quem usa teclado ou leitor de tela continua a partir dali
  el.focus({ preventScroll: true });
}

/** Volta à abertura e tira a #parte do endereço. */
export function jumpToStart() {
  if (location.hash) history.pushState(null, "", location.pathname + location.search);
  scrollToY(0, document.querySelector("[data-opening]"));
}
