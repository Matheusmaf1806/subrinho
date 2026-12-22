/**
 * Gera o par de chaves VAPID das notificações push do app instalável.
 *   npx tsx scripts/vapid-keys.ts
 * Coloque as duas linhas no .env (a privada nunca vai para o navegador).
 */
import { generateVapidKeys } from "../src/server/whatsapp/webpush";

const k = generateVapidKeys();
console.log(`WHATSAPP_VAPID_PUBLIC_KEY=${k.publicKey}`);
console.log(`WHATSAPP_VAPID_PRIVATE_KEY=${k.privateKey}`);
console.log("WHATSAPP_VAPID_SUBJECT=mailto:suporte@sua-agencia.com.br");
