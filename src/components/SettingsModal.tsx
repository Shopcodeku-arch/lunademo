import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  Camera,
  Check,
  Database,
  Download,
  ExternalLink,
  Layers,
  Loader2,
  MessageSquare,
  Pin,
  Save,
  Settings2,
  Trash2,
  Upload,
  User,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import type { ChatSummary, ModelVariant, UserProfile } from '../types';
import { getModelDef, LUMI_MODEL_VERSION, MODELS, normalizeModel } from '../models';
import { StorageService } from '../services/storage';
import { cleanCustomPrompt } from '../utils/persona';
import { downloadFromUrl } from '../utils/download';
import { deviceReducesMotion, getMotionPref, setMotionPref } from '../utils/motion';
import {
  AVATAR_SWATCHES,
  isCustomDataAvatar,
  processAvatarFile,
  safeAvatarColor,
  safeAvatarPhotoURL,
} from '../utils/avatar';
import { ModelIcon } from './icons/LumiIcons';
import { UserAvatar } from './UserAvatar';

type TabId = 'dashboard' | 'profil' | 'pengaturan';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: UserProfile;
  onUpdateUser: (user: UserProfile) => void;
  /** Menghapus seluruh obrolan dari database. Harus menolak (throw) bila gagal; pesannya ditampilkan di jendela ini. */
  onClearHistory: () => void | Promise<void>;
  totalChats: number;
  /** Daftar seluruh ringkasan obrolan pengguna untuk statistik trafik nyata. */
  chats?: ChatSummary[];
  /** Mode model Lumi yang sedang aktif. */
  selectedModel?: ModelVariant;
  /** Jumlah pesan pada obrolan yang sedang dibuka. */
  activeChatMessageCount?: number;
  /** Buka obrolan tertentu langsung dari daftar terbaru di dashboard. */
  onOpenChat?: (chatId: string) => void;
  /** Buka jendela login Google bila pengguna masih dalam Mode Tamu. */
  onRequireAuth?: () => void;
}

const errorMessage = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);

function formatShortDate(ms?: number): string {
  if (!ms || !Number.isFinite(ms)) return '—';
  try {
    return new Date(ms).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
  } catch {
    return '—';
  }
}

function dayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  onUpdateUser,
  onClearHistory,
  totalChats,
  chats = [],
  selectedModel = 'pengetahuan',
  activeChatMessageCount = 0,
  onOpenChat,
  onRequireAuth,
}) => {
  const [tab, setTab] = useState<TabId>('dashboard');
  const [displayName, setDisplayName] = useState(currentUser.displayName);
  const [photoURL, setPhotoURL] = useState<string | undefined>(safeAvatarPhotoURL(currentUser.photoURL));
  const [avatarColor, setAvatarColor] = useState<string>(safeAvatarColor(currentUser.avatarColor));
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const [systemPrompt, setSystemPrompt] = useState(cleanCustomPrompt(currentUser.systemPrompt));
  const [saved, setSaved] = useState(false);
  const [fullMotion, setFullMotion] = useState(() => getMotionPref() === 'full');
  const [isSaving, setIsSaving] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [serverOnline, setServerOnline] = useState<boolean | null>(null);

  // Muat ulang form & cek server setiap kali dibuka
  useEffect(() => {
    if (!isOpen) return;
    setTab('dashboard');
    setDisplayName(currentUser.displayName);
    setPhotoURL(safeAvatarPhotoURL(currentUser.photoURL));
    setAvatarColor(safeAvatarColor(currentUser.avatarColor));
    setPhotoBusy(false);
    setPhotoError(null);
    setSystemPrompt(cleanCustomPrompt(currentUser.systemPrompt));
    setConfirmClear(false);
    setIsClearing(false);
    setError(null);
    setServerOnline(null);
    let alive = true;
    StorageService.checkBackend().then((ok) => alive && setServerOnline(ok));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !isClearing && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, isClearing, onClose]);

  // Seluruh angka trafik dihitung langsung dari data nyata `chats` pengguna
  const stats = useMemo(() => {
    const counts: Record<ModelVariant, number> = { pengetahuan: 0, teman: 0, coder: 0 };
    let pinnedCount = 0;
    let lockedCount = 0;

    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const days: Array<{ key: string; label: string; fullDate: string; count: number; isToday: boolean }> = [];
    const dayIndex = new Map<string, number>();

    for (let i = 6; i >= 0; i--) {
      const d = new Date(todayStart);
      d.setDate(todayStart.getDate() - i);
      const k = dayKey(d);
      dayIndex.set(k, days.length);
      days.push({
        key: k,
        label: d.toLocaleDateString('id-ID', { weekday: 'short' }).replace('.', ''),
        fullDate: d.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'short' }),
        count: 0,
        isToday: i === 0,
      });
    }

    let last7DaysCount = 0;
    let todayCount = 0;

    for (const chat of chats) {
      const variant = normalizeModel(chat.model);
      counts[variant] += 1;
      if (chat.pinned) pinnedCount += 1;
      if (chat.locked) lockedCount += 1;

      const ts = chat.updatedAt || chat.createdAt;
      if (ts && Number.isFinite(ts)) {
        const key = dayKey(new Date(ts));
        const idx = dayIndex.get(key);
        if (idx !== undefined) {
          days[idx].count += 1;
          last7DaysCount += 1;
          if (days[idx].isToday) todayCount += 1;
        }
      }
    }

    const total = Math.max(chats.length, totalChats);
    const maxDay = Math.max(1, ...days.map((d) => d.count));

    const modeRows = MODELS.map((m) => ({
      id: m.id,
      name: m.short,
      fullName: m.name,
      count: counts[m.id],
      pct: chats.length > 0 ? Math.round((counts[m.id] / chats.length) * 100) : 0,
    }));

    const topMode = chats.length > 0
      ? [...modeRows].sort((a, b) => b.count - a.count)[0]
      : null;

    const recent = [...chats]
      .sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0))
      .slice(0, 5);

    return { total, pinnedCount, lockedCount, last7DaysCount, todayCount, days, maxDay, modeRows, topMode, recent };
  }, [chats, totalChats]);

  if (!isOpen) return null;

  const handlePickPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPhotoBusy(true);
    setPhotoError(null);
    try {
      const dataUrl = await processAvatarFile(file);
      setPhotoURL(dataUrl);
    } catch (err) {
      setPhotoError(errorMessage(err, 'Foto tidak dapat diproses. Coba gambar lain.'));
    } finally {
      setPhotoBusy(false);
    }
  };

  const isGuest = !currentUser.uid;

  const handleSave = async () => {
    if (isGuest) {
      onRequireAuth?.();
      return;
    }
    if (!displayName.trim()) return;
    setIsSaving(true);
    setError(null);
    try {
      const updated = await StorageService.updateProfile(currentUser, {
        displayName: displayName.trim(),
        photoURL: photoURL || undefined,
        avatarColor,
        systemPrompt: systemPrompt.trim(),
      });
      onUpdateUser(updated);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (err) {
      console.error('Failed to save settings:', err);
      setError(errorMessage(err, 'Pengaturan belum tersimpan. Coba lagi.'));
    } finally {
      setIsSaving(false);
    }
  };

  const previewUser = {
    photoURL,
    displayName: displayName.trim() || currentUser.displayName || currentUser.username,
    avatarColor,
  };

  const handleExportAll = async () => {
    setIsExporting(true);
    setError(null);
    try {
      const summaries = await StorageService.listChats(currentUser);
      const allChats = (await Promise.all(summaries.map((c) => StorageService.getChat(c.id, currentUser)))).filter(Boolean);
      const blob = new Blob(
        [JSON.stringify({ user: currentUser, chats: allChats, model: LUMI_MODEL_VERSION, exportedAt: new Date().toISOString() }, null, 2)],
        { type: 'application/json' }
      );
      const url = URL.createObjectURL(blob);
      await downloadFromUrl(url, `backup_lumi_${currentUser.username}_${Date.now()}.json`);
      setTimeout(() => URL.revokeObjectURL(url), 15_000);
    } catch (err) {
      console.error('Export error:', err);
      setError(errorMessage(err, 'Cadangan gagal dibuat. Coba lagi.'));
    } finally {
      setIsExporting(false);
    }
  };

  const handleClear = async () => {
    setIsClearing(true);
    setError(null);
    try {
      await onClearHistory();
      setConfirmClear(false);
      onClose();
    } catch (err) {
      setError(errorMessage(err, 'Riwayat belum terhapus dari database. Coba lagi.'));
    } finally {
      setIsClearing(false);
    }
  };

  const activeModeDef = getModelDef(selectedModel);
  const field =
    'w-full rounded-xl bg-[#06070b] border border-white/[0.12] px-3.5 py-2.5 text-base sm:text-sm text-[#f4f5f8] outline-none focus:border-white/40 transition-colors';

  const tabs: Array<{ id: TabId; label: string; Icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'dashboard', label: 'Dashboard', Icon: BarChart3 },
    { id: 'profil', label: 'Profil & AI', Icon: User },
    { id: 'pengaturan', label: 'Pengaturan', Icon: Settings2 },
  ];

  return (
    <div
      className="fade-in fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-md sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="w-full sm:max-w-2xl overflow-hidden rounded-t-3xl sm:rounded-3xl border border-white/[0.12] bg-[#0a0b10] shadow-[0_24px_80px_rgba(0,0,0,0.85)] text-[#f4f5f8] max-h-[92dvh] flex flex-col">
        {/* Header Profil */}
        <div className="shrink-0 border-b border-white/[0.08] bg-gradient-to-b from-white/[0.04] to-transparent px-5 sm:px-6 pt-5 pb-0">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3.5 min-w-0">
              <button
                type="button"
                onClick={() => setTab('profil')}
                className="group relative shrink-0 rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-white/50 cursor-pointer"
                title="Ubah foto profil"
                aria-label="Ubah foto profil"
              >
                <UserAvatar
                  user={previewUser}
                  className="h-12 w-12"
                  textClassName="text-base"
                  ringClassName="ring-1 ring-white/30 group-hover:ring-white/60 transition-all"
                />
                <span
                  aria-hidden="true"
                  className="absolute inset-0 flex items-center justify-center rounded-full bg-black/55 opacity-0 group-hover:opacity-100 transition-opacity"
                >
                  <Camera className="h-4 w-4 text-white" />
                </span>
                <span
                  aria-hidden="true"
                  className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-[#0a0b10] ${
                    serverOnline === false ? 'bg-rose-400' : 'bg-emerald-400'
                  }`}
                />
              </button>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 id="settings-title" className="truncate text-base sm:text-lg font-bold tracking-tight text-white">
                    {currentUser.displayName || currentUser.username}
                  </h3>
                  <span className="inline-flex items-center gap-1 rounded-full border border-white/[0.14] bg-white/[0.06] px-2 py-0.5 font-mono text-[10px] font-medium text-neutral-200">
                    {LUMI_MODEL_VERSION}
                  </span>
                </div>
                <p className="mt-0.5 truncate text-xs text-neutral-400">
                  @{currentUser.username}
                  {currentUser.createdAt ? ` · Bergabung ${formatShortDate(currentUser.createdAt)}` : ''}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-neutral-400 hover:bg-white/[0.08] hover:text-white transition-colors"
              aria-label="Tutup dashboard profil"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Underline Tabs */}
          <div className="mt-4 flex items-center gap-1 sm:gap-2 overflow-x-auto no-scrollbar" role="tablist">
            {tabs.map(({ id, label, Icon }) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTab(id)}
                  className={`relative flex items-center gap-1.5 px-3 py-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    active ? 'text-white' : 'text-neutral-400 hover:text-neutral-200'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{label}</span>
                  {active && (
                    <motion.span
                      layoutId="lumi-profile-tab-underline"
                      transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                      className="absolute left-0 right-0 bottom-0 h-[2px] rounded-full bg-white"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Isi Tab */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 sm:p-6 space-y-5 scrollbar-thin">
          {tab === 'dashboard' && (
            <>
              {/* KPI Ringkas (semua dari data nyata) */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
                <div className="rounded-2xl border border-white/[0.09] bg-[#06070b]/90 p-3.5">
                  <div className="flex items-center justify-between text-[11px] text-neutral-400">
                    <span>Total Obrolan</span>
                    <MessageSquare className="h-3.5 w-3.5 text-neutral-500" />
                  </div>
                  <div className="mt-2 font-mono text-2xl font-bold tracking-tight text-white">
                    {stats.total}
                  </div>
                  <div className="mt-0.5 text-[10.5px] text-neutral-500">
                    {stats.pinnedCount > 0 ? `${stats.pinnedCount} disematkan` : 'Tersimpan di akun'}
                  </div>
                </div>

                <div className="rounded-2xl border border-white/[0.09] bg-[#06070b]/90 p-3.5">
                  <div className="flex items-center justify-between text-[11px] text-neutral-400">
                    <span>Aktif 7 Hari</span>
                    <Activity className="h-3.5 w-3.5 text-neutral-500" />
                  </div>
                  <div className="mt-2 font-mono text-2xl font-bold tracking-tight text-white">
                    {stats.last7DaysCount}
                  </div>
                  <div className="mt-0.5 text-[10.5px] text-neutral-500">
                    {stats.todayCount} aktif hari ini
                  </div>
                </div>

                <div className="rounded-2xl border border-white/[0.09] bg-[#06070b]/90 p-3.5">
                  <div className="flex items-center justify-between text-[11px] text-neutral-400">
                    <span>Mode Favorit</span>
                    {stats.topMode ? (
                      <ModelIcon model={stats.topMode.id} className="h-3.5 w-3.5 text-neutral-300" />
                    ) : (
                      <ModelIcon model={activeModeDef.id} className="h-3.5 w-3.5 text-neutral-500" />
                    )}
                  </div>
                  <div className="mt-2 truncate text-lg font-bold tracking-tight text-white leading-8">
                    {stats.topMode ? stats.topMode.name : activeModeDef.short}
                  </div>
                  <div className="mt-0.5 text-[10.5px] text-neutral-500">
                    {stats.topMode ? `${stats.topMode.pct}% dari sesi` : 'Mode aktif saat ini'}
                  </div>
                </div>

                <div className="rounded-2xl border border-white/[0.09] bg-[#06070b]/90 p-3.5">
                  <div className="flex items-center justify-between text-[11px] text-neutral-400">
                    <span>Sesi Dibuka</span>
                    <Database className="h-3.5 w-3.5 text-neutral-500" />
                  </div>
                  <div className="mt-2 font-mono text-2xl font-bold tracking-tight text-white">
                    {activeChatMessageCount}
                  </div>
                  <div className="mt-0.5 text-[10.5px] text-neutral-500">
                    Pesan di obrolan aktif
                  </div>
                </div>
              </div>

              {/* Grafik Trafik 7 Hari */}
              <div className="rounded-2xl border border-white/[0.09] bg-[#06070b]/90 p-4">
                <div className="flex items-center justify-between gap-2 mb-4">
                  <div>
                    <h4 className="text-xs font-semibold text-white">Trafik Aktivitas 7 Hari Terakhir</h4>
                    <p className="text-[11px] text-neutral-500">Jumlah sesi obrolan yang aktif per hari</p>
                  </div>
                  <span className="rounded-full border border-white/[0.10] bg-white/[0.04] px-2.5 py-0.5 font-mono text-[10.5px] text-neutral-300">
                    {stats.last7DaysCount} sesi
                  </span>
                </div>

                <div className="flex items-end justify-between gap-2 h-28 pt-2">
                  {stats.days.map((day) => {
                    const heightPct = day.count > 0 ? Math.max(14, Math.round((day.count / stats.maxDay) * 100)) : 5;
                    return (
                      <div
                        key={day.key}
                        className="flex flex-1 flex-col items-center justify-end gap-1.5 h-full group"
                        title={`${day.fullDate}: ${day.count} sesi aktif`}
                      >
                        <span className="text-[10px] font-mono text-neutral-500 group-hover:text-white transition-colors tabular-nums">
                          {day.count > 0 ? day.count : ''}
                        </span>
                        <div className="relative w-full max-w-[34px] flex-1 flex items-end rounded-md bg-white/[0.03] overflow-hidden">
                          <div
                            className={`w-full rounded-md transition-all duration-500 ${
                              day.count > 0
                                ? day.isToday
                                  ? 'bg-gradient-to-t from-neutral-400 to-white'
                                  : 'bg-gradient-to-t from-neutral-700 to-neutral-300'
                                : 'bg-white/[0.06]'
                            }`}
                            style={{ height: `${heightPct}%` }}
                          />
                        </div>
                        <span
                          className={`text-[10.5px] capitalize ${
                            day.isToday ? 'font-semibold text-white' : 'text-neutral-500'
                          }`}
                        >
                          {day.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Distribusi Mode Lumi */}
              <div className="rounded-2xl border border-white/[0.09] bg-[#06070b]/90 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-semibold text-white">Distribusi Mode ({LUMI_MODEL_VERSION})</h4>
                    <p className="text-[11px] text-neutral-500">Proporsi penggunaan ketiga mode Lumi di akunmu</p>
                  </div>
                  <span className="text-[10.5px] font-medium text-neutral-300">
                    Aktif: {activeModeDef.short}
                  </span>
                </div>

                <div className="space-y-3 pt-1">
                  {stats.modeRows.map((row) => {
                    const isCurrent = row.id === selectedModel;
                    return (
                      <div key={row.id} className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <div className="flex items-center gap-2 min-w-0">
                            <ModelIcon
                              model={row.id}
                              className={`h-4 w-4 shrink-0 ${isCurrent ? 'text-white' : 'text-neutral-400'}`}
                            />
                            <span className={`font-medium truncate ${isCurrent ? 'text-white' : 'text-neutral-300'}`}>
                              {row.fullName}
                            </span>
                            {isCurrent && (
                              <span className="rounded-full border border-white/20 bg-white/[0.08] px-1.5 py-0 text-[9.5px] font-medium text-neutral-200">
                                Aktif
                              </span>
                            )}
                          </div>
                          <span className="font-mono text-[11px] text-neutral-400 tabular-nums shrink-0">
                            {row.count} sesi · {row.pct}%
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-white/[0.06] overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-500 ${
                              isCurrent ? 'bg-white' : 'bg-neutral-500'
                            }`}
                            style={{ width: `${row.pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Obrolan Terbaru */}
              {stats.recent.length > 0 && (
                <div className="rounded-2xl border border-white/[0.09] bg-[#06070b]/90 p-4">
                  <h4 className="text-xs font-semibold text-white mb-2.5">Aktivitas Obrolan Terbaru</h4>
                  <div className="divide-y divide-white/[0.06]">
                    {stats.recent.map((chat) => {
                      const variant = normalizeModel(chat.model);
                      return (
                        <button
                          key={chat.id}
                          type="button"
                          onClick={() => onOpenChat?.(chat.id)}
                          className="group flex w-full items-center gap-3 py-2.5 text-left transition-colors hover:bg-white/[0.03] rounded-lg px-1.5 -mx-1.5"
                        >
                          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-white/[0.08] bg-white/[0.04] text-neutral-300 group-hover:text-white">
                            <ModelIcon model={variant} className="h-3.5 w-3.5" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-1.5">
                              <span className="truncate text-xs font-medium text-neutral-200 group-hover:text-white">
                                {chat.title || 'Obrolan tanpa judul'}
                              </span>
                              {chat.pinned && <Pin className="h-3 w-3 shrink-0 text-neutral-400" />}
                            </span>
                            <span className="block text-[10.5px] text-neutral-500">
                              {getModelDef(variant).name} · {formatShortDate(chat.updatedAt || chat.createdAt)}
                            </span>
                          </span>
                          <ExternalLink className="h-3.5 w-3.5 shrink-0 text-neutral-600 group-hover:text-neutral-300 transition-colors" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Status singkat server & akun */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/[0.08] bg-white/[0.02] px-4 py-3 text-xs">
                <span className="text-neutral-400">
                  Terakhir masuk: <span className="text-neutral-200">{formatShortDate(currentUser.lastLoginAt)}</span>
                </span>
                <span
                  className={`flex items-center gap-1.5 font-medium ${
                    serverOnline === null ? 'text-neutral-400' : serverOnline ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  <Database className="h-3.5 w-3.5" />
                  {serverOnline === null ? 'Memeriksa server...' : serverOnline ? 'Server tersambung' : 'Server tidak tersambung'}
                </span>
              </div>
            </>
          )}

          {tab === 'profil' && (
            <>
              {isGuest && (
                <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-white/[0.10] bg-white/[0.03] px-4 py-3 text-xs">
                  <span className="text-neutral-300 leading-relaxed">
                    Pratinjau Mode Tamu — masuk dengan Google untuk menyimpan foto &amp; nama ke akun.
                  </span>
                  {onRequireAuth && (
                    <button
                      type="button"
                      onClick={onRequireAuth}
                      className="shrink-0 rounded-full bg-white px-3.5 py-1.5 text-[11px] font-bold text-neutral-950 transition-colors hover:bg-neutral-200 active:scale-95 cursor-pointer"
                    >
                      Masuk
                    </button>
                  )}
                </div>
              )}

              <section className="space-y-4">
                <h4 className="text-xs font-semibold text-neutral-400">Foto Profil</h4>

                <div className="rounded-2xl border border-white/[0.10] bg-[#06070b]/95 p-4 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                    <div className="relative self-center sm:self-auto shrink-0">
                      <div className="rounded-full p-1 bg-gradient-to-tr from-white/15 via-white/30 to-white/10">
                        <UserAvatar
                          user={previewUser}
                          className="h-20 w-20"
                          textClassName="text-2xl"
                          ringClassName="ring-2 ring-[#06070b]"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => photoInputRef.current?.click()}
                        disabled={photoBusy}
                        className="absolute bottom-0 right-0 flex h-8 w-8 items-center justify-center rounded-full border border-white/20 bg-[#141720] text-white shadow-lg transition-all hover:bg-white hover:text-neutral-950 active:scale-95 disabled:opacity-60 cursor-pointer"
                        aria-label="Unggah foto profil"
                        title="Unggah foto profil"
                      >
                        {photoBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Camera className="h-3.5 w-3.5" />}
                      </button>
                      <input
                        ref={photoInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={handlePickPhoto}
                        className="hidden"
                      />
                    </div>

                    <div className="min-w-0 flex-1 text-center sm:text-left space-y-2">
                      <div>
                        <div className="text-sm font-semibold text-white">
                          {isCustomDataAvatar(photoURL)
                            ? 'Foto Profil Kustom'
                            : photoURL
                              ? 'Foto Profil Akun'
                              : 'Avatar Inisial'}
                        </div>
                        <p className="mt-0.5 text-[11px] leading-relaxed text-neutral-400">
                          Unggah foto JPG, PNG, atau WebP — otomatis dipotong rapi menjadi lingkaran HD ringan.
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                        <button
                          type="button"
                          onClick={() => photoInputRef.current?.click()}
                          disabled={photoBusy}
                          className="inline-flex h-8.5 items-center gap-1.5 rounded-full bg-white px-3.5 text-[11.5px] font-semibold text-neutral-950 transition-colors hover:bg-neutral-200 active:scale-95 disabled:opacity-60 cursor-pointer"
                        >
                          {photoBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                          <span>{photoBusy ? 'Memproses...' : 'Unggah foto'}</span>
                        </button>

                        {photoURL && (
                          <button
                            type="button"
                            onClick={() => {
                              setPhotoURL(undefined);
                              setPhotoError(null);
                            }}
                            disabled={photoBusy}
                            className="inline-flex h-8.5 items-center gap-1.5 rounded-full border border-white/[0.12] bg-white/[0.04] px-3 text-[11.5px] font-medium text-neutral-300 transition-colors hover:border-white/25 hover:bg-white/[0.09] hover:text-white active:scale-95 disabled:opacity-60 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Pakai inisial</span>
                          </button>
                        )}
                      </div>

                      {photoError && (
                        <p role="alert" className="text-[11px] text-rose-300">
                          {photoError}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Pilihan warna tema avatar inisial */}
                  <div className="border-t border-white/[0.07] pt-3.5">
                    <div className="flex items-center justify-between gap-2 mb-2.5">
                      <span className="text-[11px] font-medium text-neutral-400">
                        Warna tema avatar inisial
                      </span>
                      <span className="text-[10.5px] text-neutral-500">
                        {photoURL ? 'Aktif bila foto dihapus' : AVATAR_SWATCHES.find((s) => s.hex.toLowerCase() === avatarColor.toLowerCase())?.label || 'Kustom'}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      {AVATAR_SWATCHES.map((swatch) => {
                        const selected = avatarColor.toLowerCase() === swatch.hex.toLowerCase();
                        return (
                          <button
                            key={swatch.id}
                            type="button"
                            onClick={() => {
                              setAvatarColor(swatch.hex);
                              if (photoURL) setPhotoURL(undefined);
                            }}
                            aria-label={`Pilih warna avatar ${swatch.label}`}
                            aria-pressed={selected && !photoURL}
                            title={swatch.label}
                            className={`relative h-8 w-8 rounded-full transition-all active:scale-90 cursor-pointer ${
                              selected && !photoURL
                                ? 'ring-2 ring-white ring-offset-2 ring-offset-[#06070b]'
                                : 'ring-1 ring-white/20 hover:ring-white/50'
                            }`}
                            style={{
                              background: `radial-gradient(circle at 30% 24%, color-mix(in srgb, ${swatch.hex} 68%, #ffffff 32%) 0%, ${swatch.hex} 58%, #05060a 100%)`,
                            }}
                          >
                            {selected && !photoURL && (
                              <Check className="absolute inset-0 m-auto h-3.5 w-3.5 text-white drop-shadow" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-medium text-neutral-400 mb-1">Email Google / Akun</span>
                  <div className="text-xs font-mono text-neutral-200 bg-[#06070b] border border-white/[0.10] rounded-xl px-3.5 py-2.5 select-all">
                    {currentUser.email || currentUser.username}
                  </div>
                </div>
                <div>
                  <label htmlFor="set-name" className="block text-xs font-medium text-neutral-300 mb-1">
                    Nama tampilan (dipakai Lumi menyapa Anda)
                  </label>
                  <input
                    id="set-name"
                    type="text"
                    value={displayName}
                    maxLength={60}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className={field}
                  />
                </div>
                <p className="text-[11px] text-neutral-500">
                  Lumi mengenali nama Anda dan membaca {stats.total} ringkasan riwayat obrolan di akun ini.{' '}
                  {isGuest ? (
                    <>Masuk dengan Google untuk menyimpan perubahan.</>
                  ) : (
                    <>
                      Klik <strong className="text-neutral-300">Simpan</strong> untuk menerapkan perubahan.
                    </>
                  )}
                </p>
              </section>

              <section className="space-y-3 border-t border-white/[0.08] pt-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-semibold text-neutral-400">Persona AI</h4>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.12] bg-white/[0.05] px-2.5 py-0.5 text-[11px] font-mono text-neutral-200">
                    {LUMI_MODEL_VERSION} · Gimoy Studio
                  </span>
                </div>
                <div>
                  <label htmlFor="set-prompt" className="block text-xs font-medium text-neutral-300 mb-1">
                    Instruksi tambahan
                  </label>
                  <textarea
                    id="set-prompt"
                    value={systemPrompt}
                    maxLength={2000}
                    onChange={(e) => setSystemPrompt(e.target.value)}
                    rows={4}
                    className={`${field} text-sm sm:text-xs leading-relaxed resize-none`}
                    placeholder="Contoh: Jawab dengan ringkas dan beri contoh dari dunia kerja."
                  />
                  <p className="mt-1 text-[11px] text-neutral-400">
                    Diterapkan pada setiap jawaban baru di ketiga mode {LUMI_MODEL_VERSION}. Kosongkan untuk memakai bawaan Lumi.
                  </p>
                </div>
              </section>
            </>
          )}

          {tab === 'pengaturan' && (
            <>
              <section className="space-y-3">
                <h4 className="text-xs font-semibold text-neutral-400">Tampilan & Gerak</h4>
                <div className="flex items-start justify-between gap-4 rounded-2xl border border-white/[0.09] bg-[#06070b]/90 p-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-neutral-200">
                      <Layers className="h-3.5 w-3.5 text-neutral-200" aria-hidden="true" />
                      Animasi penuh
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-neutral-400">
                      {deviceReducesMotion()
                        ? 'Perangkatmu meminta gerakan dikurangi, jadi Lumi hanya menampilkan animasi penting (pemuat, mengetik). Nyalakan untuk animasi lengkap.'
                        : 'Tampilkan semua animasi: geser bilah sisi, pesan masuk, dan animasi Black Hole 3D.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={fullMotion}
                    aria-label="Animasi penuh"
                    data-testid="motion-switch"
                    onClick={() => {
                      const next = !fullMotion;
                      setFullMotion(next);
                      setMotionPref(next ? 'full' : 'auto');
                    }}
                    className={`relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors ${
                      fullMotion ? 'bg-white' : 'bg-neutral-700'
                    }`}
                  >
                    <span
                      className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full shadow transition-transform ${
                        fullMotion ? 'translate-x-5 bg-neutral-950' : 'translate-x-0 bg-white'
                      }`}
                    />
                  </button>
                </div>
              </section>

              <section className="space-y-3 border-t border-white/[0.08] pt-5">
                <h4 className="text-xs font-semibold text-neutral-400">Data & Riwayat</h4>
                <div className="rounded-2xl bg-[#06070b]/90 border border-white/[0.09] p-4 space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-neutral-400">Model aktif</span>
                    <span className="font-mono font-semibold text-white">{LUMI_MODEL_VERSION}</span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-neutral-400">Obrolan tersimpan</span>
                    <span className="font-semibold text-white font-mono">{stats.total} sesi</span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-neutral-400">Server Lumi (AI & alat)</span>
                    <span
                      className={`flex items-center gap-1.5 font-medium ${
                        serverOnline === null ? 'text-neutral-400' : serverOnline ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      <Database className="h-3 w-3" />
                      {serverOnline === null ? 'Memeriksa...' : serverOnline ? 'Tersambung' : 'Tidak tersambung'}
                    </span>
                  </div>

                  <div className="pt-1 flex flex-col sm:flex-row gap-2">
                    <button
                      type="button"
                      onClick={handleExportAll}
                      disabled={isExporting || isClearing}
                      className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border border-neutral-700 bg-neutral-800/80 px-3 text-xs font-medium text-neutral-200 hover:bg-neutral-700 transition-colors disabled:opacity-60"
                    >
                      {isExporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5 text-neutral-200" />}
                      <span>{isExporting ? 'Menyiapkan...' : 'Cadangkan (JSON)'}</span>
                    </button>

                    {confirmClear ? (
                      <div className="flex flex-1 items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleClear()}
                          disabled={isClearing}
                          className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-3 text-xs font-semibold text-white hover:bg-rose-500 transition-colors disabled:cursor-wait disabled:opacity-70"
                        >
                          {isClearing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                          <span>{isClearing ? 'Menghapus...' : error ? 'Coba lagi' : 'Ya, hapus semua'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmClear(false);
                            setError(null);
                          }}
                          disabled={isClearing}
                          className="h-10 rounded-xl border border-neutral-700 bg-neutral-800 px-3 text-xs font-medium text-neutral-300 hover:bg-neutral-700 transition-colors disabled:opacity-50"
                        >
                          Batal
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setError(null);
                          setConfirmClear(true);
                        }}
                        disabled={totalChats === 0}
                        className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border border-rose-900/60 bg-rose-950/20 px-3 text-xs font-medium text-rose-400 hover:bg-rose-900/40 transition-colors disabled:opacity-40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Kosongkan riwayat</span>
                      </button>
                    )}
                  </div>
                  {confirmClear && (
                    <p className="text-[11px] leading-relaxed text-neutral-400">
                      Semua obrolan beserta pesan, gambar, berkas, dan tautan publiknya dihapus permanen dari database. Tindakan ini tidak dapat dibatalkan.
                    </p>
                  )}
                  {error && (
                    <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] leading-relaxed text-rose-200">
                      {error}
                    </p>
                  )}
                </div>
              </section>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] px-5 sm:px-6 py-3 bg-[#06070b] pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <span className="text-[11px] text-neutral-400" role="status">
            {saved ? (
              <span className="text-emerald-400 flex items-center gap-1">
                <Check className="h-3.5 w-3.5" /> Tersimpan
              </span>
            ) : (
              `@${currentUser.username} · ${LUMI_MODEL_VERSION}`
            )}
          </span>
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="h-10 rounded-xl px-4 text-xs font-medium text-neutral-400 hover:bg-neutral-800 hover:text-white transition-colors"
            >
              Tutup
            </button>
            {isGuest && onRequireAuth ? (
              <button
                type="button"
                onClick={onRequireAuth}
                className="flex h-10 items-center gap-1.5 rounded-xl bg-white hover:bg-neutral-200 px-5 text-xs font-bold text-neutral-950 shadow transition-colors cursor-pointer"
              >
                <span>Masuk untuk simpan</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSave}
                disabled={isSaving || !displayName.trim()}
                className="flex h-10 items-center gap-1.5 rounded-xl bg-white hover:bg-neutral-200 px-5 text-xs font-bold text-neutral-950 shadow transition-colors disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{isSaving ? 'Menyimpan...' : 'Simpan'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
