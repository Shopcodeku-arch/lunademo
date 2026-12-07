/**
 * Pembuat berkas ZIP tanpa pustaka tambahan.
 *
 * - Nama berkas disimpan UTF-8 (flag bit 11), jadi nama berbahasa Indonesia/non-Latin aman.
 * - Isi dikompres dengan CompressionStream('deflate-raw') bila tersedia (peramban modern dan Node 18+),
 *   selain itu disimpan tanpa kompresi ("store"). Berkas yang tidak mengecil juga disimpan apa adanya.
 * - Tanpa ZIP64: maksimal 65.535 berkas dan 4 GB per berkas, jauh di atas kebutuhan jawaban chat.
 */

export interface ZipInput {
  path: string;
  data: Uint8Array | string;
  /** Waktu modifikasi; bawaan: sekarang. */
  date?: Date;
}

const encoder = new TextEncoder();

let CRC_TABLE: Uint32Array | null = null;
function crcTable(): Uint32Array {
  if (CRC_TABLE) return CRC_TABLE;
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  CRC_TABLE = table;
  return table;
}

export function crc32(data: Uint8Array): number {
  const table = crcTable();
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = table[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosDateTime(d: Date): { time: number; date: number } {
  const year = Math.min(2107, Math.max(1980, d.getFullYear()));
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

async function deflateRaw(data: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return null;
  }
}

interface Entry {
  nameBytes: Uint8Array;
  method: number;
  crc: number;
  compSize: number;
  size: number;
  offset: number;
  time: number;
  date: number;
}

/** Pastikan nama unik di dalam ZIP (mis. dua blok dengan jalur sama). */
function uniquePaths(paths: string[]): string[] {
  const seen = new Map<string, number>();
  return paths.map((p) => {
    const n = (seen.get(p) ?? 0) + 1;
    seen.set(p, n);
    if (n === 1) return p;
    const dot = p.lastIndexOf('.');
    const slash = p.lastIndexOf('/');
    return dot > slash + 1 ? `${p.slice(0, dot)} (${n})${p.slice(dot)}` : `${p} (${n})`;
  });
}

export async function createZip(inputs: ZipInput[], options: { compress?: boolean } = {}): Promise<Blob> {
  if (inputs.length > 65_000) throw new Error('Terlalu banyak berkas untuk satu ZIP.');
  const compress = options.compress !== false;
  const names = uniquePaths(inputs.map((i) => i.path));

  const chunks: BlobPart[] = [];
  const entries: Entry[] = [];
  let offset = 0;

  for (let i = 0; i < inputs.length; i++) {
    const input = inputs[i];
    const data = typeof input.data === 'string' ? encoder.encode(input.data) : input.data;
    if (data.length > 0xfffffffe) throw new Error('Berkas terlalu besar untuk ZIP biasa.');
    const nameBytes = encoder.encode(names[i]);
    const { time, date } = dosDateTime(input.date ?? new Date());
    const crc = crc32(data);

    let method = 0;
    let body: Uint8Array = data;
    if (compress && data.length > 64) {
      const deflated = await deflateRaw(data);
      if (deflated && deflated.length < data.length) {
        method = 8;
        body = deflated;
      }
    }

    const header = new DataView(new ArrayBuffer(30));
    header.setUint32(0, 0x04034b50, true);
    header.setUint16(4, 20, true); // versi minimum
    header.setUint16(6, 0x0800, true); // nama UTF-8
    header.setUint16(8, method, true);
    header.setUint16(10, time, true);
    header.setUint16(12, date, true);
    header.setUint32(14, crc, true);
    header.setUint32(18, body.length, true);
    header.setUint32(22, data.length, true);
    header.setUint16(26, nameBytes.length, true);
    header.setUint16(28, 0, true);

    entries.push({ nameBytes, method, crc, compSize: body.length, size: data.length, offset, time, date });
    chunks.push(header.buffer as ArrayBuffer, nameBytes as BlobPart, body as BlobPart);
    offset += 30 + nameBytes.length + body.length;
  }

  const cdStart = offset;
  for (const e of entries) {
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 0x031e, true); // dibuat oleh: Unix, v3.0
    cd.setUint16(6, 20, true);
    cd.setUint16(8, 0x0800, true);
    cd.setUint16(10, e.method, true);
    cd.setUint16(12, e.time, true);
    cd.setUint16(14, e.date, true);
    cd.setUint32(16, e.crc, true);
    cd.setUint32(20, e.compSize, true);
    cd.setUint32(24, e.size, true);
    cd.setUint16(28, e.nameBytes.length, true);
    cd.setUint16(30, 0, true);
    cd.setUint16(32, 0, true);
    cd.setUint16(34, 0, true);
    cd.setUint16(36, 0, true);
    cd.setUint32(38, (0o100644 << 16) >>> 0, true); // izin berkas biasa rw-r--r--
    cd.setUint32(42, e.offset, true);
    chunks.push(cd.buffer as ArrayBuffer, e.nameBytes as BlobPart);
    offset += 46 + e.nameBytes.length;
  }

  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, offset - cdStart, true);
  end.setUint32(16, cdStart, true);
  chunks.push(end.buffer as ArrayBuffer);

  return new Blob(chunks, { type: 'application/zip' });
}
