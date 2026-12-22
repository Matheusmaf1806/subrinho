/**
 * Áudio gravado no navegador → mensagem de voz do WhatsApp.
 *
 * O Chrome grava em WebM/Opus, mas a Cloud API só aceita mensagem de voz em OGG/Opus. O áudio já é
 * Opus: basta trocar o "envelope" (remux), sem recodificar. Aqui lemos os quadros do WebM (EBML) e
 * escrevemos páginas OGG (RFC 7845). Puro TypeScript, sem dependências.
 */

// ───────────── WebM (EBML) ─────────────

function readVint(buf: Buffer, pos: number, keepMarker: boolean): { value: number; length: number; unknown: boolean } | null {
  if (pos >= buf.length) return null;
  const first = buf[pos];
  let length = 1;
  let mask = 0x80;
  while (length <= 8 && !(first & mask)) {
    mask >>= 1;
    length++;
  }
  if (length > 8 || pos + length > buf.length) return null;
  let value = keepMarker ? first : first & (mask - 1);
  let allOnes = (first & (mask - 1)) === mask - 1;
  for (let i = 1; i < length; i++) {
    value = value * 256 + buf[pos + i];
    if (buf[pos + i] !== 0xff) allOnes = false;
  }
  return { value, length, unknown: !keepMarker && allOnes };
}

const ID = {
  EBML: 0x1a45dfa3,
  Segment: 0x18538067,
  Tracks: 0x1654ae6b,
  TrackEntry: 0xae,
  TrackNumber: 0xd7,
  CodecID: 0x86,
  CodecPrivate: 0x63a2,
  Audio: 0xe1,
  Channels: 0x9f,
  Cluster: 0x1f43b675,
  Timecode: 0xe7,
  SimpleBlock: 0xa3,
  BlockGroup: 0xa0,
  Block: 0xa1,
};
const MASTERS = new Set([ID.Segment, ID.Tracks, ID.TrackEntry, ID.Audio, ID.Cluster, ID.BlockGroup]);

export type WebmOpus = { codecPrivate: Buffer | null; channels: number; packets: Buffer[] };

export function parseWebmOpus(buf: Buffer): WebmOpus {
  let pos = 0;
  let codecPrivate: Buffer | null = null;
  let channels = 1;
  let opusTrack: number | null = null;
  let currentTrack: { number: number | null; codec: string | null } = { number: null, codec: null };
  const packets: Buffer[] = [];

  while (pos < buf.length) {
    const id = readVint(buf, pos, true);
    if (!id) break;
    const size = readVint(buf, pos + id.length, false);
    if (!size) break;
    const dataStart = pos + id.length + size.length;
    if (id.value === ID.TrackEntry) currentTrack = { number: null, codec: null };
    if (MASTERS.has(id.value) || id.value === ID.EBML) {
      // entra no elemento (tamanho desconhecido é comum no que o MediaRecorder grava)
      pos = id.value === ID.EBML && !size.unknown ? dataStart + size.value : dataStart;
      continue;
    }
    const end = size.unknown ? buf.length : Math.min(buf.length, dataStart + size.value);
    const data = buf.subarray(dataStart, end);
    switch (id.value) {
      case ID.TrackNumber:
        currentTrack.number = data.reduce((a, b) => a * 256 + b, 0);
        if (currentTrack.codec === "A_OPUS") opusTrack = currentTrack.number;
        break;
      case ID.CodecID:
        currentTrack.codec = data.toString("latin1");
        if (currentTrack.codec === "A_OPUS" && currentTrack.number != null) opusTrack = currentTrack.number;
        break;
      case ID.CodecPrivate:
        if (currentTrack.codec === "A_OPUS" || (data.length >= 8 && data.subarray(0, 8).toString("latin1") === "OpusHead")) codecPrivate = Buffer.from(data);
        break;
      case ID.Channels:
        channels = data.reduce((a, b) => a * 256 + b, 0) || 1;
        break;
      case ID.SimpleBlock:
      case ID.Block: {
        const track = readVint(data, 0, false);
        if (!track) break;
        const flags = data[track.length + 2];
        const lacing = (flags >> 1) & 0x03;
        if (opusTrack != null && track.value !== opusTrack) break;
        const payload = data.subarray(track.length + 3);
        if (lacing === 0) packets.push(Buffer.from(payload));
        else if (lacing === 2) {
          // tamanho fixo
          const n = payload[0] + 1;
          const each = (payload.length - 1) / n;
          for (let i = 0; i < n; i++) packets.push(Buffer.from(payload.subarray(1 + i * each, 1 + (i + 1) * each)));
        } else if (lacing === 1) {
          // Xiph
          const n = payload[0] + 1;
          let p = 1;
          const sizes: number[] = [];
          for (let i = 0; i < n - 1; i++) {
            let s = 0;
            while (payload[p] === 255) {
              s += 255;
              p++;
            }
            s += payload[p++];
            sizes.push(s);
          }
          sizes.push(payload.length - p - sizes.reduce((a, b) => a + b, 0));
          for (const s of sizes) {
            packets.push(Buffer.from(payload.subarray(p, p + s)));
            p += s;
          }
        }
        break;
      }
    }
    pos = end;
  }
  return { codecPrivate, channels, packets };
}

