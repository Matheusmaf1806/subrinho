import { jsonError, waContext } from "@/server/whatsapp/access";
import { search } from "@/server/whatsapp/queries";

export async function GET(req: Request) {
  try {
    const ctx = await waContext();
    return Response.json(await search(ctx, new URL(req.url).searchParams.get("q") ?? ""), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return jsonError(e);
  }
}
