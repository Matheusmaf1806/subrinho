/**
 * Decide se um clique em link vai trocar de página dentro da loja (para dar sinal imediato e ter plano B).
 * Sem DOM: recebe só o que importa do evento e do link, para poder ser testado.
 */
export type ClickInfo = { button: number; meta: boolean; ctrl: boolean; shift: boolean; alt: boolean };
export type LinkInfo = { href: string; target?: string | null; download?: boolean };

/** Endereço de destino quando o clique troca de página nesta mesma aba; null quando não troca. */
export function navTarget(click: ClickInfo, link: LinkInfo, current: string): URL | null {
  if (click.button !== 0 || click.meta || click.ctrl || click.shift || click.alt) return null;
  if (link.download || (link.target && link.target !== "_self")) return null;
  let to: URL;
  let from: URL;
  try {
    from = new URL(current);
    to = new URL(link.href, from);
  } catch {
    return null;
  }
  if (to.origin !== from.origin || !/^https?:$/.test(to.protocol)) return null;
  // âncora na mesma página ou link para a página em que já está
  if (to.pathname === from.pathname && to.search === from.search) return null;
  return to;
}

/** Quanto esperar pela troca antes de abrir a página do jeito tradicional. */
export function patience(to: URL, current: string): number {
  // só filtro/data mudou: a página espera o fornecedor responder antes de trocar
  return to.pathname === new URL(current).pathname ? 20_000 : 4_000;
}
