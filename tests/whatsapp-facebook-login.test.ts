/**
 * "Entrar com o Facebook" na Captação: endereço da janela da Meta, proteção do "state", token guardado
 * cifrado e preso a quem entrou, e a troca do código até o token da página (Meta simulada, sem banco).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createLeadSimulator } from "../scripts/meta-sim/leads";

const BASE = "https://painel.test";
const ana = { affiliateId: "aff-1", userId: "user-ana" };

describe("Entrar com o Facebook (formulários da Meta)", () => {
  const sim = createLeadSimulator();
  const realFetch = globalThis.fetch;
  const saved = { ...process.env };
  let F: typeof import("@/server/whatsapp/facebook-login");
  let G: typeof import("@/server/whatsapp/lead-graph");

  beforeAll(async () => {
    process.env.WHATSAPP_GRAPH_BASE = "http://meta.sim";
    process.env.CRON_SECRET ??= "test-cron-secret";
    delete process.env.META_LOGIN_DIALOG_BASE;
    globalThis.fetch = (async (i: RequestInfo | URL, init?: RequestInit) => {
      const u = i instanceof Request ? i.url : String(i);
      return u.startsWith("http://meta.sim") ? (await sim.handle(new Request(u, init)))! : realFetch(i, init);
    }) as typeof fetch;
    [F, G] = await Promise.all([import("@/server/whatsapp/facebook-login"), import("@/server/whatsapp/lead-graph")]);
  });
  afterAll(() => {
    globalThis.fetch = realFetch;
    process.env = saved;
  });

  const useApp = (configId?: string) => {
    process.env.META_LEADS_APP_ID = sim.config.appId;
    process.env.META_LEADS_APP_SECRET = sim.config.secret;
    if (configId) process.env.META_LEADS_LOGIN_CONFIG_ID = configId;
    else delete process.env.META_LEADS_LOGIN_CONFIG_ID;
    return F.facebookLoginConfig()!;
  };

  it("só liga com app e chave secreta válidos no servidor", () => {
    delete process.env.META_LEADS_APP_ID;
    delete process.env.META_LEADS_APP_SECRET;
    expect(F.facebookLoginConfig()).toBeNull();
    process.env.META_LEADS_APP_ID = sim.config.appId;
    process.env.META_LEADS_APP_SECRET = "curta";
    expect(F.facebookLoginConfig()).toBeNull();
    expect(useApp()).toEqual({ appId: sim.config.appId, secret: sim.config.secret, configId: null });
  });

  it("janela da Meta: permissões dos leads no login clássico, config_id no Login para Empresas", () => {
    const classic = new URL(F.loginDialogUrl(useApp(), BASE, "abc"));
    expect(classic.origin).toBe("https://www.facebook.com");
    expect(classic.pathname).toMatch(/^\/v\d+\.\d\/dialog\/oauth$/);
    expect(classic.searchParams.get("redirect_uri")).toBe(`${BASE}/api/afiliado/whatsapp/facebook/retorno`);
    expect(classic.searchParams.get("state")).toBe("abc");
    expect(classic.searchParams.get("scope")!.split(",")).toEqual(expect.arrayContaining(["leads_retrieval", "pages_show_list", "pages_manage_metadata", "pages_read_engagement", "pages_manage_ads"]));
    expect(classic.searchParams.has("client_secret")).toBe(false);
    const business = new URL(F.loginDialogUrl(useApp("123456"), BASE, "abc"));
    expect(business.searchParams.get("config_id")).toBe("123456");
    expect(business.searchParams.has("scope")).toBe(false);
  });

  it("o retorno só vale para quem começou o login, uma vez e por pouco tempo", () => {
    const { state, cookie } = F.startLogin(ana);
    expect(() => F.checkState(cookie, state, ana)).not.toThrow();
    expect(() => F.checkState(cookie, "outro", ana)).toThrow(/expirou/);
    expect(() => F.checkState(cookie, null, ana)).toThrow();
    expect(() => F.checkState(cookie, state, { ...ana, userId: "user-bruno" })).toThrow();
    expect(() => F.checkState(cookie, state, { ...ana, affiliateId: "aff-2" })).toThrow();
    expect(() => F.checkState(undefined, state, ana)).toThrow();
    expect(() => F.checkState(`${cookie.slice(0, -4)}AAAA`, state, ana)).toThrow();
    expect(() => F.checkState(cookie, state, ana, Date.now() + 11 * 60_000)).toThrow();
  });

  it("token do login fica cifrado no cookie e preso à agência e à pessoa", () => {
    const sealed = F.sealLogin(sim.config.shortToken, ana);
    expect(sealed).not.toContain("SIMUSER");
    expect(F.openLogin(sealed, ana)).toBe(sim.config.shortToken);
    expect(() => F.openLogin(sealed, { ...ana, userId: "user-bruno" })).toThrow(/expirou/);
    expect(() => F.openLogin(sealed, { ...ana, affiliateId: "aff-2" })).toThrow();
    expect(() => F.openLogin(sealed, ana, Date.now() + 16 * 60_000)).toThrow();
    expect(() => F.openLogin(undefined, ana)).toThrow();
  });

  it("troca o código pelo token; código repetido ou endereço errado viram mensagem clara", async () => {
    const cfg = useApp();
    const code = sim.authorize(F.callbackUrl(BASE));
    expect(await F.exchangeCode(cfg, code, BASE)).toBe(sim.config.shortToken);
    await expect(F.exchangeCode(cfg, code, BASE)).rejects.toThrow(/expirou/);
    const other = sim.authorize("https://outro.test/retorno");
    await expect(F.exchangeCode(cfg, other, BASE)).rejects.toThrow(/endereço de retorno/);
    await expect(F.exchangeCode(cfg, "", BASE)).rejects.toThrow(/código/);
  });

  it("do token curto do login sai o token da página que não vence", async () => {
    const info = await G.inspectToken(sim.config.shortToken, sim.config.secret);
    expect(info.pages).toEqual([{ id: sim.config.pageId, name: "Arcanu (simulada)", token: sim.config.pageToken }]);
    expect(info.missing).toEqual([]);
    expect(info.tokenExpiresAt).toBeNull();
    expect(sim.calls).toContain("GET oauth/access_token");
  });

  it("cancelar na Meta não conecta nada", () => {
    expect(F.loginErrorText("access_denied", "user_denied")).toBe("Login cancelado. Nada foi conectado.");
    expect(F.loginErrorText("server_error", null)).toMatch(/Tente de novo/);
  });
});
