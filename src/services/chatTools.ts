import type { ChatMessage } from '../types';
import { extractTikTokUrl, fetchTikTokNoWm, formatTikTokReport } from './tiktok';
import { removeBackground } from '../utils/removeBackground';

/**
 * Alat bawaan obrolan yang dijalankan di perangkat/server Luna sendiri (bukan lewat model AI):
 *  - TikTok tanpa watermark  (/tiktoknowm atau tempel tautan TikTok)
 *  - Hapus latar belakang    (/hapuslatarbelakang)
 */
export type ToolKind = 'tiktok' | 'removebg';

/** Hasil alat: isi pesan jawaban. `isError` = gagal (tidak disimpan ke database). */
export type ToolResult = Pick<ChatMessage, 'content' | 'model'> &
  Partial<Pick<ChatMessage, 'tiktokData' | 'imageUrl' | 'imageName' | 'isError'>>;

export function detectTool(text: string): ToolKind | null {
  const t = text.trim();
  if (t.startsWith('/tiktoknowm') || extractTikTokUrl(t)) return 'tiktok';
  if (
    t.startsWith('/hapuslatarbelakang') ||
    t.startsWith('/removebg') ||
    /^(hapus\s*background|hapus\s*latar\s*belakang|remove\s*background)/i.test(t)
  ) {
    return 'removebg';
  }
  return null;
}

const TIKTOK_GUIDE =
  '### Luna TikTok Downloader (Tanpa Watermark)\n\nSilakan cantumkan tautan video TikTok yang ingin Anda unduh.\n\n**Contoh Penggunaan:**\n```text\n/tiktoknowm https://vt.tiktok.com/ZSjXxx/\n```\natau cukup tempelkan link video TikTok langsung ke kolom chat.';

const REMOVEBG_GUIDE =
  '### Hapus Latar Belakang Gambar (Remove BG)\n\nSilakan lampirkan gambar yang ingin dihapus latar belakangnya.\n\n**Cara Penggunaan:**\n1. Klik ikon **Gambar** atau seret gambar ke kolom chat.\n2. Kirim bersama perintah `/hapuslatarbelakang`.\n\nLuna akan menghapus background secara presisi dan mengirimkan file PNG transparan untuk Anda.';

export async function runTikTokTool(text: string): Promise<ToolResult> {
  const url = extractTikTokUrl(text);
  if (!url) return { content: TIKTOK_GUIDE, model: 'Luna TikTok' };

  try {
    const tiktokData = await fetchTikTokNoWm(url);
    return { content: formatTikTokReport(tiktokData), model: 'Luna TikTok', tiktokData };
  } catch (err: any) {
    return {
      content: `### Gagal Mengunduh Video TikTok\n\nMaaf, terjadi kendala saat memproses video TikTok:\n> **${
        err?.message || 'Tautan tidak valid atau server tidak merespons'
      }**\n\n**Tips:**\n- Pastikan video berstatus publik di TikTok.\n- Periksa apakah link video lengkap (\`https://vt.tiktok.com/...\` atau \`https://www.tiktok.com/@user/video/...\`).`,
      model: 'Luna TikTok',
      isError: true,
    };
  }
}

/** `imageSource`: gambar yang dilampirkan, atau gambar terakhir di obrolan. Kosong -> tampilkan panduan. */
export async function runRemoveBgTool(imageSource?: string): Promise<ToolResult> {
  if (!imageSource) return { content: REMOVEBG_GUIDE, model: 'Luna Vision' };

  try {
    const result = await removeBackground(imageSource);
    return {
      content: 'Gambar berhasil dihapus latar belakangnya!',
      model: 'Luna Vision',
      imageUrl: result.dataUrl,
      imageName: 'gambar_tanpa_latar.png',
    };
  } catch (err: any) {
    const remote = /^https?:/i.test(imageSource);
    return {
      content: `### Gagal Menghapus Latar Belakang\n\nMaaf, terjadi kendala saat memproses gambar:\n> **${
        remote
          ? 'Gambar dari percakapan sebelumnya tidak dapat diproses ulang. Lampirkan gambarnya sekali lagi lalu kirim perintah ini.'
          : err?.message || 'Format gambar tidak didukung'
      }**`,
      model: 'Luna Vision',
      isError: true,
    };
  }
}
