/** Cor da agência para desenhar sobre fundo escuro (canvas); se for escura demais para aparecer, branco. */
export function visibleAccent(el: Element): string {
  const color = getComputedStyle(el).getPropertyValue("--color-accent").trim() || "#fff";
  const c = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });
  if (!c) return "#fff";
  c.fillStyle = color;
  c.fillRect(0, 0, 1, 1);
  const [r, g, b] = c.getImageData(0, 0, 1, 1).data;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 48 ? "#fff" : `rgb(${r} ${g} ${b})`;
}
