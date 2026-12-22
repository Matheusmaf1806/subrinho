import { ImageResponse } from "next/og";

/** Ícone do app (balão de conversa), desenhado na hora em PNG. "512m" é a versão com margem para ícone recortado (maskable). */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ size: string }> },
) {
  const { size: raw } = await params;
  const maskable = raw.endsWith("m");
  const size = Math.min(1024, Math.max(48, Number.parseInt(raw, 10) || 192));
  const glyph = Math.round(size * (maskable ? 0.46 : 0.6));
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "linear-gradient(150deg, #134e4a 0%, #0b1014 100%)",
        borderRadius: maskable ? 0 : size * 0.22,
      }}
    >
      {/* balão de conversa genérico (não usa a marca do WhatsApp) */}
      <svg width={glyph} height={glyph} viewBox="0 0 24 24">
        <path
          d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H11l-4.6 3.9c-.4.3-.9 0-.9-.5V16h-.5A1.5 1.5 0 0 1 4 14.5Z"
          fill="#2dd4bf"
        />
        <circle cx="8.5" cy="9.5" r="1.25" fill="#0b1014" />
        <circle cx="12" cy="9.5" r="1.25" fill="#0b1014" />
        <circle cx="15.5" cy="9.5" r="1.25" fill="#0b1014" />
      </svg>
    </div>,
    {
      width: size,
      height: size,
      headers: { "Cache-Control": "public, max-age=86400, immutable" },
    },
  );
}
