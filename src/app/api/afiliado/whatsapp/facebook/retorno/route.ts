import { NextResponse, type NextRequest } from "next/server";
import { waContext } from "@/server/whatsapp/access";
import {
  FB_CALLBACK_PATH,
  FB_COOKIE_PATH,
  FB_LOGIN_COOKIE,
  FB_LOGIN_TTL_S,
  FB_STATE_COOKIE,
  checkState,
  exchangeCode,
  facebookLoginConfig,
  loginErrorText,
  sealLogin,
} from "@/server/whatsapp/facebook-login";
import { WaError } from "@/server/whatsapp/store";

export const dynamic = "force-dynamic";

const baseUrl = (req: NextRequest) => (process.env.APP_URL || `${req.headers.get("x-forwarded-proto") ?? "http"}://${req.headers.get("host")}`).replace(/\/+$/, "");

/** Volta da janela da Meta: confere o "state", troca o código pelo token e leva de volta à Captação. */
export async function GET(req: NextRequest) {
  const base = baseUrl(req);
  const secure = base.startsWith("https://");
  const p = req.nextUrl.searchParams;
  const back = (q: string) => {
    const res = NextResponse.redirect(`${base}/afiliado/whatsapp/captacao?${q}`);
    // o "state" só vale uma vez
    res.cookies.set(FB_STATE_COOKIE, "", {
      httpOnly: true,
      secure,
      sameSite: "lax",
      path: FB_CALLBACK_PATH,
      maxAge: 0,
    });
    return res;
  };
  const fail = (text: string) => back(`facebook=erro&motivo=${encodeURIComponent(text)}`);

  let ctx;
  try {
    ctx = await waContext({ admin: true });
  } catch {
    return NextResponse.redirect(`${base}/afiliado/login`);
  }
  const cfg = facebookLoginConfig();
  if (!cfg) return fail("O login com o Facebook ainda não está configurado no servidor.");
  try {
    checkState(req.cookies.get(FB_STATE_COOKIE)?.value, p.get("state"), {
      affiliateId: ctx.affiliateId,
      userId: ctx.userId,
    });
    if (p.get("error") || !p.get("code")) return fail(loginErrorText(p.get("error"), p.get("error_reason")));
    const token = await exchangeCode(cfg, p.get("code")!, base);
    const res = back("facebook=ok");
    res.cookies.set(FB_LOGIN_COOKIE, sealLogin(token, { affiliateId: ctx.affiliateId, userId: ctx.userId }), {
      httpOnly: true,
      secure,
      sameSite: "lax",
      path: FB_COOKIE_PATH,
      maxAge: FB_LOGIN_TTL_S,
    });
    return res;
  } catch (e) {
    return fail(e instanceof WaError ? e.message : "Não foi possível concluir o login com o Facebook. Tente de novo.");
  }
}