// ───────────── Opus ─────────────

/** Amostras (a 48 kHz) de um pacote Opus, pelo byte TOC (RFC 6716 §3.1). */
export function opusPacketSamples(packet: Buffer): number {
  if (!packet.length) return 0;
  const toc = packet[0];
  const config = toc >> 3;
  let frameMs: number;
  if (config < 12) frameMs = [10, 20, 40, 60][config % 4];
  else if (config < 16) frameMs = [10, 20][config % 2];
  else frameMs = [2.5, 5, 10, 20][config % 4];
  const c = toc & 0x03;
  const frames = c === 0 ? 1 : c === 3 ? (packet[1] ?? 0) & 0x3f : 2;
  return Math.round(frames * frameMs * 48);
}

// ───────────── OGG ─────────────

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let r = i << 24;
    for (let j = 0; j < 8; j++) r = r & 0x80000000 ? ((r << 1) ^ 0x04c11db7) >>> 0 : (r << 1) >>> 0;
    t[i] = r >>> 0;
  }
  return t;
})();

export function oggCrc(data: Buffer): number {
  let crc = 0;
  for (let i = 0; i < data.length; i++) crc = ((crc << 8) ^ CRC_TABLE[((crc >>> 24) & 0xff) ^ data[i]]) >>> 0;
  return crc >>> 0;
}

function oggPage(packet: Buffer, opts: { granule: bigint; serial: number; seq: number; bos?: boolean; eos?: boolean }): Buffer {
  const lacing: number[] = [];
  let left = packet.length;
  while (left >= 255) {
    lacing.push(255);
    left -= 255;
  }
  lacing.push(left);
  if (lacing.length > 255) throw new Error("Pacote Opus grande demais para uma página OGG");
  const header = Buffer.alloc(27 + lacing.length);
  header.write("OggS", 0, "latin1");
  header[4] = 0;
  header[5] = (opts.bos ? 0x02 : 0) | (opts.eos ? 0x04 : 0);
  header.writeBigInt64LE(opts.granule, 6);
  header.writeUInt32LE(opts.serial >>> 0, 14);
  header.writeUInt32LE(opts.seq >>> 0, 18);
  header.writeUInt32LE(0, 22);
  header[26] = lacing.length;
  for (let i = 0; i < lacing.length; i++) header[27 + i] = lacing[i];
  const page = Buffer.concat([header, packet]);
  page.writeUInt32LE(oggCrc(page), 22);
  return page;
}

function opusHead(channels: number, preSkip = 312): Buffer {
  const b = Buffer.alloc(19);
  b.write("OpusHead", 0, "latin1");
  b[8] = 1;
  b[9] = channels;
  b.writeUInt16LE(preSkip, 10);
  b.writeUInt32LE(48000, 12);
  b.writeInt16LE(0, 16);
  b[18] = 0;
  return b;
}

function opusTags(vendor = "Subrinho"): Buffer {
  const v = Buffer.from(vendor, "utf8");
  const b = Buffer.alloc(8 + 4 + v.length + 4);
  b.write("OpusTags", 0, "latin1");
  b.writeUInt32LE(v.length, 8);
  v.copy(b, 12);
  b.writeUInt32LE(0, 12 + v.length);
  return b;
}

/** Converte WebM/Opus em OGG/Opus. Lança erro se o arquivo não tiver áudio Opus. */
export function webmToOgg(webm: Buffer, serial = 0x53554252): Buffer {
  const { codecPrivate, channels, packets } = parseWebmOpus(webm);
  if (!packets.length) throw new Error("O arquivo não tem áudio Opus");
  const head = codecPrivate && codecPrivate.subarray(0, 8).toString("latin1") === "OpusHead" ? codecPrivate : opusHead(Math.min(Math.max(channels, 1), 2));
  const pages: Buffer[] = [oggPage(head, { granule: 0n, serial, seq: 0, bos: true }), oggPage(opusTags(), { granule: 0n, serial, seq: 1 })];
  let granule = 0n;
  packets.forEach((p, i) => {
    granule += BigInt(opusPacketSamples(p));
    pages.push(oggPage(p, { granule, serial, seq: i + 2, eos: i === packets.length - 1 }));
  });
  return Buffer.concat(pages);
}

/** Duração (s) de um OGG/Opus pela última página. */
export function oggDuration(ogg: Buffer): number {
  let last = -1;
  for (let i = ogg.length - 27; i >= 0; i--) {
    if (ogg[i] === 0x4f && ogg[i + 1] === 0x67 && ogg[i + 2] === 0x67 && ogg[i + 3] === 0x53) {
      last = i;
      break;
    }
  }
  if (last < 0) return 0;
  const granule = Number(ogg.readBigInt64LE(last + 6));
  const preSkip = ogg.length > 39 && ogg.subarray(28, 36).toString("latin1") === "OpusHead" ? ogg.readUInt16LE(38) : 0;
  return Math.max(0, (granule - preSkip) / 48000);
}

export function isWebm(buf: Buffer): boolean {
  return buf.length > 4 && buf.readUInt32BE(0) === ID.EBML;
}
