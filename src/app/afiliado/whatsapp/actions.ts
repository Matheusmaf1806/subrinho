"use server";

import { cookies } from "next/headers";
import { requireAffiliateUser } from "@/server/auth/session";
import { WA_LAYOUT_COOKIE } from "./_lib/layout";

/** Tela cheia (sem o menu do Subrinho) ou dentro do painel. Fica salvo neste navegador. */
export async function setWhatsappFullscreen(full: boolean) {
  await requireAffiliateUser();
  (await cookies()).set(WA_LAYOUT_COOKIE, full ? "full" : "panel", {
    path: "/afiliado",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
  });
}
