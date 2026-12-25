import { NextResponse, type NextRequest } from "next/server";
import { waContext } from "@/server/whatsapp/access";
import { FB_CALLBACK_PATH, FB_STATE_COOKIE, FB_STATE_TTL_S, facebookLoginConfig, loginDialogUrl, startLogin } from "@/server/whatsapp/facebook-login";

export const dynamic = "force-dynamic";

const baseUrl = (req: NextRequest) => (process.env.APP_URL || `${req.headers.get("x-forwarded-proto") ?? "http"}://${req.headers.get("host")}`).replace(/\/+$/, "");

/** Botão "Entrar com o Facebook": manda o gerente da agência para a janela de login da Meta. */
export async function GET(req: NextRequest) {
  const base = baseUrl(req);
  let ctx;
  try {
    ctx = await waContext({ admin: true });
  } catch {
    return NextResponse.redirect(`${base}/afiliado/login`);
  }
  const cfg = facebookLoginConfig();
  if (!cfg)
    return NextResponse.redirect(
      `${base}/afiliado/whatsapp/captacao?facebook=erro&motivo=${encodeURIComponent("O login com o Facebook ainda não está configurado no servidor. Use o token por enquanto.")}`,
    );
  const { state, cookie } = startLogin({
    affiliateId: ctx.affiliateId,
    userId: ctx.userId,
  });
  const res = NextResponse.redirect(loginDialogUrl(cfg, base, state));
  res.cookies.set(FB_STATE_COOKIE, cookie, {
    httpOnly: true,
    secure: base.startsWith("https://"),
    sameSite: "lax",
    path: FB_CALLBACK_PATH,
    maxAge: FB_STATE_TTL_S,
  });
  return res;
}
