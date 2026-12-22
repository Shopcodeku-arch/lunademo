import React, { useEffect, useState } from 'react';
import {
  MessageSquare,
  Plus,
  Pin,
  Trash2,
  Edit2,
  Download,
  Search,
  Settings,
  LogOut,
  ChevronLeft,
  Check,
  X,
  MoreVertical,
  Share2,
  Loader2,
  Lock,
  Link2,
} from 'lucide-react';
import { ArtifactIcon, LibraryIcon } from './icons/LumiIcons';
import { ChatSummary, UserProfile } from '../types';
import { LunaOrb } from './LunaOrb';
import { UserAvatar } from './UserAvatar';
import { Link } from '../utils/router';
import { chatPath, chatUrl } from '../utils/chatRoutes';
import { copyText } from '../utils/clipboard';
import { StorageService } from '../services/storage';
import { getModelLabel } from '../utils/modelLabel';
import { resolveAttachment } from '../utils/attachment';
import { detectFileKind, formatBytes, KIND_META } from '../utils/fileType';

interface SidebarProps {
  isOpen: boolean;
  onToggle: () => void;
  chats: ChatSummary[];
  activeChatId: string | null;
  onSelectChat: (id: string) => void;
  onNewChat: () => void;
  /** Harus menolak (throw) bila gagal menghapus dari database; dialog tetap terbuka dan menampilkan pesannya. */
  onDeleteChat: (id: string) => void | Promise<void>;
  onRenameChat: (id: string, newTitle: string) => void;
  onTogglePin: (id: string, currentPin: boolean) => void;
  /** Membuka jendela berbagi (tautan publik) untuk obrolan ini. */
  onShareChat?: (id: string) => void;
  currentUser: UserProfile;
  onOpenSettings: () => void;
  onLogout: () => void;
  onOpenAuth?: () => void;
  /** Dipanggil setelah berpindah ke Perpustakaan (mis. menutup bilah sisi di HP). */
  onOpenLibrary?: () => void;
  isLibraryActive?: boolean;
  onOpenArtifacts?: () => void;
  isArtifactsActive?: boolean;
}

const rowAction =
  'flex h-10 w-full items-center gap-2.5 rounded-lg px-3 text-[13px] text-neutral-300 hover:bg-white/[0.08] hover:text-white transition-colors';

