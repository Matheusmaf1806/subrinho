import { ListingSkeleton } from "../_components/skeletons";

/** Enquanto os fornecedores respondem (2 a 15 s em destinos grandes). */
export default function Loading() {
  return <ListingSkeleton eyebrow="Hospedagem" title="Buscando os melhores hotéis…" text="Comparando tarifas em tempo real. Leva só alguns segundos." />;
}
