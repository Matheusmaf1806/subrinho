"use server";

import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/ui-client";
import { db } from "@/server/db";
import { audited } from "@/server/audit";
import { requireAffiliateUser } from "@/server/auth/session";
import { BookingIssueError, registerManualBooking } from "@/server/bookings/service";
import { isUuid, str } from "../../../_lib/helpers";

/** A agência registra (ou corrige) o localizador do item que ela mesma comprou: libera o voucher do cliente. */
export async function registerAgencyBookingAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const { user, affiliate } = await requireAffiliateUser();
  const itemId = str(fd, "itemId");
  if (!isUuid(itemId)) return { error: "Item não encontrado." };
  try {
    const r = await registerManualBooking(
      itemId,
      { id: user.id, name: user.name, affiliateId: affiliate.id },
      { bookingRef: str(fd, "bookingRef"), note: str(fd, "note"), correct: str(fd, "correct") === "1" },
      db,
    );
    revalidatePath("/afiliado", "layout");
    return audited(db, { type: "AFFILIATE", id: user.id, name: user.name, affiliateId: affiliate.id }, "booking.agency", { ok: true, message: r.message }, { entity: "order_item", entityId: r.itemId, affiliateId: affiliate.id });
  } catch (e) {
    if (e instanceof BookingIssueError) return { error: e.message };
    console.error("[painel-afiliado] registrar reserva", e);
    return { error: "Não conseguimos registrar agora. Tente de novo." };
  }
}
