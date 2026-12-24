/** "Ver como cliente": a agência confere a loja sem comissão nem modo ADMIN. Vale só neste navegador. */
import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";

const COOKIE = "sb_visao_cliente";

export const clientView = cache(async (): Promise<boolean> => (await cookies()).get(COOKIE)?.value === "1");

export async function setClientView(on: boolean) {
  const jar = await cookies();
  if (on) jar.set(COOKIE, "1", { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 12 });
  else jar.delete(COOKIE);
}
