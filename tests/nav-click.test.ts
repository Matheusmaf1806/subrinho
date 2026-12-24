/** Clique em link da loja: quando dar sinal de carregamento e quando não se meter. */
import { describe, expect, it } from "vitest";
import { navTarget, patience } from "@/lib/nav-click";

const click = { button: 0, meta: false, ctrl: false, shift: false, alt: false };
const here = "https://loja.com/loja/x/casas?checkin=2027-02-07";

describe("navTarget", () => {
  it("clique comum em outra página", () => {
    expect(navTarget(click, { href: "/loja/x/casas/c1-1" }, here)?.pathname).toBe("/loja/x/casas/c1-1");
    expect(navTarget(click, { href: "?checkin=2027-03-01" }, here)?.search).toBe("?checkin=2027-03-01");
  });
  it("nova aba, download, outro site, âncora e a própria página ficam de fora", () => {
    expect(navTarget({ ...click, meta: true }, { href: "/a" }, here)).toBeNull();
    expect(navTarget({ ...click, ctrl: true }, { href: "/a" }, here)).toBeNull();
    expect(navTarget({ ...click, button: 1 }, { href: "/a" }, here)).toBeNull();
    expect(navTarget(click, { href: "/a", target: "_blank" }, here)).toBeNull();
    expect(navTarget(click, { href: "/a", download: true }, here)).toBeNull();
    expect(navTarget(click, { href: "https://wa.me/55" }, here)).toBeNull();
    expect(navTarget(click, { href: "mailto:a@b.c" }, here)).toBeNull();
    expect(navTarget(click, { href: `${here}#reservar` }, here)).toBeNull();
    expect(navTarget(click, { href: here }, here)).toBeNull();
  });
  it("espera mais quando só mudou o filtro (o fornecedor responde antes da troca)", () => {
    expect(patience(new URL("https://loja.com/loja/x/hospedagem"), here)).toBeLessThan(patience(new URL("https://loja.com/loja/x/casas?a=1"), here));
  });
});
