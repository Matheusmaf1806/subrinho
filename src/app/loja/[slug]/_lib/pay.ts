/** O preço que a loja mostra: o do Pix só quando dá para pagar no Pix; senão, o total do cartão (o que será cobrado). */
import "server-only";
import { paymentProvider } from "@/server/payments/provider";

export const pixOn = () => paymentProvider().pixAvailable;
export const shown = <T,>(p: { pix: T; installment: T }): T => (pixOn() ? p.pix : p.installment);
