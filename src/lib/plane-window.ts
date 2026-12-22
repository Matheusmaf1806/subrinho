/** Medidas da janela do avião (desenho de 1600 × 1000), usadas na página do orçamento e na prévia do link. */
export const WINDOW = { x: 800, y: 500, w: 330, h: 500, r: 150, gap: 560 };

/** Contorno arredondado da janela centrada em `x`; `grow` afasta o traço para desenhar a moldura. */
export function windowPath(x = WINDOW.x, grow = 0, y = WINDOW.y): string {
  const [w, h, r] = [WINDOW.w + grow * 2, WINDOW.h + grow * 2, WINDOW.r + grow];
  const [l, t] = [x - w / 2, y - h / 2];
  return `M${l + r} ${t}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1-${r} ${r}h-${w - 2 * r}a${r} ${r} 0 0 1-${r}-${r}v-${h - 2 * r}a${r} ${r} 0 0 1 ${r}-${r}z`;
}
