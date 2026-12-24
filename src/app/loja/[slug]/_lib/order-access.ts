/**
 * Quem compra sem entrar na conta acompanha o pedido por uma chave guardada em cookie httpOnly: ela não
 * aparece no endereço (nem no que o pixel da agência envia). O link do e-mail (?k=) continua valendo.
 */
import { cookies } from "next/headers";
import { orderAccessKey, validOrderAccessKey } from "@/server/order-access";

const COOKIE = "sb_pedidos";
const KEEP = 8;

export async function rememberOrder(orderId: string) {
  const jar = await cookies();
  const old = (jar.get(COOKIE)?.value ?? "").split(",").filter((v) => v && !v.startsWith(`${orderId}.`));
  jar.set(COOKIE, [`${orderId}.${orderAccessKey(orderId)}`, ...old].slice(0, KEEP).join(","), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 60,
  });
}

/** Chave válida deste pedido: a do link (?k=) ou a do cookie de quem acabou de comprar. */
export async function orderKeyFor(orderId: string, linkKey?: string | null): Promise<string | null> {
  if (validOrderAccessKey(orderId, linkKey)) return linkKey!;
  const saved = (await cookies()).get(COOKIE)?.value.split(",").find((v) => v.startsWith(`${orderId}.`))?.slice(orderId.length + 1);
  return validOrderAccessKey(orderId, saved) ? saved! : null;
}

/** "Sair" neste aparelho também esquece os pedidos feitos sem conta. */
export async function forgetOrders() {
  (await cookies()).delete(COOKIE);
}
