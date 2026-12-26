import type { Metadata } from "next";
import { connection } from "next/server";
import { db } from "@/server/db";
import { getCompanyInfo } from "@/server/settings";
import { platformPrivacyPolicy } from "@/lib/legal";
import { LegalPage } from "../loja/[slug]/_components/legal-page";

/** Privacidade da plataforma (é o endereço informado no app da Meta, junto com /privacidade#exclusao). */
export const metadata: Metadata = {
  title: "Política de privacidade",
  description: "Quais dados a Subrinho trata nos painéis, no WhatsApp e na conexão com o Facebook, para quê e como pedir a exclusão.",
};

export default async function Page() {
  await connection(); // dados da empresa vêm do banco a cada visita, não no build
  const company = await getCompanyInfo(db);
  return (
    <div className="min-h-screen bg-white">
      <LegalPage doc={platformPrivacyPolicy(company)} />
    </div>
  );
}
