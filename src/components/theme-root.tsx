import { themeCss, type ThemeInput } from "@/lib/theme";

/**
 * Aplica o tema da agência no documento inteiro (`:root`), e não só no elemento do layout. Precisa ser
 * assim porque os tokens `--color-*` são calculados no `:root` (sombras, degradês, quadriculado) e porque
 * calendário, carrinho e janelas abrem por portal no body. Sai junto com o layout ao trocar de área.
 */
export function ThemeRoot({ theme }: { theme: ThemeInput }) {
  // conteúdo seguro: cores validadas por resolveTheme (#RRGGBB) e fonte de uma lista fixa
  return <style dangerouslySetInnerHTML={{ __html: themeCss(theme) }} />;
}
