import { fit, photo } from "@/lib/images";
import { redirect } from "next/navigation";
import { getStore, safeNext, storeBase, storeBrand, viewerFor } from "../_lib/store";
import { CustomerAuth } from "../_components/auth-forms";
import { agencyLoginAction, customerLoginAction, customerRegisterAction } from "../actions";

export const metadata = { title: "Entrar", robots: { index: false, follow: false } };

export default async function LoginPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ next?: string; modo?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const store = await getStore(slug);
  const viewer = await viewerFor(store);
  const next = await safeNext(store, sp.next);
  if (viewer) redirect(next);
  const sb = await storeBase(store);
  const brand = storeBrand(store, sb);
  return (
    <main className="mx-auto grid max-w-[1440px] gap-3 px-3 pt-3 sm:px-4 lg:grid-cols-2">
      <div className="flex flex-col justify-center px-3 py-10 sm:px-10 lg:py-16">
        <h1 className="display text-[clamp(2.75rem,5vw,4.75rem)] text-ink">Entre na {store.name}.</h1>
        <p className="mt-4 max-w-md text-[17px] text-muted">Acompanhe seus pedidos e finalize compras mais rápido.</p>
        <div className="mt-10 max-w-lg">
          <CustomerAuth
            login={customerLoginAction.bind(null, slug)}
            register={customerRegisterAction.bind(null, slug)}
            agency={agencyLoginAction.bind(null, slug)}
            next={next}
            initial={sp.modo === "agencia" ? "agency" : "login"}
            forgotHref={`${sb}/esqueci-senha`}
          />
        </div>
      </div>
      <div className="relative hidden min-h-[720px] overflow-hidden rounded-card bg-accent lg:block">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img {...fit(store.heroImageUrl || photo("infinityPool", 1000, 1300), "(max-width: 1023px) 1px, 700px")} alt="" className="absolute inset-0 h-full w-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 p-12 text-white">
          <p className="display text-[clamp(3rem,5vw,5rem)]">
            {brand.heroLines.map((l, i) => (
              <span key={i} className="block">
                {l}
              </span>
            ))}
          </p>
        </div>
      </div>
    </main>
  );
}
