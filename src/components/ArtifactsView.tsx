import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  ExternalLink,
  Eye,
  FileText,
  Film,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ArtifactIcon, CoderIcon } from './icons/LumiIcons';
import type { ChatMessage, ChatSummary, UserProfile } from '../types';
import { StorageService } from '../services/storage';
import { makeMessageDurable } from '../services/messageMedia';
import { buildFileBlob, filesFromMarkdown, formatSize, kindLabel, latestFiles, previewDocument, type LunaFile } from '../utils/lunaFiles';
import { extName } from '../utils/filePath';
import { optimizeImage } from '../utils/imageOptimizer';
import { readFileForAI } from '../utils/fileText';
import { downloadBlob, downloadFromUrl } from '../utils/download';
import { tiktokProxyUrl } from '../services/tiktok';
import { cloudSafeImageUrl } from '../services/cloudMessage';

type ArtifactKind = 'all' | 'image' | 'file' | 'code' | 'video';

interface ArtifactItem {
  id: string;
  kind: Exclude<ArtifactKind, 'all'>;
  title: string;
  subtitle: string;
  createdAt: number;
  chatId: string;
  chatTitle: string;
  messageId: string;
  storageMode?: 'storage' | 'firestore' | 'local';
  size?: number;
  url?: string;
  mimeType?: string;
  codeFile?: LunaFile;
  siblingFiles?: LunaFile[];
  tiktokUrl?: string;
  canDeleteMessage?: boolean;
}

interface ArtifactsViewProps {
  user: UserProfile | null;
  chats: ChatSummary[];
  onOpenChat: (chatId: string) => void;
  onChatsChanged: () => void;
  onRequireAuth: () => void;
}

const VAULT_TITLE = 'Artefak Tersimpan';
const MAX_CHATS_TO_SCAN = 40;
const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

