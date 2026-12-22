"use server";

/** Ações do cliente no orçamento (link público): contar o acesso e abrir o checkout. */
import { redirect } from "next/navigation";
import { db } from "@/server/db";
import { PricingError } from "@/server/pricing/engine";
import { checkoutQuote, getQuote, QuoteError, recordQuoteView } from "@/server/quotes/service";
import { currentAffiliateUser } from "@/server/auth/session";
import { getStore, revalidateStore, setCurrentCartToken, storePath, viewerFor } from "../../_lib/store";

export async function trackQuoteViewAction(slug: string, token: string): Promise<void> {
  const store = await getStore(slug);
  const [viewer, panel] = await Promise.all([viewerFor(store), currentAffiliateUser()]);
  // a própria agência conferindo não conta como abertura do cliente
  if (viewer?.kind === "AFFILIATE" || panel?.affiliate.id === store.id) return;
  const quote = await getQuote(db, store.id, { token: String(token) });
  if (quote) await recordQuoteView(db, quote);
}

export async function payQuoteAction(slug: string, token: string, input: { selected: string[]; expectedPix: string; version: number }): Promise<{ error?: string; review?: string }> {
  const store = await getStore(slug);
  const quote = await getQuote(db, store.id, { token: String(token) });
  if (!quote) return { error: "Orçamento não encontrado" };
  let path: string;
  try {
    const r = await checkoutQuote(db, quote, {
      selected: (Array.isArray(input?.selected) ? input.selected : []).filter((x) => typeof x === "string").slice(0, 60),
      expectedPix: String(input?.expectedPix ?? ""),
      version: Number(input?.version),
    });
    if ("review" in r) {
      revalidateStore(store, `/orcamento/${quote.token}`);
      return { review: r.review };
    }
    await setCurrentCartToken(store, r.cart.token);
    path = await storePath(store, `/checkout/${r.cart.token}`);
  } catch (e) {
    if (e instanceof QuoteError || e instanceof PricingError) {
      revalidateStore(store, `/orcamento/${quote.token}`);
      return { error: e.message };
    }
    throw e;
  }
  redirect(path);
}
