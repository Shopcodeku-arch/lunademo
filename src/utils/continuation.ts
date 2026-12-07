/**
 * Menyambung jawaban Luna yang terpotong (batas panjang dari server AI, waktu habis di hosting, koneksi putus)
 * sehingga pengguna tidak pernah melihat jawaban yang berhenti di tengah. Murni TypeScript, bisa diuji di Node.
 */
import { splitMarkdownParts } from './markdownParts';

export interface OpenFence {
  language: string;
  file?: string;
  marker: string;
}

/** Bila teks berakhir di dalam blok kode yang belum ditutup, kembalikan infonya. */
export function getOpenFence(text: string): OpenFence | null {
  const parts = splitMarkdownParts(text);
  const last = parts[parts.length - 1];
  if (last && last.type === 'code' && last.open) {
    return { language: last.language, file: last.file, marker: last.marker || '```' };
  }
  return null;
}

/** Pecah teks menjadi bagian yang aman dipakai sebagai konteks (hingga spasi terakhir) dan kata terakhir yang mungkin terpotong. */
export function splitTail(text: string): { head: string; tail: string } {
  const m = /\S+$/.exec(text);
  if (!m) return { head: text, tail: '' };
  return { head: text.slice(0, m.index), tail: m[0] };
}

/** Panjang tumpang tindih terpanjang: akhiran `existing` sama dengan awalan `addition` (minimal `min` karakter). */
export function overlapLength(existing: string, addition: string, min = 20, max = 600): number {
  const limit = Math.min(max, existing.length, addition.length);
  for (let k = limit; k >= min; k--) {
    if (existing.endsWith(addition.slice(0, k))) return k;
  }
  return 0;
}

/** Baris pembuka blok kode yang diulang model saat melanjutkan di dalam blok yang sama. */
function stripReopenedFence(addition: string, fence: OpenFence): string {
  const m = /^[ \t]*\n*([ \t]*)(`{3,}|~{3,})[ \t]*([^\s`~]*)[^\n]*\n?/.exec(addition);
  if (!m) return addition;
  const lang = (m[3] || '').split(':')[0].toLowerCase();
  const sameLang = !lang || lang === fence.language || lang === fence.language.split(':')[0];
  return sameLang ? addition.slice(m[0].length) : addition;
}

const GLUE_AFTER = /[([{<"'`/\\._\-=:@#$%&*+|~^]$/;
const NO_SPACE_BEFORE = /^[\s.,;:!?)\]}>'"`%/\\-]/;

/**
 * Gabungkan lanjutan ke teks yang sudah tampil: buang pengulangan (kalimat/baris yang ditulis ulang,
 * pagar kode pembuka yang diulang, kata terakhir yang terpotong) dan pastikan kata tidak menempel.
 * Mengembalikan teks yang perlu DITAMBAHKAN ke `existing`.
 */
export function mergeContinuation(existing: string, addition: string, fence?: OpenFence | null): string {
  let add = addition;
  if (!add) return '';
  if (fence) add = stripReopenedFence(add, fence);

  // hindari spasi ganda dan baris kosong berlebih di sambungan (paling banyak satu baris kosong)
  if (/\s$/.test(existing)) {
    add = add.replace(/^[ \t]+/, '');
    const trail = (/\n*$/.exec(existing) as RegExpExecArray)[0].length;
    const lead = (/^\n*/.exec(add) as RegExpExecArray)[0].length;
    const excess = Math.min(lead, Math.max(0, trail + lead - 2));
    if (excess > 0) add = add.slice(excess);
  }

  const ov = overlapLength(existing, add);
  if (ov > 0) return add.slice(ov);

  // Baris terakhir yang belum selesai ditulis ulang dari awal baris (mis. kode "const b = 2" -> "const b = 2;")
  if (!/\s$/.test(existing)) {
    const lastLine = existing.slice(existing.lastIndexOf('\n') + 1).trim();
    if (lastLine.length >= 6) {
      const addTrim = add.replace(/^[ \t]+/, '');
      if (addTrim.startsWith(lastLine)) return addTrim.slice(lastLine.length);
    }
  }

  const { tail } = splitTail(existing);
  if (tail && !/\s$/.test(existing)) {
    if (add.startsWith(tail)) return add.slice(tail.length); // kata terakhir ditulis ulang utuh
    if (NO_SPACE_BEFORE.test(add) || GLUE_AFTER.test(existing)) return add;
    // Tanpa spasi dan bukan penggalan jelas: anggap kata baru supaya tidak menempel ("katadan")
    return ' ' + add;
  }
  return add;
}

/** Pesan pengguna (internal) yang meminta Luna melanjutkan jawabannya. */
export function buildContinuationRequest(existing: string): { assistantContext: string; userPrompt: string; fence: OpenFence | null } {
  const fence = getOpenFence(existing);
  const { head, tail } = splitTail(existing);
  const anchor = existing.slice(-240).replace(/\s+$/g, '');

  const lines = [
    'Jawabanmu di atas terpotong sebelum selesai. Lanjutkan TEPAT dari titik terakhir, tanpa menyapa lagi, tanpa mengulang bagian sebelumnya, dan tanpa menulis ulang dari awal.',
  ];
  if (tail) {
    lines.push(
      `Tulis ulang kata terakhir yang mungkin terpotong — «${tail.slice(-60)}» — secara utuh sebagai kata pertamamu, lalu teruskan.`
    );
  } else {
    lines.push('Mulailah langsung dengan kelanjutannya.');
  }
  if (fence) {
    lines.push(
      `Kamu sedang berada DI DALAM blok kode (${fence.language || 'teks'}${fence.file ? `, berkas ${fence.file}` : ''}). ` +
        'Lanjutkan isi blok itu TANPA menulis pagar pembuka lagi, dan tutup dengan pagar penutup bila bagian itu sudah selesai.'
    );
  }
  lines.push(`Potongan terakhir jawabanmu: «${anchor}»`);
  lines.push(
    'Jangan menulis blok <luna_think>. Setelah seluruh jawaban benar-benar selesai, akhiri dengan <<LUNA_SELESAI>> di baris sendiri. ' +
      'Bila jawabanmu sebenarnya sudah lengkap, balas HANYA dengan <<LUNA_SELESAI>>.'
  );

  return { assistantContext: head, userPrompt: lines.join('\n'), fence };
}

/** Salinan jawaban yang tampak terpotong walau server tidak memberi tanda (mis. berakhir di dalam blok kode). */
export function endsInsideCodeBlock(text: string): boolean {
  return getOpenFence(text) !== null;
}