export const Sidebar: React.FC<SidebarProps> = ({
  isOpen,
  onToggle,
  chats,
  activeChatId,
  onSelectChat,
  onNewChat,
  onDeleteChat,
  onRenameChat,
  onTogglePin,
  onShareChat,
  currentUser,
  onOpenSettings,
  onLogout,
  onOpenAuth,
  onOpenLibrary,
  isLibraryActive = false,
  onOpenArtifacts,
  isArtifactsActive = false,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [menuId, setMenuId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Saat bilah sisi ditutup, menu / dialog hapus / pengeditan judul yang terbuka ikut ditutup
  // (dulu tertinggal dan muncul lagi begitu bilah dibuka kembali).
  useEffect(() => {
    if (isOpen || deletingId) return;
    setMenuId(null);
    setEditingId(null);
    setConfirmDeleteId(null);
    setDeleteError(null);
  }, [isOpen, deletingId]);

  // Escape menutup panel (mobile) / menu aksi
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || deletingId) return;
      if (menuId || editingId) {
        setMenuId(null);
        setEditingId(null);
        setConfirmDeleteId(null);
      } else if (window.matchMedia('(max-width: 767px)').matches) {
        onToggle();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, menuId, editingId, deletingId, onToggle]);

  const query = searchQuery.trim().toLowerCase();
  const filtered = chats.filter((c) => c.title.toLowerCase().includes(query));

  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;
  const pinned = filtered.filter((c) => c.pinned);
  const rest = filtered.filter((c) => !c.pinned);
  const today = rest.filter((c) => now - c.updatedAt < day);
  const yesterday = rest.filter((c) => now - c.updatedAt >= day && now - c.updatedAt < 2 * day);
  const week = rest.filter((c) => now - c.updatedAt >= 2 * day && now - c.updatedAt < 7 * day);
  const older = rest.filter((c) => now - c.updatedAt >= 7 * day);

  const closeMenu = () => {
    setMenuId(null);
    setConfirmDeleteId(null);
    setDeleteError(null);
  };

  // Obrolan baru hilang dari daftar setelah benar-benar terhapus dari database; bila gagal, pesan galat tampil di dialog.
  const confirmDelete = async (id: string) => {
    setDeletingId(id);
    setDeleteError(null);
    try {
      await onDeleteChat(id);
      closeMenu();
    } catch (err) {
      setDeleteError(err instanceof Error && err.message ? err.message : 'Obrolan belum terhapus dari database. Coba lagi.');
    } finally {
      setDeletingId(null);
    }
  };

  const startEditing = (id: string, title: string) => {
    setEditingId(id);
    setEditTitle(title);
    closeMenu();
  };

  const saveEditing = (id: string) => {
    if (editTitle.trim()) onRenameChat(id, editTitle.trim());
    setEditingId(null);
  };

  const exportChatAsMarkdown = async (chat: ChatSummary) => {
    try {
      const full = await StorageService.getChat(chat.id, currentUser);
      if (!full) return;
      let md = `# ${full.title}\n\n*Waktu: ${new Date(full.createdAt).toLocaleString('id-ID')}*\n\n---\n\n`;
      for (const m of full.messages) {
        if (m.isError) continue;
        const who = m.role === 'user' ? `Pengguna (${currentUser.displayName})` : getModelLabel(m.model);
        const { file, text } = resolveAttachment(m);
        const notes: string[] = [];
        if (m.imageUrl || m.imageName) notes.push(`🖼️ Gambar: ${m.imageName || 'lampiran'}`);
        if (file) {
          const kind = KIND_META[detectFileKind(file.name, file.type)].label;
          notes.push(`📎 Berkas: ${file.name} (${kind}${file.size > 0 ? `, ${formatBytes(file.size)}` : ''})`);
        }
        md += `### ${who}\n\n${notes.length ? `${notes.map((n) => `*${n}*`).join('  \n')}\n\n` : ''}${text}\n\n---\n\n`;
      }
      const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${full.title.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '') || 'percakapan'}.md`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      console.error('Export error:', err);
    } finally {
      closeMenu();
    }
  };

  const renderGroup = (title: string, list: ChatSummary[]) => {
    if (list.length === 0) return null;
    return (
      <div className="mb-4" key={title}>
        <div className="px-3 py-1 text-[11px] font-semibold tracking-wide text-neutral-400">{title}</div>
        <div className="mt-1 space-y-0.5">
          {list.map((chat) => {
            const isActive = chat.id === activeChatId;
            const isEditing = chat.id === editingId;
            const isMenu = chat.id === menuId;

            return (
              <div key={chat.id}>
                <div
                  className={`group flex items-center rounded-full text-sm transition-colors ${
                    isActive
                      ? 'bg-white/[0.11] text-white'
                      : 'text-neutral-300 hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  {isEditing ? (
                    <div className="flex flex-1 items-center gap-1 px-2 py-1.5 min-w-0">
                      <input
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') saveEditing(chat.id);
                          if (e.key === 'Escape') setEditingId(null);
                        }}
                        maxLength={120}
                        aria-label="Judul percakapan"
                        className="min-w-0 flex-1 rounded-lg bg-neutral-800 px-2.5 py-1.5 text-base sm:text-xs text-white outline-none ring-1 ring-white/40"
                        autoFocus
                      />
                      <button
                        onClick={() => saveEditing(chat.id)}
                        className="flex h-8 w-8 items-center justify-center rounded-full text-emerald-400 hover:bg-neutral-700"
                        aria-label="Simpan judul"
                      >
                        <Check className="h-4 w-4" />
                      </button>
                      <button
                        onClick={() => setEditingId(null)}
                        className="flex h-8 w-8 items-center justify-center rounded-full text-neutral-400 hover:bg-neutral-700"
                        aria-label="Batal"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <>
                      {/* Setiap obrolan punya alamat sendiri (/chat/ID): bisa dibuka di tab baru atau lewat tombol kembali */}
                      <Link
                        to={chatPath(chat.id)}
                        onNavigate={() => onSelectChat(chat.id)}
                        draggable={false}
                        className="flex min-h-10 flex-1 items-center gap-2.5 min-w-0 rounded-full pl-3 pr-1 py-2 text-left"
                        aria-current={isActive ? 'page' : undefined}
                        data-chat-id={chat.id}
                      >
                        {chat.locked ? (
                          <Lock className="h-4 w-4 shrink-0 text-rose-400" aria-label="Percakapan dikunci" />
                        ) : (
                          <MessageSquare
                            className={`h-4 w-4 shrink-0 ${
                              chat.pinned ? 'text-white' : isActive ? 'text-neutral-100' : 'text-neutral-500'
                            }`}
                          />
                        )}
                        <span className={`min-w-0 break-words text-[13px] leading-snug [overflow-wrap:anywhere] ${isActive ? 'font-medium' : ''}`}>{chat.title}</span>
                        {chat.pinned && <Pin className="h-3 w-3 shrink-0 text-neutral-300" />}
                      </Link>
                      <button
                        onClick={() => {
                          setConfirmDeleteId(null);
                          setDeleteError(null);
                          setMenuId(isMenu ? null : chat.id);
                        }}
                        disabled={deletingId === chat.id}
                        aria-expanded={isMenu}
                        aria-label={`Opsi untuk ${chat.title}`}
                        className={`mr-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-neutral-400 hover:bg-neutral-700 hover:text-white transition ${
                          isActive || isMenu ? 'opacity-100' : 'opacity-100 md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100'
                        }`}
                      >
                        <MoreVertical className="h-4 w-4" />
                      </button>
                    </>
                  )}
                </div>

                {isMenu && !isEditing && (
                  <div className="fade-in mx-1 mt-1 mb-1.5 rounded-xl border border-white/[0.12] bg-[#0e0f15] p-1 shadow-lg">
                    {confirmDeleteId === chat.id ? (
                      <div className="p-2 space-y-2">
                        <div className="text-xs font-semibold text-rose-200">Hapus percakapan ini?</div>
                        <p className="text-[11px] leading-relaxed text-neutral-400">
                          Seluruh pesan, gambar, berkas, dan tautan publiknya ikut dihapus permanen dari database.
                        </p>
                        {deleteError && (
                          <p role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px] leading-relaxed text-rose-200">
                            {deleteError}
                          </p>
                        )}
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => void confirmDelete(chat.id)}
                            disabled={deletingId === chat.id}
                            className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg bg-rose-600 text-xs font-semibold text-white transition-colors hover:bg-rose-500 disabled:cursor-wait disabled:opacity-70"
                          >
                            {deletingId === chat.id ? (
                              <>
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                Menghapus…
                              </>
                            ) : deleteError ? (
                              'Coba lagi'
                            ) : (
                              'Ya, hapus'
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmDeleteId(null);
                              setDeleteError(null);
                            }}
                            disabled={deletingId === chat.id}
                            className="h-9 flex-1 rounded-lg bg-neutral-800 text-xs text-neutral-300 transition-colors hover:bg-neutral-700 disabled:opacity-50"
                          >
                            Batal
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <button
                          onClick={() => {
                            onTogglePin(chat.id, chat.pinned);
                            closeMenu();
                          }}
                          className={rowAction}
                        >
                          <Pin className="h-4 w-4 text-neutral-200" />
                          <span>{chat.pinned ? 'Lepas sematan' : 'Sematkan'}</span>
                        </button>
                        <button onClick={() => startEditing(chat.id, chat.title)} className={rowAction}>
                          <Edit2 className="h-4 w-4 text-blue-400" />
                          <span>Ubah judul</span>
                        </button>
                        {onShareChat && (
                          <button
                            onClick={() => {
                              onShareChat(chat.id);
                              closeMenu();
                            }}
                            className={rowAction}
                          >
                            <Share2 className="h-4 w-4 text-sky-400" />
                            <span>Bagikan</span>
                          </button>
                        )}
                        <button
                          onClick={() => {
                            void copyText(chatUrl(chat.id, window.location.origin));
                            closeMenu();
                          }}
                          className={rowAction}
                        >
                          <Link2 className="h-4 w-4 text-amber-400" />
                          <span>Salin alamat chat</span>
                        </button>
                        <button onClick={() => exportChatAsMarkdown(chat)} className={rowAction}>
                          <Download className="h-4 w-4 text-emerald-400" />
                          <span>Ekspor (.md)</span>
                        </button>
                        <button
                          onClick={() => setConfirmDeleteId(chat.id)}
                          className={`${rowAction} !text-rose-400 hover:!bg-rose-950/40`}
                        >
                          <Trash2 className="h-4 w-4" />
                          <span>Hapus</span>
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <>
      {/* Latar gelap (HP): selalu ada di halaman dan memudar masuk/keluar, tanpa blur yang berat di GPU ponsel */}
      <div className="luna-backdrop" data-open={isOpen} onClick={onToggle} aria-hidden="true" />

      <aside inert={!isOpen} data-open={isOpen} aria-label="Riwayat percakapan" className="luna-sidebar">
        <div className="luna-sidebar-inner">
          <div className="flex h-16 shrink-0 items-center justify-between gap-2 px-4 border-b border-white/[0.08] pt-[env(safe-area-inset-top)] box-content">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center select-none">
                <LunaOrb size={0.3} />
              </div>
              <div className="flex flex-col min-w-0">
                <span className="bg-gradient-to-r from-white via-neutral-200 to-neutral-400 bg-clip-text text-sm font-bold tracking-tight text-transparent leading-tight">
                  Lumi AI
                </span>
                <span className="text-[10.5px] text-neutral-400 font-medium truncate">Gimoy Studio</span>
              </div>
            </div>
            <button
              onClick={onToggle}
              className="flex h-9 w-9 items-center justify-center rounded-xl text-neutral-400 transition-colors hover:bg-white/[0.08] hover:text-white"
              title="Tutup menu"
              aria-label="Tutup menu"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
          </div>

          <div className="space-y-1.5 p-3 pb-2">
            <button
              onClick={onNewChat}
              className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-white hover:bg-neutral-200 px-4 text-[13px] font-semibold text-neutral-950 transition-colors active:scale-[0.98]"
            >
              <Plus className="h-4 w-4" />
              <span>Obrolan baru</span>
            </button>
            <div className="grid grid-cols-2 gap-1.5">
              <Link
                to="/artefak"
                onNavigate={onOpenArtifacts}
                aria-current={isArtifactsActive ? 'page' : undefined}
                className={`flex h-9 items-center justify-center gap-1.5 rounded-xl border px-2.5 text-[12.5px] font-medium transition-colors active:scale-[0.98] ${
                  isArtifactsActive
                    ? 'border-white/35 bg-white/[0.12] text-white'
                    : 'border-white/[0.09] bg-white/[0.03] text-neutral-200 hover:border-white/25 hover:bg-white/[0.08]'
                }`}
              >
                <ArtifactIcon className="h-4 w-4 text-neutral-300 shrink-0" />
                <span className="truncate">Artefak</span>
              </Link>
              <Link
                to="/perpustakaan"
                onNavigate={onOpenLibrary}
                aria-current={isLibraryActive ? 'page' : undefined}
                className={`flex h-9 items-center justify-center gap-1.5 rounded-xl border px-2.5 text-[12.5px] font-medium transition-colors active:scale-[0.98] ${
                  isLibraryActive
                    ? 'border-white/35 bg-white/[0.12] text-white'
                    : 'border-white/[0.09] bg-white/[0.03] text-neutral-200 hover:border-white/25 hover:bg-white/[0.08]'
                }`}
              >
                <LibraryIcon className="h-4 w-4 text-neutral-300 shrink-0" />
                <span className="truncate">Perpustakaan</span>
              </Link>
            </div>
          </div>

          <div className="px-3 pb-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-500" />
              <input
                type="search"
                placeholder="Cari percakapan..."
                aria-label="Cari percakapan"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-9 w-full rounded-xl bg-white/[0.04] pl-10 pr-9 text-base sm:text-xs text-neutral-200 placeholder-neutral-500 outline-none border border-white/[0.09] focus:border-white/35 transition-colors [&::-webkit-search-cancel-button]:hidden"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-neutral-400 hover:text-white"
                  aria-label="Hapus pencarian"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <nav className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-2 py-1 scrollbar-thin">
            {filtered.length === 0 ? (
              <div className="flex flex-col items-center justify-center p-6 text-center text-xs text-neutral-500">
                <MessageSquare className="h-8 w-8 mb-2 opacity-30 text-neutral-300" />
                <span>{query ? 'Tidak ada percakapan yang cocok' : 'Belum ada riwayat percakapan. Mulai obrolan baru dengan Lumi!'}</span>
              </div>
            ) : (
              <>
                {renderGroup('Disematkan', pinned)}
                {renderGroup('Hari ini', today)}
                {renderGroup('Kemarin', yesterday)}
                {renderGroup('7 hari terakhir', week)}
                {renderGroup('Lebih lama', older)}
              </>
            )}
          </nav>

          <div className="shrink-0 border-t border-white/[0.08] bg-[#040508]/95 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {currentUser.uid ? (
              <div className="flex items-center justify-between gap-1">
                <button
                  className="flex items-center gap-2.5 rounded-lg p-1.5 hover:bg-neutral-800/60 transition-colors flex-1 min-w-0 text-left cursor-pointer"
                  onClick={onOpenSettings}
                  aria-label="Buka pengaturan akun"
                  title="Akun Google terhubung ke Database"
                >
                  <UserAvatar user={currentUser} className="h-8 w-8" ringClassName="ring-1 ring-white/30" />
                  <div className="min-w-0 flex-1">
                    <div className="break-words text-xs font-semibold text-neutral-200 flex items-center gap-1.5">
                      <span>{currentUser.displayName}</span>
                    </div>
                    <div className="text-[10px] text-emerald-400 flex items-center gap-1">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400"></span>
                      <span>Google Sync</span>
                    </div>
                  </div>
                </button>

                <button
                  onClick={onOpenSettings}
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-neutral-400 hover:bg-neutral-800 hover:text-white cursor-pointer"
                  title="Pengaturan"
                  aria-label="Pengaturan"
                >
                  <Settings className="h-4 w-4" />
                </button>
                <button
                  onClick={onLogout}
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-neutral-400 hover:bg-neutral-800 hover:text-rose-400 cursor-pointer"
                  title="Keluar dari Akun Google"
                  aria-label="Keluar dari akun Google"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <button
                  onClick={onOpenAuth}
                  className="w-full flex items-center justify-center gap-2 rounded-xl bg-white hover:bg-neutral-100 text-neutral-900 py-2.5 px-3 text-xs font-bold shadow-md transition-all active:scale-[0.98] cursor-pointer"
                  title="Masuk dengan Akun Google untuk sinkronisasi cloud"
                >
                  <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24">
                    <path
                      fill="#4285F4"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                    />
                  </svg>
                  <span>Masuk dengan Google</span>
                </button>
                <div className="flex items-center justify-between px-1 text-[11px] text-neutral-400">
                  <span>Mode Tamu</span>
                  <button
                    onClick={onOpenSettings}
                    className="hover:text-white transition-colors cursor-pointer"
                  >
                    Pengaturan
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </aside>
    </>
  );
};