function formatDateId(ts: number): string {
  try {
    return new Date(ts).toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

function storageLabel(mode?: 'storage' | 'firestore' | 'local'): string {
  if (mode === 'storage') return 'Cloud Storage';
  if (mode === 'firestore') return 'Database Akun';
  return 'Tersimpan di obrolan';
}

function isPreviewableCode(path: string): boolean {
  const ext = extName(path);
  return ext === 'html' || ext === 'htm' || ext === 'svg';
}

export const ArtifactsView: React.FC<ArtifactsViewProps> = ({
  user,
  chats,
  onOpenChat,
  onChatsChanged,
  onRequireAuth,
}) => {
  const [items, setItems] = useState<ArtifactItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [filter, setFilter] = useState<ArtifactKind>('all');
  const [query, setQuery] = useState('');
  const [uploading, setUploading] = useState(false);
  const [previewItem, setPreviewItem] = useState<ArtifactItem | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const scanArtifacts = useCallback(async () => {
    if (!user) {
      setItems([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const summaries = chats.length > 0 ? chats : await StorageService.listChats(user);
      const targets = summaries.slice(0, MAX_CHATS_TO_SCAN);
      const collected: ArtifactItem[] = [];

      const batchSize = 5;
      for (let i = 0; i < targets.length; i += batchSize) {
        const batch = targets.slice(i, i + batchSize);
        const results = await Promise.allSettled(batch.map((c) => StorageService.getChat(c.id, user)));
        results.forEach((res, idx) => {
          if (res.status !== 'fulfilled' || !res.value) return;
          const chat = res.value;
          const fallbackTitle = batch[idx].title || chat.title || 'Obrolan';
          for (const m of chat.messages) {
            // Gambar yang diunggah / disimpan
            if (m.imageUrl) {
              collected.push({
                id: `${chat.id}:${m.id}:img`,
                kind: 'image',
                title: m.imageName || 'Gambar tersimpan',
                subtitle: fallbackTitle,
                createdAt: m.createdAt || chat.updatedAt,
                chatId: chat.id,
                chatTitle: fallbackTitle,
                messageId: m.id,
                storageMode: m.storageMode ?? (m.storagePath ? 'storage' : m.imageUrl.startsWith('data:') ? 'firestore' : 'local'),
                url: m.imageUrl,
                canDeleteMessage: m.role === 'user' && chat.title === VAULT_TITLE,
              });
            }

            // Berkas unggahan pengguna / hasil alat
            if (m.fileAttachment) {
              const f = m.fileAttachment;
              collected.push({
                id: `${chat.id}:${m.id}:file`,
                kind: 'file',
                title: f.name,
                subtitle: f.size ? formatSize(f.size) : fallbackTitle,
                createdAt: m.createdAt || chat.updatedAt,
                chatId: chat.id,
                chatTitle: fallbackTitle,
                messageId: m.id,
                storageMode: f.storageMode ?? (f.storagePath ? 'storage' : f.dataUrl || f.text ? 'firestore' : 'local'),
                size: f.size,
                url: f.url || f.dataUrl,
                mimeType: f.type,
                codeFile: f.text
                  ? { path: f.name, language: extName(f.name) || 'text', text: f.text, open: false }
                  : undefined,
                canDeleteMessage: m.role === 'user' && chat.title === VAULT_TITLE,
              });
            }

            // Video TikTok hasil unduhan
            if (m.tiktokData?.downloadUrl) {
              const tk = m.tiktokData;
              collected.push({
                id: `${chat.id}:${m.id}:video`,
                kind: 'video',
                title: tk.description?.slice(0, 64) || `Video @${tk.author.username}`,
                subtitle: `@${tk.author.username}`,
                createdAt: m.createdAt || chat.updatedAt,
                chatId: chat.id,
                chatTitle: fallbackTitle,
                messageId: m.id,
                storageMode: 'local',
                url: tk.cover,
                tiktokUrl: tk.downloadUrl,
              });
            }

            // Berkas kode / dokumen buatan Lumi di dalam balasan
            if (m.role === 'assistant' && m.content) {
              const rawFiles = filesFromMarkdown(m.content);
              const uniqueFiles = latestFiles(rawFiles);
              uniqueFiles.forEach((f, fIdx) => {
                collected.push({
                  id: `${chat.id}:${m.id}:code:${fIdx}`,
                  kind: 'code',
                  title: f.path,
                  subtitle: `${kindLabel(f.path)} · ${formatSize(new TextEncoder().encode(f.text).length)}`,
                  createdAt: m.createdAt || chat.updatedAt,
                  chatId: chat.id,
                  chatTitle: fallbackTitle,
                  messageId: m.id,
                  storageMode: 'firestore',
                  size: new TextEncoder().encode(f.text).length,
                  codeFile: f,
                  siblingFiles: uniqueFiles,
                });
              });
            }
          }
        });
      }

      collected.sort((a, b) => b.createdAt - a.createdAt);
      setItems(collected);
    } catch (err) {
      console.error('Gagal memuat artefak:', err);
      setError('Tidak dapat memuat seluruh artefak saat ini. Coba segarkan kembali.');
    } finally {
      setLoading(false);
    }
  }, [user, chats]);

  useEffect(() => {
    void scanArtifacts();
  }, [scanArtifacts]);

  const counts = useMemo(() => {
    const out = { all: items.length, image: 0, file: 0, code: 0, video: 0 };
    for (const item of items) out[item.kind] += 1;
    return out;
  }, [items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (filter !== 'all' && item.kind !== filter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.chatTitle.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q)
      );
    });
  }, [items, filter, query]);

  const ensureVaultChat = useCallback(async (): Promise<string> => {
    if (!user) throw new Error('Belum masuk');
    const existing = chats.find((c) => c.title === VAULT_TITLE);
    if (existing) return existing.id;
    const listed = await StorageService.listChats(user);
    const found = listed.find((c) => c.title === VAULT_TITLE);
    if (found) return found.id;
    const created = await StorageService.createChat(user, VAULT_TITLE, 'pengetahuan');
    onChatsChanged();
    return created.id;
  }, [user, chats, onChatsChanged]);

  const handleUploadChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    e.target.value = '';
    if (!picked) return;
    if (!user) {
      onRequireAuth();
      return;
    }
    if (picked.size > MAX_UPLOAD_BYTES) {
      setError('Ukuran berkas maksimal 15 MB untuk diunggah langsung ke Artefak.');
      return;
    }

    setUploading(true);
    setError(null);
    setNotice(null);

    try {
      const chatId = await ensureVaultChat();
      const msgId = `art_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const isImage = picked.type.startsWith('image/');

      let msg: ChatMessage;
      let pendingMedia: { image?: Blob; file?: File } = {};

      if (isImage) {
        const optimized = await optimizeImage(picked);
        msg = {
          id: msgId,
          role: 'user',
          content: `Artefak gambar: ${picked.name}`,
          createdAt: Date.now(),
          imageUrl: optimized.dataUrl,
          imageName: picked.name,
        };
        pendingMedia = { image: optimized.blob };
      } else {
        let extractedText: string | undefined;
        let pages: number | undefined;
        let note: string | undefined;
        try {
          const doc = await readFileForAI(picked, picked.name, picked.type);
          extractedText = doc.text || undefined;
          pages = doc.pages;
          note = doc.note;
        } catch {
          // Berkas biner / tidak didukung teksnya — tetap disimpan sebagai berkas.
        }
        msg = {
          id: msgId,
          role: 'user',
          content: `Artefak berkas: ${picked.name}`,
          createdAt: Date.now(),
          fileAttachment: {
            name: picked.name,
            size: picked.size,
            type: picked.type || undefined,
            text: extractedText,
            pages,
            note,
          },
        };
        pendingMedia = { file: picked };
      }

      if (user.uid) {
        const result = await makeMessageDurable(user.uid, chatId, msg, pendingMedia);
        await StorageService.saveMessage(chatId, user, result.message);
        if (result.fileNotStored) {
          setError(`"${picked.name}" terlalu besar untuk database dan Cloud Storage belum mengizinkan unggahan.`);
        } else if (result.imageInDatabase || result.fileInDatabase) {
          setNotice(`"${picked.name}" berhasil disimpan ke database akun Anda.`);
        } else {
          setNotice(`"${picked.name}" berhasil diunggah ke Cloud Storage akun Anda.`);
        }
      } else {
        await StorageService.saveMessage(chatId, user, msg);
        setNotice(`"${picked.name}" disimpan secara lokal di perangkat ini.`);
      }

      onChatsChanged();
      await scanArtifacts();
    } catch (err) {
      console.error('Gagal mengunggah artefak:', err);
      setError('Gagal menyimpan berkas ke akun. Pastikan koneksi stabil lalu coba lagi.');
    } finally {
      setUploading(false);
    }
  };

  const handleDownload = async (item: ArtifactItem) => {
    try {
      if (item.kind === 'code' && item.codeFile) {
        const built = await buildFileBlob(item.codeFile);
        downloadBlob(built.blob, built.name);
        return;
      }
      if (item.kind === 'video' && item.tiktokUrl) {
        const name = `${item.title || 'video'}.mp4`;
        await downloadFromUrl(tiktokProxyUrl(item.tiktokUrl, { name }), name);
        return;
      }
      if (item.url) {
        await downloadFromUrl(item.url, item.title || 'artefak');
        return;
      }
      if (item.codeFile) {
        downloadBlob(new Blob([item.codeFile.text], { type: 'text/plain;charset=utf-8' }), `${item.title}.txt`);
      }
    } catch (err) {
      console.error('Gagal mengunduh artefak:', err);
      setError('Berkas tidak dapat diunduh saat ini.');
    }
  };

  const handleDelete = async (item: ArtifactItem) => {
    if (!user || !item.canDeleteMessage) return;
    setDeletingId(item.id);
    setError(null);
    try {
      await StorageService.deleteMessage(item.chatId, user, item.messageId);
      setItems((prev) => prev.filter((x) => x.messageId !== item.messageId || x.chatId !== item.chatId));
      if (previewItem?.id === item.id) setPreviewItem(null);
      setNotice(`"${item.title}" dihapus dari Artefak Tersimpan.`);
    } catch (err) {
      console.error('Gagal menghapus artefak:', err);
      setError('Gagal menghapus artefak dari database.');
    } finally {
      setDeletingId(null);
    }
  };

  const tabs: Array<{ id: ArtifactKind; label: string; count: number }> = [
    { id: 'all', label: 'Semua', count: counts.all },
    { id: 'image', label: 'Gambar', count: counts.image },
    { id: 'file', label: 'Berkas', count: counts.file },
    { id: 'code', label: 'Kode & Dokumen', count: counts.code },
    { id: 'video', label: 'Video', count: counts.video },
  ];

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8 sm:py-8">
      <div className="mx-auto max-w-5xl space-y-6">
        {/* Header */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="flex items-center gap-2 text-neutral-400">
              <ArtifactIcon className="w-5 h-5" />
              <span className="text-xs font-semibold uppercase tracking-[0.14em]">Brankas Akun</span>
            </div>
            <h1 className="mt-1.5 text-2xl sm:text-3xl font-bold tracking-tight text-white">
              Artefak Tersimpan
            </h1>
            <p className="mt-1 text-sm text-neutral-400">
              Semua gambar, berkas, video, dan kode yang tersimpan atau terunggah di akun Lumi Anda.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              onChange={handleUploadChange}
              accept="image/*,.pdf,.doc,.docx,.txt,.md,.csv,.json,.xml,.html,.css,.js,.ts,.tsx,.py,.zip"
            />
            <button
              type="button"
              onClick={() => void scanArtifacts()}
              disabled={loading || !user}
              className="inline-flex items-center gap-2 rounded-xl border border-white/[0.11] bg-[#0b0c12] px-3.5 py-2.5 text-sm font-medium text-neutral-100 hover:border-white/25 hover:bg-[#13151d] transition-colors disabled:opacity-50"
              aria-label="Segarkan daftar artefak"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Segarkan</span>
            </button>
            <button
              type="button"
              onClick={() => (user ? fileInputRef.current?.click() : onRequireAuth())}
              disabled={uploading}
              className="inline-flex items-center gap-2 rounded-xl bg-white hover:bg-neutral-200 text-neutral-950 px-4 py-2.5 text-sm font-semibold transition-colors disabled:opacity-60"
            >
              {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
              <span>{uploading ? 'Mengunggah...' : 'Unggah ke Artefak'}</span>
            </button>
          </div>
        </div>

        {/* Notices */}
        {error && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
            <span>{error}</span>
            <button type="button" onClick={() => setError(null)} aria-label="Tutup pesan galat">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        {notice && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-white/20 bg-white/[0.08] px-4 py-3 text-sm text-neutral-100">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice(null)} aria-label="Tutup pemberitahuan">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {!user ? (
          <div className="rounded-2xl border border-white/[0.09] bg-[#0b0c12] p-10 text-center space-y-4">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.06] text-neutral-200">
              <ArtifactIcon className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-white">Masuk untuk melihat artefak Anda</h2>
              <p className="mt-1 text-sm text-neutral-400">
                Semua gambar, dokumen, dan kode yang pernah Anda kirim atau dibuat Lumi akan dikumpulkan otomatis di sini.
              </p>
            </div>
            <button
              type="button"
              onClick={onRequireAuth}
              className="inline-flex items-center gap-2 rounded-xl bg-white hover:bg-neutral-200 text-neutral-950 px-5 py-2.5 text-sm font-semibold transition-colors"
            >
              Masuk Sekarang
            </button>
          </div>
        ) : (
          <>
            {/* Search & filter bar */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-white/[0.08] pb-3">
              <div className="flex items-center gap-4 overflow-x-auto no-scrollbar">
                {tabs.map((tab) => {
                  const active = filter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setFilter(tab.id)}
                      className={`whitespace-nowrap pb-1.5 text-sm font-medium border-b-2 transition-colors ${
                        active
                          ? 'border-white text-white'
                          : 'border-transparent text-neutral-500 hover:text-neutral-200'
                      }`}
                    >
                      {tab.label}{' '}
                      <span className="tabular-nums text-xs opacity-70">{tab.count}</span>
                    </button>
                  );
                })}
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Cari nama berkas atau obrolan..."
                  className="w-full rounded-xl border border-white/[0.1] bg-[#0b0c12] pl-9 pr-3 py-2 text-sm text-neutral-100 placeholder:text-neutral-500 focus:outline-none focus:border-white/35"
                />
              </div>
            </div>

            {/* Grid */}
            {loading && items.length === 0 ? (
              <div className="py-16 flex flex-col items-center justify-center gap-3 text-neutral-400">
                <Loader2 className="w-6 h-6 animate-spin text-neutral-200" />
                <span className="text-sm">Memindai artefak di akun Anda...</span>
              </div>
            ) : filtered.length === 0 ? (
              <div className="rounded-2xl border border-white/[0.09] bg-[#0b0c12]/80 p-10 text-center space-y-2">
                <p className="text-sm font-medium text-neutral-100">
                  {query.trim() ? 'Tidak ada artefak yang cocok dengan pencarian.' : 'Belum ada artefak di kategori ini.'}
                </p>
                <p className="text-xs text-neutral-500">
                  Kirim gambar atau berkas di obrolan, atau klik Unggah ke Artefak di kanan atas.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {filtered.map((item) => {
                  const Icon =
                    item.kind === 'image'
                      ? ImageIcon
                      : item.kind === 'code'
                        ? CoderIcon
                        : item.kind === 'video'
                          ? Film
                          : FileText;
                  return (
                    <article
                      key={item.id}
                      className="group flex flex-col overflow-hidden rounded-2xl border border-white/[0.09] bg-[#0b0c12] transition-colors hover:border-white/[0.24]"
                    >
                      {/* Thumbnail / Preview strip */}
                      <div className="relative h-36 bg-[#07080c] overflow-hidden flex items-center justify-center">
                        {item.kind === 'image' && cloudSafeImageUrl(item.url) ? (
                          <img
                            src={cloudSafeImageUrl(item.url)}
                            alt={item.title}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                          />
                        ) : item.kind === 'video' && cloudSafeImageUrl(item.url) ? (
                          <img
                            src={cloudSafeImageUrl(item.url)}
                            alt={item.title}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover opacity-90"
                          />
                        ) : item.kind === 'code' && item.codeFile ? (
                          <pre className="h-full w-full overflow-hidden p-3 text-[11px] leading-relaxed font-mono text-neutral-200/85 bg-[#07080c]">
                            {item.codeFile.text.slice(0, 420)}
                          </pre>
                        ) : (
                          <Icon className="w-10 h-10 text-neutral-500" />
                        )}
                      </div>

                      {/* Details */}
                      <div className="flex-1 flex flex-col p-4 gap-3">
                        <div className="min-w-0">
                          <h3 className="truncate text-sm font-semibold text-white" title={item.title}>
                            {item.title}
                          </h3>
                          <p className="mt-1 truncate text-xs text-neutral-400">
                            {formatDateId(item.createdAt)} · {storageLabel(item.storageMode)}
                            {item.size ? ` · ${formatSize(item.size)}` : ''}
                          </p>
                          <p className="mt-0.5 truncate text-xs text-neutral-500">
                            Dari: {item.chatTitle}
                          </p>
                        </div>

                        <div className="mt-auto flex items-center justify-between gap-2 pt-2 border-t border-white/[0.08]">
                          <div className="flex items-center gap-1">
                            {(item.kind === 'image' || item.codeFile) && (
                              <button
                                type="button"
                                onClick={() => setPreviewItem(item)}
                                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-neutral-100 hover:bg-white/[0.08] transition-colors"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                Lihat
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleDownload(item)}
                              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-neutral-100 hover:bg-white/[0.08] transition-colors"
                            >
                              <Download className="w-3.5 h-3.5" />
                              Unduh
                            </button>
                          </div>

                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => onOpenChat(item.chatId)}
                              title="Buka obrolan asal"
                              className="rounded-lg p-1.5 text-neutral-400 hover:text-white hover:bg-white/[0.08] transition-colors"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </button>
                            {item.canDeleteMessage && (
                              <button
                                type="button"
                                disabled={deletingId === item.id}
                                onClick={() => void handleDelete(item)}
                                title="Hapus dari Artefak Tersimpan"
                                className="rounded-lg p-1.5 text-rose-400 hover:bg-rose-500/15 transition-colors disabled:opacity-40"
                              >
                                {deletingId === item.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Trash2 className="w-3.5 h-3.5" />
                                )}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>

      {/* Preview Modal */}
      {previewItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          onClick={() => setPreviewItem(null)}
        >
          <div
            className="relative flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/[0.12] bg-[#0b0c12] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] px-4 py-3">
              <div className="min-w-0">
                <h3 className="truncate text-sm font-semibold text-white">{previewItem.title}</h3>
                <p className="text-xs text-neutral-400">
                  {formatDateId(previewItem.createdAt)} · {storageLabel(previewItem.storageMode)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleDownload(previewItem)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-neutral-950 hover:bg-neutral-200"
                >
                  <Download className="w-3.5 h-3.5" />
                  Unduh
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewItem(null)}
                  className="rounded-lg p-1.5 text-neutral-400 hover:text-white hover:bg-white/[0.08]"
                  aria-label="Tutup pratinjau"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto p-4 flex items-center justify-center bg-[#050609]">
              {previewItem.kind === 'image' && cloudSafeImageUrl(previewItem.url) ? (
                <img
                  src={cloudSafeImageUrl(previewItem.url)}
                  alt={previewItem.title}
                  referrerPolicy="no-referrer"
                  className="max-h-[70vh] w-auto rounded-lg object-contain"
                />
              ) : previewItem.codeFile && isPreviewableCode(previewItem.codeFile.path) ? (
                <iframe
                  title={previewItem.title}
                  sandbox="allow-scripts"
                  referrerPolicy="no-referrer"
                  srcDoc={previewDocument(previewItem.codeFile, previewItem.siblingFiles || [previewItem.codeFile])}
                  className="h-[68vh] w-full rounded-lg bg-white border border-white/[0.12]"
                />
              ) : previewItem.codeFile ? (
                <pre className="w-full max-h-[70vh] overflow-auto rounded-xl bg-[#07080c] border border-white/[0.1] p-4 text-xs font-mono leading-relaxed text-neutral-200 whitespace-pre-wrap break-words">
                  {previewItem.codeFile.text}
                </pre>
              ) : (
                <p className="text-sm text-neutral-400">Pratinjau tidak tersedia untuk berkas ini.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ArtifactsView;
