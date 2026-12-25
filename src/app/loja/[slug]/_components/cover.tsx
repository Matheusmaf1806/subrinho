import type { Category } from "@/server/db/schema";
import { cn } from "@/components/ui";
import { CATEGORY_PHOTO, fit, photo } from "@/lib/images";
import { categoryIcon } from "./category";

/** Foto do produto (ou foto padrão da categoria). Recorta para preencher o contêiner. */
export function Cover({
  title,
  location,
  category,
  imageUrl,
  className,
  big,
  rounded = "rounded-card",
  overlay,
  stock = false,
  eager = big,
  sizes = "(max-width: 639px) 100vw, (max-width: 1023px) 50vw, (max-width: 1279px) 33vw, 340px",
  badgeClass,
}: {
  title: string;
  location?: string | null;
  category: Category;
  imageUrl?: string | null;
  className?: string;
  big?: boolean;
  rounded?: string;
  overlay?: React.ReactNode;
  stock?: boolean;
  /** Primeira foto da tela: carrega antes do resto. */
  eager?: boolean;
  /** Largura em que a foto aparece (o navegador escolhe o arquivo por ela). */
  sizes?: string;
  badgeClass?: string;
}) {
  // Sem foto do fornecedor: espaço neutro (foto ilustrativa faria o cliente pensar que é o lugar).
  // `stock` = catálogo simulado/sem produto específico, onde a foto da categoria é só ilustração.
  const src = imageUrl ?? (stock ? photo(CATEGORY_PHOTO[category] ?? "colosseum", big ? 1600 : 900) : null);
  const Icon = categoryIcon(category);
  return (
    <div className={cn("relative overflow-hidden bg-surface-2", rounded, className)}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img {...fit(src, big ? "(max-width: 1023px) 100vw, 900px" : sizes, big ? 1600 : 960)} alt={title} loading={eager ? "eager" : "lazy"} fetchPriority={eager ? "high" : undefined} decoding="async" className="absolute inset-0 h-full w-full object-cover transition duration-700 group-hover:scale-[1.04]" />
      ) : (
        <div className="absolute inset-0 grid place-items-center text-muted" role="img" aria-label={`${title}, sem foto`}>
          <Icon className="h-10 w-10 opacity-40" />
        </div>
      )}
      {location && (
        <span className={cn("absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3 py-1.5 font-semibold text-ink backdrop-blur", big ? "text-[15px]" : "text-[14px]", badgeClass)}>
          <Icon className="h-3.5 w-3.5 text-accent-ink" /> {location}
        </span>
      )}
      {overlay}
    </div>
  );
}
