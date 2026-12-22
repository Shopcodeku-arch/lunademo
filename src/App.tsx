import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, Info, Link2, Plus, Share2, SquarePen, TriangleAlert, X } from 'lucide-react';
import type {
  AttachedFile,
  AttachedImage,
  ChatFileAttachment,
  ChatMessage,
  ChatSession,
  ChatSummary,
  ModelVariant,
  SendOptions,
  UserProfile,
} from './types';
import { Sidebar } from './components/Sidebar';
import { ChatView } from './components/ChatView';
import { ChatInput } from './components/ChatInput';
import { AuthModal } from './components/AuthModal';
import { SettingsModal } from './components/SettingsModal';
import { CodingSwitchModal } from './components/CodingSwitchModal';
import { UserAvatar } from './components/UserAvatar';
import { ShareModal } from './components/ShareModal';
import { EngineModelSwitcher } from './components/EngineModelSwitcher';
import { useLocation, navigate, isLibraryPath, isArtifactsPath } from './utils/router';
import { setPageMeta } from './utils/pageMeta';
import { chatPath, chatUrl, MISSING_CHAT_MESSAGE, NEW_CHAT_PATH, parseChatRoute } from './utils/chatRoutes';
import { contextForReply, lastUserIndex, planSwitchNote, switchNoteText } from './utils/chatContext';
import { applyStepEvent, finishAllSteps, planSteps, type StepItem } from './utils/processSteps';
import { copyText } from './utils/clipboard';
import { loadUserLocation } from './utils/geo';
import { lockMessage, type SafetyCategory } from './shared/safety';
import { StorageService, createDefaultUser } from './services/storage';
import { isCodingRequest } from './utils/codeDetector';
import {
  lockCategoryFrom,
  needsRealtime,
  PolicyError,
  streamLunaChat,
  suggestedModelFrom,
  type LunaChatResult,
} from './services/lunaAI';
import { shouldThink, type PromptUser } from './services/lunaPrompt';
import { detectTool, runRemoveBgTool, runTikTokTool, type ToolKind, type ToolResult } from './services/chatTools';
import { makeMessageDurable, type PendingMedia } from './services/messageMedia';
import { friendlyFirebaseError, getFirebaseUser, signOutFirebase, subscribeAuth } from './services/firebase';
import { resolveAttachment } from './utils/attachment';
import { cleanCustomPrompt } from './utils/persona';
import { createSmoothStream } from './utils/smoothStream';
import { DEFAULT_ENGINE_MODEL_ID, DEFAULT_MODEL, getEngineModelDef, getModelDef, normalizeModel } from './models';

// Halaman berat dimuat hanya saat dibuka, supaya layar obrolan tampil lebih cepat
const Library = lazy(() => import('./library/Library').then((m) => ({ default: m.Library })));
const ArtifactsView = lazy(() => import('./components/ArtifactsView').then((m) => ({ default: m.ArtifactsView })));
const SharedChatView = lazy(() => import('./components/SharedChatView').then((m) => ({ default: m.SharedChatView })));
// Slide "Update terbaru" memuat ilustrasi Perpustakaan; dimuat belakangan agar tidak membebani layar obrolan
const WhatsNew = lazy(() => import('./library/WhatsNew').then((m) => ({ default: m.WhatsNew })));

const MODEL_STORAGE_KEY = 'luna_model';
const ENGINE_STORAGE_KEY = 'lumi_engine_model';

function readStoredEngine(): string {
  try {
    return getEngineModelDef(localStorage.getItem(ENGINE_STORAGE_KEY)).id;
  } catch {
    return DEFAULT_ENGINE_MODEL_ID;
  }
}

interface Banner {
  kind: 'error' | 'info' | 'warning';
  text: string;
  /** Tombol aksi opsional di pemberitahuan (mis. "Coba lagi"). */
  action?: { label: string; run: () => void };
}

interface ReplyContext {
  chatId: string;
  user: UserProfile;
  userMsg: ChatMessage;
  /** Pesan yang boleh dilihat Luna sebelum pesan pengguna ini (sudah dipotong setelah pergantian model). */
  history: ChatMessage[];
  model: ModelVariant;
  /** Model berganti tepat sebelum pertanyaan ini dan Luna belum menjawab apa pun sejak itu. */
  switchedFrom?: ModelVariant;
  /** Waktu pesan jawaban: selalu sesudah pesan terakhir di obrolan (urutan di database mengikuti waktu ini). */
  createdAt: number;
}

interface PendingSend {
  text: string;
  options?: SendOptions;
}

function readStoredModel(): ModelVariant {
  try {
    return normalizeModel(localStorage.getItem(MODEL_STORAGE_KEY));
  } catch {
    return DEFAULT_MODEL;
  }
}

function newId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

const isAbortError = (err: unknown) => (err as any)?.name === 'AbortError';

/** Stempel waktu pesan berikutnya: selalu lebih besar dari semua pesan yang ada (urutan di database mengikuti createdAt). */
function nextStamp(messages: ChatMessage[] | undefined): number {
  let latest = 0;
  for (const m of messages ?? []) if (m.createdAt > latest) latest = m.createdAt;
  return Math.max(Date.now(), latest + 1);
}

const BANNER_STYLE: Record<Banner['kind'], string> = {
  error: 'border-rose-800/80 bg-rose-950/90 text-rose-200',
  warning: 'border-amber-600/60 bg-amber-950/90 text-amber-100',
  info: 'border-white/15 bg-[#101218]/92 text-neutral-100',
};

function toMessageFile(attached: AttachedFile): ChatFileAttachment {
  const { file: _file, ...meta } = attached;
  return meta;
}

function errorText(err: unknown): string {
  const code = String((err as any)?.code || '');
  if (code || (err as any)?.name === 'FirestoreOpError') return friendlyFirebaseError(err);
  return err instanceof Error && err.message ? err.message : 'Terjadi kendala tak terduga. Coba lagi.';
}

/** Gambar yang bisa dikirim ke AI: data URL atau tautan https (bukan blob:). */
function sendableImage(url?: string): string | undefined {
  return url && !url.startsWith('blob:') && !url.startsWith('data:image/svg') ? url : undefined;
}

/** Judul obrolan yang dikunci sejak pesan pertamanya (supaya teks pelanggaran tidak tampil di riwayat). */
const LOCKED_TITLE = 'Percakapan dikunci';
/** Catatan berpikir tampil paling sering sekali tiap ~120 ms (bukan tiap potongan) supaya layar tetap mulus. */
const THINK_PATCH_MS = 120;

interface ReplyPlan {
  steps: StepItem[];
  think: boolean;
}

/** Rencana langkah proses untuk satu jawaban AI. Langkah 1 (menganalisis) langsung aktif begitu pertanyaan terkirim. */
function planReplySteps(ctx: Pick<ReplyContext, 'userMsg' | 'history' | 'model'>): ReplyPlan {
  const { file, text } = resolveAttachment(ctx.userMsg);
  const hasImage = Boolean(sendableImage(ctx.userMsg.imageUrl));
  const hasFile = Boolean(file);
  const think = shouldThink({ text, model: ctx.model, hasFile, hasImage });
  let steps = planSteps({
    model: ctx.model,
    realtime: needsRealtime(text),
    hasImage,
    hasFile,
    hasHistory: ctx.history.length > 0,
    think,
  });
  steps = applyStepEvent(steps, { id: 'analyze', status: 'start' }, ctx.model);
  if (hasImage || hasFile) steps = applyStepEvent(steps, { id: 'attachment', status: 'start' }, ctx.model);
  return { steps, think };
}

export default function App() {
  const { pathname, search } = useLocation();
  const inLibrary = isLibraryPath(pathname);
  const inArtifacts = isArtifactsPath(pathname);
  // Halaman publik percakapan yang dibagikan: /s/{id}
  const sharedId = pathname.match(/^\/s\/([A-Za-z0-9]{8,40})$/)?.[1];
  const inShared = Boolean(sharedId);
  const inSpecialPage = inLibrary || inArtifacts || inShared; // bukan layar obrolan biasa
  // Alamat layar obrolan: /new (baru), /chat/{id} (tersimpan; /c/{id} dialihkan)
  const route = parseChatRoute(pathname);
  const routeChatId = !inSpecialPage && route.kind === 'chat' ? route.id : null;

  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [activeChat, setActiveChat] = useState<ChatSession | null>(null);
  const [selectedModel, setSelectedModel] = useState<ModelVariant>(readStoredModel);
  const [selectedEngineId, setSelectedEngineId] = useState<string>(readStoredEngine);

  const chooseEngine = useCallback((id: string) => {
    const resolved = getEngineModelDef(id).id;
    setSelectedEngineId(resolved);
    try {
      localStorage.setItem(ENGINE_STORAGE_KEY, resolved);
    } catch {
      // abaikan jika penyimpanan browser penuh / diblokir
    }
  }, []);
  // Di HP bilah sisi tertutup saat pertama masuk (langsung beranda); di layar lebar terbuka
  const [isSidebarOpen, setIsSidebarOpen] = useState(() =>
    typeof window === 'undefined' ? true : window.innerWidth >= 768
  );
  const [isLoading, setIsLoading] = useState(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [pendingCoding, setPendingCoding] = useState<PendingSend | null>(null);
  const [banner, setBanner] = useState<Banner | null>(null);
  const [pendingMessage, setPendingMessage] = useState<PendingSend | null>(null);
  const [shareChatId, setShareChatId] = useState<string | null>(null);
  const [askPrompt, setAskPrompt] = useState<string | null>(null);
  /** Status masuk sudah diketahui (Firebase sudah menjawab sekali). */
  const [authReady, setAuthReady] = useState(false);
  /** Obrolan dari alamat /chat/ID gagal diambil karena jaringan (bukan berarti obrolannya hilang). */
  const [openFailedId, setOpenFailedId] = useState<string | null>(null);
  const [addressCopied, setAddressCopied] = useState(false);

  // Cermin state untuk dipakai alur async (menghindari nilai usang di dalam closure)
  const activeChatRef = useRef<ChatSession | null>(null);
  const userRef = useRef<UserProfile | null>(null);
  const isLoadingRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const loadTokenRef = useRef(0);
  const deletedChatsRef = useRef<Set<string>>(new Set());
  const codingDeclinedRef = useRef<Set<string>>(new Set());
  const trimNoticeRef = useRef<Set<string>>(new Set());
  const selectedModelRef = useRef<ModelVariant>(selectedModel);
  const chatsRef = useRef<ChatSummary[]>([]);
  const openingRef = useRef<string | null>(null);
  const copyTimerRef = useRef<number | undefined>(undefined);
  userRef.current = currentUser;
  selectedModelRef.current = selectedModel;
  chatsRef.current = chats;

  // Obrolan yang tampil mengikuti ALAMAT: /new selalu kosong, /chat/ID hanya menampilkan obrolan dengan ID itu
  // (tidak ada satu bingkai pun yang menampilkan obrolan lama saat alamat sudah berganti).
  const viewChat: ChatSession | null =
    route.kind === 'new' || route.kind === 'invalid-chat'
      ? null
      : route.kind === 'chat' && activeChat && activeChat.id !== route.id
        ? null
        : activeChat;
  const loadState: 'loading' | 'failed' | null =
    route.kind === 'chat' && !viewChat
      ? openFailedId === route.id
        ? 'failed'
        : currentUser?.uid || !authReady
          ? 'loading'
          : null
      : null;

  /** Ubah obrolan aktif; ref dan state selalu sama. */
  const commitChat = useCallback((next: ChatSession | null | ((prev: ChatSession | null) => ChatSession | null)) => {
    const value = typeof next === 'function' ? next(activeChatRef.current) : next;
    activeChatRef.current = value;
    setActiveChat(value);
  }, []);

  const updateMessages = useCallback(
    (chatId: string, fn: (messages: ChatMessage[]) => ChatMessage[]) => {
      commitChat((prev) => (prev && prev.id === chatId ? { ...prev, messages: fn(prev.messages) } : prev));
    },
    [commitChat]
  );

  const patchMessage = useCallback(
    (chatId: string, id: string, patch: Partial<ChatMessage>) =>
      updateMessages(chatId, (ms) => ms.map((m) => (m.id === id ? { ...m, ...patch } : m))),
    [updateMessages]
  );

  const replaceMessage = useCallback(
    (chatId: string, id: string, msg: ChatMessage) =>
      updateMessages(chatId, (ms) => ms.map((m) => (m.id === id ? msg : m))),
    [updateMessages]
  );

  const setLoading = (value: boolean) => {
    isLoadingRef.current = value;
    setIsLoading(value);
  };

  /** Hentikan jawaban yang sedang dibuat (teks yang sudah tampil tetap disimpan). */
  const abortGeneration = () => abortRef.current?.abort();

  // Data cadangan lama (daftar akun di localStorage) tidak dipakai lagi dan memuat data pribadi: bersihkan
  useEffect(() => {
    try {
      localStorage.removeItem('luna_all_users');
      localStorage.removeItem('luna_username');
    } catch {
      // abaikan
    }
  }, []);

  // 1. Autentikasi Firebase (Google)
  useEffect(() => {
    const unsubscribe = subscribeAuth(async (fbUser) => {
      if (fbUser) {
        const firestoreUser = await getFirebaseUser(fbUser.uid);
        const resolvedUser: UserProfile = {
          uid: fbUser.uid,
          username: fbUser.email?.split('@')[0] || `user_${fbUser.uid.substring(0, 6)}`,
          displayName: fbUser.displayName || firestoreUser?.displayName || 'Pengguna Google',
          email: fbUser.email || undefined,
          photoURL:
            firestoreUser && Object.prototype.hasOwnProperty.call(firestoreUser, 'photoURL')
              ? firestoreUser.photoURL || undefined
              : fbUser.photoURL || undefined,
          avatarColor: firestoreUser?.avatarColor || '#1c202b',
          createdAt: firestoreUser?.createdAt || Date.now(),
          lastLoginAt: Date.now(),
          systemPrompt: cleanCustomPrompt(firestoreUser?.systemPrompt),
        };
        setCurrentUser(resolvedUser);
        setIsAuthModalOpen(false); // Hilangkan modal login seketika setelah akun Google terhubung
      } else {
        // Belum login via Google: langsung minta masuk
        setCurrentUser(null);
        setIsAuthModalOpen(true);
      }
      setAuthReady(true);
    });

    return () => unsubscribe();
  }, []);

  // Lokasi perkiraan (dari alamat IP) supaya Luna tahu pengguna berada di mana; diambil sekali di latar belakang
  useEffect(() => {
    if (currentUser?.uid) void loadUserLocation().catch(() => {});
  }, [currentUser?.uid]);

  const fetchChats = useCallback(async (userToFetch: UserProfile | null = userRef.current) => {
    if (!userToFetch) return;
    try {
      setChats(await StorageService.listChats(userToFetch));
    } catch (err) {
      console.error('Failed to load chats:', err);
    }
  }, []);

  // 2. Muat daftar obrolan setiap pengguna berganti (tidak membuka obrolan terakhir otomatis: setiap masuk langsung ke beranda)
  useEffect(() => {
    if (!currentUser) return;
    fetchChats(currentUser);
  }, [currentUser, fetchChats]);

  // 3. Buka obrolan dari alamat /chat/ID
  const clearOpening = () => {
    openingRef.current = null;
    setOpenFailedId(null);
  };

  /** Alamat obrolan tidak ada / sudah terhapus: kembali ke /new dengan peringatan. */
  const handleMissingChat = (user: UserProfile | null) => {
    clearOpening();
    commitChat(null);
    navigate(NEW_CHAT_PATH, { replace: true });
    setBanner({ kind: 'warning', text: MISSING_CHAT_MESSAGE });
    if (user) void fetchChats(user);
  };

  const openChatFromRoute = async (id: string, user: UserProfile) => {
    abortGeneration();
    const token = ++loadTokenRef.current;
    commitChat(null); // kosongkan layar lama supaya kerangka pemuatan tampil
    openingRef.current = id;
    setOpenFailedId(null);
    try {
      const chat = await StorageService.getChat(id, user);
      if (token !== loadTokenRef.current) return; // pengguna sudah berpindah ke alamat lain
      if (chat && !deletedChatsRef.current.has(id)) {
        clearOpening();
        commitChat(chat);
        setSelectedModel(normalizeModel(chat.model));
      } else {
        handleMissingChat(user);
      }
    } catch (err) {
      // Jaringan/database tidak terjangkau: BUKAN berarti obrolannya hilang, jadi jangan dialihkan ke /new
      console.error('Failed to load chat detail:', err);
      if (token !== loadTokenRef.current) return;
      openingRef.current = null;
      setOpenFailedId(id);
    }
  };

  const retryOpenChat = () => {
    if (routeChatId && currentUser?.uid) void openChatFromRoute(routeChatId, currentUser);
  };

  // Alamat → layar: /chat/ID membuka obrolannya, /new mengosongkan layar, "/" menampilkan obrolan aktif (bila ada)
  useEffect(() => {
    if (inSpecialPage) return;

    if (route.kind === 'chat') {
      if (route.alias) {
        navigate(chatPath(route.id), { replace: true });
        return;
      }
      if (!currentUser?.uid) return; // menunggu masuk; layar kosong + jendela masuk
      if (activeChatRef.current?.id === route.id) {
        clearOpening();
        return;
      }
      void openChatFromRoute(route.id, currentUser);
      return;
    }

    if (route.kind === 'invalid-chat') {
      handleMissingChat(userRef.current);
      return;
    }

    if (route.kind === 'new') {
      if (activeChatRef.current) {
        abortGeneration();
        loadTokenRef.current++;
        commitChat(null);
      }
      clearOpening();
      return;
    }

    // "/" (atau alamat tak dikenal): bila ada obrolan aktif, tampilkan di alamatnya sendiri
    const active = activeChatRef.current;
    if (active) navigate(chatPath(active.id), { replace: true });
    else clearOpening();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, inSpecialPage, currentUser?.uid]);

  // --- Navigasi ---
  const closeSidebarOnMobile = () => {
    if (typeof window !== 'undefined' && window.innerWidth < 768) setIsSidebarOpen(false);
  };

  // "Obrolan baru": kembali ke beranda. Obrolannya baru dibuat saat pesan pertama dikirim,
  // jadi tidak ada obrolan kosong yang menumpuk di riwayat.
  const startNewChat = () => {
    closeSidebarOnMobile();
    abortGeneration();
    loadTokenRef.current++;
    commitChat(null);
    setBanner(null);
    clearOpening();
    navigate(NEW_CHAT_PATH);
  };

  const copyChatAddress = async () => {
    const chat = activeChatRef.current;
    if (!chat) return;
    if (!(await copyText(chatUrl(chat.id, window.location.origin)))) return;
    setAddressCopied(true);
    window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setAddressCopied(false), 2000);
  };
  useEffect(() => () => window.clearTimeout(copyTimerRef.current), []);

  // --- Berbagi obrolan (tautan publik) ---
  const openShare = (id: string) => {
    if (!currentUser?.uid) {
      setIsAuthModalOpen(true);
      return;
    }
    closeSidebarOnMobile();
    setShareChatId(id);
  };

  const loadChatForShare = async (id: string): Promise<ChatSession | null> => {
    const current = activeChatRef.current;
    if (current && current.id === id) return current; // isi terbaru di layar
    return currentUser ? StorageService.getChat(id, currentUser) : null;
  };

  // Tombol "Tanya Luna" di Perpustakaan: buka obrolan baru lalu kirim pertanyaannya
  const askLuna = (prompt: string) => {
    abortGeneration();
    loadTokenRef.current++;
    commitChat(null);
    setAskPrompt(prompt);
    navigate(NEW_CHAT_PATH);
  };

  // Dikirim setelah state obrolan benar-benar kosong (agar tidak masuk ke obrolan lama)
  useEffect(() => {
    if (askPrompt && !inLibrary && !activeChat && !isLoading) {
      const text = askPrompt;
      setAskPrompt(null);
      handleSendMessage(text);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [askPrompt, inLibrary, activeChat, isLoading]);

  // Judul & meta halaman: beranda memakai bawaan; obrolan pribadi memakai judulnya dan tidak diindeks mesin pencari
  const metaTitle = activeChat && routeChatId === activeChat.id ? activeChat.title : null;
  useEffect(() => {
    if (inArtifacts) {
      setPageMeta({ title: 'Artefak · Lumi AI', path: '/artefak', noindex: true });
      return;
    }
    if (inSpecialPage) return;
    if (metaTitle && routeChatId) setPageMeta({ title: `${metaTitle} · Lumi AI`, path: chatPath(routeChatId), noindex: true });
    else setPageMeta({ path: '/', noindex: route.kind === 'new' || route.kind === 'chat' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inSpecialPage, inArtifacts, metaTitle, routeChatId, route.kind]);

  // Peringatan hilang sendiri; galat dan info tetap sampai ditutup
  useEffect(() => {
    if (!banner || banner.kind !== 'warning') return;
    const timer = window.setTimeout(() => setBanner((cur) => (cur === banner ? null : cur)), 10_000);
    return () => window.clearTimeout(timer);
  }, [banner]);

  // --- Pilihan model ---
  /** Ganti model terpilih (tampilan + ingatan di peramban), tanpa menyentuh obrolan. */
  const applyModelChoice = (variant: ModelVariant) => {
    selectedModelRef.current = variant;
    setSelectedModel(variant);
    try {
      localStorage.setItem(MODEL_STORAGE_KEY, variant);
    } catch {
      // abaikan
    }
  };

  /**
   * Pengguna memilih model. Di tengah obrolan, pergantian dicatat sebagai catatan di percakapan: obrolan sebelumnya
   * dengan model lama dihentikan, dan model baru hanya membahas bidangnya sendiri (lihat src/utils/chatContext.ts).
   */
  const chooseModel = (variant: ModelVariant) => {
    if (isLoadingRef.current) return; // pemilih dikunci selama Luna menjawab
    applyModelChoice(variant);

    const chat = activeChatRef.current;
    const user = userRef.current;
    if (!chat || !user || chat.locked) return;
    const from = normalizeModel(chat.model);
    if (from === variant) return;

    const action = planSwitchNote(chat.messages, from, variant);
    let note: ChatMessage | null = null;
    if (action.type === 'add') {
      note = { id: newId('msg'), createdAt: nextStamp(chat.messages), ...action.note };
    } else if (action.type === 'update') {
      const existing = chat.messages.find((m) => m.id === action.id);
      if (existing) note = { ...existing, ...action.note };
    }
    const saved = note;

    commitChat((prev) => {
      if (!prev || prev.id !== chat.id) return prev;
      let messages = prev.messages;
      if (action.type === 'add' && saved) messages = [...messages, saved];
      else if (action.type === 'update' && saved) messages = messages.map((m) => (m.id === saved.id ? saved : m));
      else if (action.type === 'remove') messages = messages.filter((m) => m.id !== action.id);
      return { ...prev, model: variant, messages };
    });

    if (saved) void persistMessage(chat.id, user, saved);
    if (action.type === 'remove') {
      StorageService.deleteMessage(chat.id, user, action.id).catch((err) =>
        console.warn('Catatan pergantian model belum terhapus:', err)
      );
    }
    StorageService.updateChat(chat.id, user, { model: variant }).catch((err) =>
      console.warn('Model obrolan belum tersimpan:', err)
    );
  };

  /** Kunci percakapan ini (BUKAN akunnya): catatan "dikunci" muncul di obrolan dan statusnya disimpan di database. */
  const lockChat = (chatId: string, user: UserProfile, category: SafetyCategory) => {
    const current = activeChatRef.current?.id === chatId ? activeChatRef.current : null;
    if (current?.locked) return;

    const now = Date.now();
    const note: ChatMessage = {
      id: newId('msg'),
      role: 'system',
      kind: 'locked',
      lockCategory: category,
      content: lockMessage(category),
      createdAt: nextStamp(current?.messages),
    };
    // Obrolan yang baru berisi pesan pelanggaran tadi diberi judul netral
    const userMessages = current ? current.messages.filter((m) => m.role === 'user' && !m.kind).length : 0;
    const retitle = userMessages <= 1 ? { title: LOCKED_TITLE } : {};
    const lockFields = { locked: true, lockReason: category, lockedAt: now } as const;

    commitChat((prev) =>
      prev && prev.id === chatId ? { ...prev, ...retitle, ...lockFields, messages: [...prev.messages, note] } : prev
    );
    setChats((prev) => prev.map((c) => (c.id === chatId ? { ...c, ...retitle, ...lockFields } : c)));

    void persistMessage(chatId, user, note);
    StorageService.updateChat(chatId, user, { ...retitle, ...lockFields })
      .catch((err) => {
        console.warn('Status kunci belum tersimpan:', err);
        setBanner({
          kind: 'error',
          text: `Percakapan terkunci di layar, tetapi statusnya belum tersimpan ke server. ${errorText(err)}`,
        });
      })
      .finally(() => void fetchChats(user));
  };

  /** Data akun yang boleh diketahui Lumi (nama, model, tanggal bergabung, dan seluruh riwayat obrolan). */
  const promptUserFor = (user: UserProfile, chatId: string, history: ChatMessage[]): PromptUser => {
    const sortedChats = [...chatsRef.current].sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
    return {
      name: user.displayName,
      username: user.username,
      email: user.email,
      createdAt: user.createdAt,
      lastLoginAt: user.lastLoginAt,
      chatCount: sortedChats.length,
      chatTitle: history.length > 0 && activeChatRef.current?.id === chatId ? activeChatRef.current.title : undefined,
      messageCount: history.length,
      chatHistory: sortedChats.map((c) => ({
        title: c.title,
        model: c.model,
        updatedAt: c.updatedAt || c.createdAt,
        pinned: c.pinned,
      })),
    };
  };

  // --- Menyimpan pesan ---
  const persistMessage = async (chatId: string, user: UserProfile, msg: ChatMessage) => {
    if (deletedChatsRef.current.has(chatId)) return;
    try {
      await StorageService.saveMessage(chatId, user, msg);
    } catch (err) {
      console.warn('Pesan belum tersimpan ke server:', err);
      setBanner({ kind: 'error', text: `Pesan belum tersimpan ke server. ${errorText(err)}` });
    }
  };

  /** Simpan pesan pengguna segera (tanpa menunggu unggahan), lalu unggah lampirannya dan simpan ulang dengan tautan tetap. */
  const persistUserMessage = async (chatId: string, user: UserProfile, msg: ChatMessage, media: PendingMedia) => {
    await persistMessage(chatId, user, msg);
    if (!user.uid || (!msg.imageUrl && !msg.fileAttachment)) return;

    const { message, fileNotStored, imageInDatabase, fileInDatabase, imageDowngraded } = await makeMessageDurable(
      user.uid,
      chatId,
      msg,
      media
    );
    if (deletedChatsRef.current.has(chatId)) return;
    // Perbarui state obrolan aktif supaya URL permanen / storageMode langsung tercermin di layar
    replaceMessage(chatId, message.id, message);
    await persistMessage(chatId, user, message);
    if (fileNotStored || imageDowngraded) {
      setBanner({
        kind: 'warning',
        text: fileNotStored
          ? 'Berkas terlalu besar untuk database dan Cloud Storage belum tersedia. Isi teks dokumen tetap tersimpan di obrolan.'
          : 'Gambar terlalu besar untuk disimpan penuh; versi ringkasnya telah disimpan ke database akun.',
      });
    } else if (imageInDatabase || fileInDatabase) {
      setBanner({
        kind: 'info',
        text:
          imageInDatabase && fileInDatabase
            ? 'Gambar dan berkas berhasil disimpan langsung ke database akun Anda.'
            : imageInDatabase
              ? 'Gambar berhasil disimpan ke database akun Anda.'
              : 'Berkas berhasil disimpan ke database akun Anda.',
      });
    }
  };

  // --- Menjawab ---
  const runToolReply = async (
    ctx: ReplyContext,
    tool: ToolKind,
    assistantId: string,
    createdAt: number
  ): Promise<void> => {
    const { chatId, user, userMsg, history } = ctx;
    patchMessage(chatId, assistantId, { isProcessingTool: true, processingToolType: tool, isStreaming: false });

    let result: ToolResult;
    if (tool === 'tiktok') {
      result = await runTikTokTool(userMsg.content);
    } else {
      // Gambar yang dilampirkan, atau gambar terakhir di obrolan
      let source = sendableImage(userMsg.imageUrl);
      if (!source) {
        for (let i = history.length - 1; i >= 0 && !source; i--) source = sendableImage(history[i].imageUrl);
      }
      result = await runRemoveBgTool(source);
    }

    const finalMsg: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      createdAt,
      isStreaming: false,
      isProcessingTool: false,
      ...result,
    };
    replaceMessage(chatId, assistantId, finalMsg);
    if (result.isError) return;

    // Hasil gambar (PNG besar) diunggah ke Storage / cadangan database Firestore.
    void (async () => {
      try {
        const stored = user.uid ? (await makeMessageDurable(user.uid, chatId, finalMsg)).message : finalMsg;
        if (!deletedChatsRef.current.has(chatId)) replaceMessage(chatId, stored.id, stored);
        await persistMessage(chatId, user, stored);
      } catch (err) {
        console.warn('Hasil alat belum tersimpan:', err);
      }
    })();
  };

  const runAiReply = async (
    ctx: ReplyContext,
    assistantId: string,
    plan: ReplyPlan,
    signal: AbortSignal
  ): Promise<void> => {
    const { chatId, user, userMsg, history, model, createdAt } = ctx;
    const { file, text } = resolveAttachment(userMsg);
    const imageUrl = sendableImage(userMsg.imageUrl);

    // Langkah proses & catatan berpikir dilaporkan oleh peristiwa NYATA dari streamLunaChat
    let steps = plan.steps;
    let thinking = '';
    let thinkStartedAt: number | undefined;
    let thinkEndedAt: number | undefined;
    let thinkTimer: number | undefined;
    let lastThinkPatch = 0;
    const flushThinking = () => {
      thinkTimer = undefined;
      lastThinkPatch = Date.now();
      patchMessage(chatId, assistantId, { thinking });
    };

    const stream = createSmoothStream((shown) => patchMessage(chatId, assistantId, { content: shown }));
    let result: LunaChatResult | null = null;
    let failure: unknown = null;
    let policy: SafetyCategory | null = null;
    let visionUnsupported = false;
    let trimmed = false;

    try {
      result = await streamLunaChat(text, {
        modelVariant: model,
        customPrompt: user.systemPrompt,
        user: promptUserFor(user, chatId, history),
        recentMessages: history,
        switchedFrom: ctx.switchedFrom,
        image: imageUrl ? { dataUrl: imageUrl, name: userMsg.imageName } : undefined,
        file: file ?? undefined,
        think: plan.think,
        signal,
        onChunk: (chunk) => stream.push(chunk),
        onThinking: (chunk) => {
          thinking += chunk;
          const wait = THINK_PATCH_MS - (Date.now() - lastThinkPatch);
          if (wait <= 0) flushThinking();
          else if (thinkTimer === undefined) thinkTimer = window.setTimeout(flushThinking, wait);
        },
        onStep: (ev) => {
          const now = Date.now();
          steps = applyStepEvent(steps, ev, model, now);
          if (ev.id === 'think' && ev.status === 'start') thinkStartedAt = now;
          else if (ev.status === 'start' && thinkStartedAt !== undefined && thinkEndedAt === undefined) thinkEndedAt = now;
          patchMessage(chatId, assistantId, { steps });
        },
        onContextTrimmed: () => {
          trimmed = true;
        },
        onVisionUnsupported: () => {
          visionUnsupported = true;
        },
      });
    } catch (err) {
      if (err instanceof PolicyError) policy = err.category;
      else if (!isAbortError(err)) failure = err;
    }
    window.clearTimeout(thinkTimer);

    if (failure || policy || signal.aborted) stream.flushNow();
    else await stream.finish();

    // Pelanggaran kebijakan terdeteksi sebelum Luna menjawab: balasan kosong dibuang dan percakapan dikunci
    if (policy) {
      updateMessages(chatId, (ms) => ms.filter((m) => m.id !== assistantId));
      lockChat(chatId, user, policy);
      return;
    }

    const received = stream.received;
    const modelLock = result ? lockCategoryFrom(result.controls) : null;

    if (!received.trim()) {
      if (failure) {
        // Gagal sebelum ada jawaban: tampilkan galat (sementara, tidak disimpan)
        const message = errorText(failure);
        console.warn('AI service notice:', failure);
        replaceMessage(chatId, assistantId, {
          id: assistantId,
          role: 'assistant',
          content: message,
          createdAt,
          model,
          isStreaming: false,
          isError: true,
        });
      } else {
        // Dihentikan sebelum ada teks
        updateMessages(chatId, (ms) => ms.filter((m) => m.id !== assistantId));
      }
      if (modelLock) lockChat(chatId, user, modelLock);
      return;
    }

    const finishedAt = Date.now();
    const finalThinking = (result?.thinking ?? thinking).trim();
    const suggested = result ? suggestedModelFrom(result.controls) : null;
    const finalMsg: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: received,
      createdAt,
      model,
      isStreaming: false,
      steps: finishAllSteps(steps, finishedAt),
    };
    if (finalThinking) {
      finalMsg.thinking = finalThinking;
      if (thinkStartedAt !== undefined) finalMsg.thinkingMs = Math.max(0, (thinkEndedAt ?? finishedAt) - thinkStartedAt);
    }
    if (suggested && suggested !== model) finalMsg.suggestModel = suggested;
    if (result && result.continuedParts > 0) finalMsg.continuedParts = result.continuedParts;
    replaceMessage(chatId, assistantId, finalMsg);

    if (failure) {
      setBanner({ kind: 'error', text: `${errorText(failure)} Jawaban di atas terputus sebelum selesai.` });
    } else if (result?.interrupted && !signal.aborted) {
      setBanner({
        kind: 'error',
        text: 'Koneksi ke Lumi terputus sebelum jawaban selesai. Bagian yang sudah tampil tetap tersimpan.',
        action: { label: 'Buat ulang', run: () => void regenerate() },
      });
    } else if (visionUnsupported) {
      setBanner({
        kind: 'info',
        text: 'Layanan AI saat ini belum dapat membaca gambar, jadi jawaban ini dibuat tanpa melihat gambarnya.',
      });
    } else if (trimmed && !trimNoticeRef.current.has(chatId)) {
      trimNoticeRef.current.add(chatId);
      setBanner({
        kind: 'info',
        text: 'Percakapan ini sudah sangat panjang, jadi bagian paling awal dipadatkan di ingatan Lumi supaya jawaban tetap lancar. Semua pesan tetap tersimpan utuh di riwayat.',
      });
    }
    // Disimpan di latar belakang: jaringan yang lambat tidak boleh menahan kolom pesan dalam keadaan "memuat"
    void persistMessage(chatId, user, finalMsg).finally(() => void fetchChats(user));
    if (modelLock) lockChat(chatId, user, modelLock);
  };

  /** Buat jawaban Luna untuk `userMsg` (sudah tampil di layar dan sudah/sedang disimpan). */
  const generateReply = async (ctx: ReplyContext): Promise<void> => {
    const { chatId, user, userMsg, createdAt } = ctx;
    const assistantId = newId('msg');
    const tool = detectTool(userMsg.content);
    const plan = tool ? null : planReplySteps(ctx);

    updateMessages(chatId, (ms) => [
      ...ms,
      {
        id: assistantId,
        role: 'assistant',
        content: '',
        createdAt,
        model: ctx.model,
        isStreaming: true,
        ...(plan ? { steps: plan.steps } : {}),
      },
    ]);
    setLoading(true);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      if (tool) await runToolReply(ctx, tool, assistantId, createdAt);
      else await runAiReply(ctx, assistantId, plan!, controller.signal);
    } catch (err) {
      console.error('Gagal membuat jawaban:', err);
      replaceMessage(chatId, assistantId, {
        id: assistantId,
        role: 'assistant',
        content: errorText(err),
        createdAt,
        model: ctx.model,
        isStreaming: false,
        isProcessingTool: false,
        isError: true,
      });
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setLoading(false);
      fetchChats(user); // judul & urutan riwayat bisa berubah
    }
  };

  /** Pemberitahuan bahwa percakapan ini dikunci dan tidak bisa dilanjutkan. */
  const notifyLocked = () =>
    setBanner({
      kind: 'warning',
      text: 'Percakapan ini dikunci. Mulai obrolan baru untuk melanjutkan; akunmu tetap aman.',
      action: { label: 'Obrolan baru', run: startNewChat },
    });

  /** Kirim pesan baru: buat obrolan bila perlu, tampilkan & simpan pesan pengguna, lalu minta jawaban. */
  const dispatchMessage = async (
    typed: string,
    model: ModelVariant,
    user: UserProfile,
    image?: AttachedImage,
    attached?: AttachedFile
  ) => {
    if (isLoadingRef.current) return;
    if (activeChatRef.current?.locked) {
      notifyLocked();
      return;
    }
    setLoading(true); // kunci segera agar tidak terkirim dua kali selama obrolan dibuat
    setBanner(null);

    let chat = activeChatRef.current;
    if (!chat) {
      try {
        const titleSeed = typed.substring(0, 36) || attached?.name || image?.name || 'Percakapan Baru';
        chat = await StorageService.createChat(user, titleSeed, model);
        commitChat(chat);
        clearOpening();
        // Setiap obrolan punya alamat sendiri: /new berganti jadi /chat/{id} tanpa menambah riwayat peramban
        navigate(chatPath(chat.id), { replace: true });
      } catch (err) {
        console.error('Error creating chat before send:', err);
        setBanner({ kind: 'error', text: `Gagal membuat percakapan baru. ${errorText(err)}` });
        setLoading(false);
        return;
      }
    }

    const userMsg: ChatMessage = {
      id: newId('msg'),
      role: 'user',
      content: typed,
      createdAt: nextStamp(chat.messages),
      imageUrl: image?.dataUrl,
      imageName: image?.name,
      fileAttachment: attached ? toMessageFile(attached) : undefined,
    };
    // Yang boleh dilihat Luna: pesan sesudah catatan pergantian model terakhir (obrolan sebelumnya sudah "dihentikan")
    const all = [...chat.messages, userMsg];
    const { history, switchedFrom } = contextForReply(all, all.length - 1);
    updateMessages(chat.id, (ms) => [...ms, userMsg]);

    // Simpan di latar belakang; jawaban tidak perlu menunggu unggahan lampiran
    void persistUserMessage(chat.id, user, userMsg, { image: image?.file, file: attached?.file });

    setLoading(false); // generateReply mengunci ulang
    await generateReply({
      chatId: chat.id,
      user,
      userMsg,
      history,
      model,
      switchedFrom,
      createdAt: userMsg.createdAt + 1,
    });
  };

  // 5. Kirim pesan (dari kolom pesan, saran di beranda, atau "Tanya Luna")
  const handleSendMessage = async (messageText: string, options?: SendOptions, userOverride?: UserProfile) => {
    const user = userOverride || currentUser;
    const image = options?.image;
    const attached = options?.fileAttachment;
    const typed = messageText.trim();
    if ((!typed && !image && !attached) || isLoadingRef.current || openingRef.current) return;

    // Harus login dengan Google; pesan disimpan dan dikirim otomatis setelah berhasil masuk
    if (!user || !user.uid) {
      setPendingMessage({ text: typed, options });
      setIsAuthModalOpen(true);
      setBanner({ kind: 'error', text: 'Silakan masuk dengan akun Google terlebih dahulu untuk mulai mengobrol.' });
      return;
    }

    if (activeChatRef.current?.locked) {
      notifyLocked();
      return;
    }

    // Permintaan koding di model non-Coder: tawarkan Luna Coder (sekali per obrolan bila ditolak)
    const model = selectedModelRef.current;
    const chatKey = activeChatRef.current?.id ?? 'baru';
    if (model !== 'coder' && !codingDeclinedRef.current.has(chatKey) && isCodingRequest(typed)) {
      setPendingCoding({ text: typed, options });
      return;
    }

    await dispatchMessage(typed, model, user, image, attached);
  };

  const handleConfirmSwitchToCoder = () => {
    const pending = pendingCoding;
    setPendingCoding(null);
    chooseModel('coder'); // di tengah obrolan: menambahkan catatan "Pindah ke Luna Coder"
    const user = userRef.current;
    if (pending && user) {
      void dispatchMessage(pending.text, 'coder', user, pending.options?.image, pending.options?.fileAttachment);
    }
  };

  const handleDeclineSwitchToCoder = () => {
    const pending = pendingCoding;
    setPendingCoding(null);
    codingDeclinedRef.current.add(activeChatRef.current?.id ?? 'baru');
    const user = userRef.current;
    if (pending && user) {
      void dispatchMessage(
        pending.text,
        selectedModelRef.current,
        user,
        pending.options?.image,
        pending.options?.fileAttachment
      );
    }
  };

  // Tombol Berhenti
  const handleStop = () => abortGeneration();

  /**
   * 10. Buat ulang jawaban terakhir: jawaban lama dihapus (layar dan database), pesan pengguna tidak digandakan.
   * `switchTo`: pindah dulu ke model lain (saran Luna) lalu ajukan pertanyaan yang sama ke model itu. Catatan pergantian
   * ditaruh tepat setelah pertanyaan, sehingga model baru menjawab tanpa membawa percakapan lama.
   */
  const regenerate = async (switchTo?: ModelVariant) => {
    const chat = activeChatRef.current;
    const user = userRef.current;
    if (!chat || !user?.uid || isLoadingRef.current || chat.locked) return;

    const userIndex = lastUserIndex(chat.messages);
    if (userIndex < 0) return;

    setBanner(null);
    const userMsg = chat.messages[userIndex];
    const tail = chat.messages.slice(userIndex + 1);
    const oldNotes = tail.filter((m) => m.kind === 'model-switch');
    const stale = tail.filter((m) => m.kind !== 'model-switch'); // jawaban lama (dan galat sementara)

    const target = switchTo ?? selectedModelRef.current;
    const from = oldNotes[0]?.fromModel ?? normalizeModel(chat.model);
    const noteNeeded = from !== target;
    if (target !== selectedModelRef.current) applyModelChoice(target);

    let note: ChatMessage | null = null;
    if (noteNeeded) {
      note = {
        ...(oldNotes[0] ?? { id: newId('msg') }),
        role: 'system',
        kind: 'model-switch',
        fromModel: from,
        toModel: target,
        content: switchNoteText(from, target),
        createdAt: userMsg.createdAt + 1,
      };
    }
    const keptNoteId = note?.id;

    const before = chat.messages.slice(0, userIndex + 1);
    const nextMessages = note ? [...before, note] : before;
    commitChat((prev) =>
      prev && prev.id === chat.id
        ? { ...prev, model: normalizeModel(chat.model) === target ? prev.model : target, messages: nextMessages }
        : prev
    );
    if (normalizeModel(chat.model) !== target) {
      StorageService.updateChat(chat.id, user, { model: target }).catch((err) =>
        console.warn('Model obrolan belum tersimpan:', err)
      );
    }

    for (const m of [...stale, ...oldNotes]) {
      if (m.isError || m.id === keptNoteId) continue; // galat sementara tidak pernah disimpan
      StorageService.deleteMessage(chat.id, user, m.id).catch((err) => console.warn('Pesan lama belum terhapus:', err));
    }
    if (note) void persistMessage(chat.id, user, note);

    const { history, switchedFrom } = contextForReply(nextMessages, userIndex);
    await generateReply({
      chatId: chat.id,
      user,
      userMsg,
      history,
      model: target,
      switchedFrom,
      createdAt: (note ? note.createdAt : userMsg.createdAt) + 1,
    });
  };

  const handleRegenerate = () => {
    void regenerate();
  };

  /** Saran Luna: pindah ke model yang lebih tepat dan jawab ulang pertanyaan tadi. */
  const handleSuggestSwitch = (model: ModelVariant) => {
    void regenerate(model);
  };

  // 6. Hapus obrolan: baru hilang dari daftar setelah benar-benar terhapus dari database
  const handleDeleteChat = async (id: string) => {
    const user = userRef.current;
    if (!user) return;
    if (activeChatRef.current?.id === id) abortGeneration();
    deletedChatsRef.current.add(id);
    try {
      const outcome = await StorageService.deleteChat(id, user);
      setChats((prev) => prev.filter((c) => c.id !== id));
      const openedRoute = parseChatRoute(window.location.pathname);
      if (activeChatRef.current?.id === id || (openedRoute.kind === 'chat' && openedRoute.id === id)) {
        // Obrolan yang sedang dibuka terhapus: alamatnya tidak berlaku lagi, kembali ke /new
        loadTokenRef.current++;
        commitChat(null);
        clearOpening();
        navigate(NEW_CHAT_PATH, { replace: true });
      }
      if (outcome.sharesFailed) {
        setBanner({
          kind: 'info',
          text: 'Obrolan sudah terhapus, tetapi tautan publik yang pernah dibagikan belum bisa dihapus. Pastikan aturan Firestore terbaru sudah dipublikasikan.',
        });
      }
    } catch (err) {
      deletedChatsRef.current.delete(id);
      console.error('Failed to delete chat:', err);
      fetchChats(user);
      throw new Error(`Obrolan belum terhapus dari database. ${errorText(err)}`);
    }
  };

  // 7. Ganti nama obrolan
  const handleRenameChat = async (id: string, newTitle: string) => {
    const user = userRef.current;
    if (!user) return;
    try {
      await StorageService.updateChat(id, user, { title: newTitle });
      commitChat((prev) => (prev && prev.id === id ? { ...prev, title: newTitle } : prev));
    } catch (err) {
      setBanner({ kind: 'error', text: `Nama obrolan belum tersimpan. ${errorText(err)}` });
    }
    fetchChats(user);
  };

  // 8. Sematkan obrolan
  const handleTogglePin = async (id: string, currentPin: boolean) => {
    const user = userRef.current;
    if (!user) return;
    try {
      await StorageService.updateChat(id, user, { pinned: !currentPin });
    } catch (err) {
      setBanner({ kind: 'error', text: `Perubahan belum tersimpan. ${errorText(err)}` });
    }
    fetchChats(user);
  };

  // 9. Hapus seluruh riwayat: melempar galat bila ada obrolan yang gagal dihapus dari database
  const handleClearHistory = async () => {
    const user = userRef.current;
    if (!user) return;
    abortGeneration();
    const ids = chats.map((c) => c.id);
    ids.forEach((id) => deletedChatsRef.current.add(id));
    try {
      const outcome = await StorageService.clearChats(user);
      setChats([]);
      loadTokenRef.current++;
      commitChat(null);
      clearOpening();
      if (parseChatRoute(window.location.pathname).kind === 'chat') navigate(NEW_CHAT_PATH, { replace: true });
      if (outcome.sharesFailed) {
        setBanner({
          kind: 'info',
          text: 'Riwayat sudah terhapus, tetapi tautan publik yang pernah dibagikan belum bisa dihapus. Pastikan aturan Firestore terbaru sudah dipublikasikan.',
        });
      }
    } catch (err) {
      ids.forEach((id) => deletedChatsRef.current.delete(id));
      fetchChats(user);
      throw new Error(`Riwayat belum terhapus seluruhnya dari database. ${errorText(err)}`);
    }
  };

  // 11. Keluar akun
  const handleLogout = async () => {
    abortGeneration();
    const user = userRef.current;
    await signOutFirebase().catch(() => {});
    if (user) StorageService.clearLocalCache(user); // riwayat tidak tertinggal di peramban ini
    setCurrentUser(null);
    setChats([]);
    loadTokenRef.current++;
    commitChat(null);
    clearOpening();
    if (parseChatRoute(window.location.pathname).kind === 'chat') navigate(NEW_CHAT_PATH, { replace: true });
  };

  // 12. Berhasil masuk: kirim pesan yang tertunda (bila ada)
  const handleLoginSuccess = async (user: UserProfile) => {
    setCurrentUser(user);
    setIsAuthModalOpen(false);

    if (pendingMessage) {
      const msg = pendingMessage;
      setPendingMessage(null);
      setTimeout(() => {
        handleSendMessage(msg.text, msg.options, user);
      }, 100);
    }
  };

  return (
    <div className="flex h-[var(--app-h,100dvh)] max-h-[var(--app-h,100dvh)] w-full fixed inset-0 overflow-hidden bg-[#020204] text-[#f4f5f8] font-sans overscroll-none">
      {/* Bilah sisi: riwayat obrolan dan info pengguna */}
      <Sidebar
        isOpen={isSidebarOpen}
        onToggle={() => setIsSidebarOpen(!isSidebarOpen)}
        chats={chats}
        activeChatId={inSpecialPage ? null : (viewChat?.id ?? routeChatId)}
        onShareChat={openShare}
        onSelectChat={closeSidebarOnMobile}
        onNewChat={startNewChat}
        onOpenLibrary={closeSidebarOnMobile}
        isLibraryActive={inLibrary}
        onOpenArtifacts={closeSidebarOnMobile}
        isArtifactsActive={inArtifacts}
        onDeleteChat={handleDeleteChat}
        onRenameChat={handleRenameChat}
        onTogglePin={handleTogglePin}
        currentUser={currentUser || createDefaultUser('pengguna', 'Pengguna Tamu')}
        onOpenSettings={() => setIsSettingsModalOpen(true)}
        onLogout={handleLogout}
        onOpenAuth={() => setIsAuthModalOpen(true)}
      />

      {/* Ruang kerja utama */}
      <div
        className="luna-stage flex flex-1 flex-col h-full max-h-full min-w-0 relative overflow-hidden"
        data-busy={isLoading}
      >
        {/* Bilah atas melengkung */}
        <header className="luna-glass absolute top-0 inset-x-0 z-30 flex h-16 shrink-0 items-center justify-between gap-1.5 sm:gap-3 rounded-b-[24px] sm:rounded-b-[28px] border-b border-x border-white/[0.11] px-3.5 sm:px-5 md:px-6 pointer-events-auto">
          <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-3">
            {/* Tombol menu SVG animasi khusus tanpa background/bingkai */}
            <button
              type="button"
              onClick={() => setIsSidebarOpen(!isSidebarOpen)}
              className="group relative flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center bg-transparent border-0 shadow-none text-[#f4f5f8] transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:opacity-80 active:scale-[0.92] focus-visible:rounded-lg cursor-pointer"
              title={isSidebarOpen ? 'Tutup Bilah Sisi' : 'Buka Bilah Sisi'}
              aria-label="Toggle Menu"
              aria-expanded={isSidebarOpen}
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                className="h-[20px] w-[20px] sm:h-[22px] sm:w-[22px] overflow-visible"
                aria-hidden="true"
              >
                <defs>
                  <linearGradient id="lumiMenuGrad" x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#ffffff" />
                    <stop offset="55%" stopColor="#cfd3de" />
                    <stop offset="100%" stopColor="#7f8392" />
                  </linearGradient>
                </defs>
                {/* Garis atas */}
                <path
                  d={isSidebarOpen ? 'M6.5 6.5L17.5 17.5' : 'M4 7H20'}
                  stroke={isSidebarOpen ? 'url(#lumiMenuGrad)' : 'currentColor'}
                  strokeWidth={isSidebarOpen ? '2' : '1.9'}
                  strokeLinecap="round"
                  className="transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]"
                />
                {/* Garis tengah asimetris */}
                <path
                  d="M4 12H16.5"
                  stroke="url(#lumiMenuGrad)"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  className={`transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                    isSidebarOpen
                      ? 'opacity-0 -translate-x-2'
                      : 'opacity-100 group-hover:translate-x-[2px]'
                  }`}
                />
                {/* Garis bawah */}
                <path
                  d={isSidebarOpen ? 'M17.5 6.5L6.5 17.5' : 'M4 17H13.5'}
                  stroke={isSidebarOpen ? 'url(#lumiMenuGrad)' : 'currentColor'}
                  strokeWidth={isSidebarOpen ? '2' : '1.9'}
                  strokeLinecap="round"
                  className="transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]"
                />
              </svg>
            </button>

            {/* Nama merek Lumi & pemilih model mesin AI */}
            <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2.5">
              <span className="shrink-0 select-none bg-gradient-to-r from-white via-neutral-100 to-neutral-400 bg-clip-text text-[18px] sm:text-[22px] font-bold tracking-tight leading-none text-transparent">
                Lumi
              </span>
              <EngineModelSwitcher
                selectedEngineId={selectedEngineId}
                onSelectEngine={chooseEngine}
                disabled={isLoading}
              />
            </div>
          </div>

          {/* Sisi kanan */}
          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            <button
              onClick={startNewChat}
              className="hidden sm:flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-3.5 py-1.5 text-xs font-medium text-neutral-100 transition-colors hover:border-white/35 hover:bg-white/[0.12] active:scale-95 cursor-pointer whitespace-nowrap"
              title="Buat Obrolan Baru"
            >
              <Plus className="h-3.5 w-3.5 text-neutral-200" />
              <span>Obrolan Baru</span>
            </button>

            {viewChat && currentUser?.uid && !inSpecialPage && (
              <button
                type="button"
                onClick={copyChatAddress}
                className="hidden sm:grid h-9 w-9 place-items-center rounded-full border border-white/10 bg-white/[0.04] text-neutral-300 transition-colors hover:border-white/30 hover:bg-white/[0.10] hover:text-white active:scale-90 cursor-pointer"
                title={addressCopied ? 'Alamat chat tersalin' : 'Salin alamat chat'}
                aria-label="Salin alamat chat"
                data-testid="copy-chat-address"
              >
                {addressCopied ? <Check className="h-4 w-4 text-emerald-400" /> : <Link2 className="h-4 w-4" />}
              </button>
            )}

            {viewChat && currentUser?.uid && !inSpecialPage && (
              <button
                type="button"
                onClick={() => openShare(viewChat.id)}
                className="grid h-8 w-8 sm:h-9 sm:w-9 place-items-center rounded-full border border-white/10 bg-white/[0.04] text-neutral-300 transition-colors hover:border-white/30 hover:bg-white/[0.10] hover:text-white active:scale-90 cursor-pointer"
                title="Bagikan obrolan ini"
                aria-label="Bagikan obrolan ini"
              >
                <Share2 className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              </button>
            )}

            {currentUser?.uid ? (
              <div className="flex items-center gap-1 sm:gap-1.5">
                {/* Profil: hanya tampilan, tidak bisa diklik */}
                <div
                  className="flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] p-0.5 sm:p-1 sm:pr-3 select-none cursor-default"
                  title={`${currentUser.displayName} (${currentUser.email || currentUser.username})`}
                >
                  <UserAvatar user={currentUser} className="h-7 w-7" ringClassName="ring-1 ring-white/35" />
                  <span className="hidden md:inline max-w-[8rem] truncate text-xs font-semibold text-neutral-100">
                    {currentUser.displayName.split(' ')[0]}
                  </span>
                </div>

                {/* Edit profil / pengaturan */}
                <button
                  type="button"
                  onClick={() => setIsSettingsModalOpen(true)}
                  className="grid h-8 w-8 sm:h-9 sm:w-9 place-items-center rounded-full border border-white/10 bg-white/[0.04] text-neutral-300 transition-colors hover:border-white/30 hover:bg-white/[0.10] hover:text-white active:scale-90 cursor-pointer"
                  title="Edit profil & pengaturan"
                  aria-label="Edit profil dan pengaturan"
                >
                  <SquarePen className="h-[14px] w-[14px] sm:h-[15px] sm:w-[15px]" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <button
                onClick={() => setIsAuthModalOpen(true)}
                className="flex shrink-0 items-center gap-1.5 sm:gap-2 whitespace-nowrap rounded-full bg-white hover:bg-neutral-100 text-neutral-900 px-2.5 sm:px-3.5 py-1.5 text-[11.5px] sm:text-xs font-bold shadow-md transition-all active:scale-95 cursor-pointer border border-neutral-200"
                title="Masuk dengan Akun Google"
              >
                <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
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
                <span className="hidden sm:inline">Masuk Google</span>
                <span className="sm:hidden">Masuk</span>
              </button>
            )}
          </div>
        </header>

        {/* Pemberitahuan: galat (merah), peringatan (kuning), atau info (perak) */}
        {banner && (
          <div
            role={banner.kind === 'error' ? 'alert' : 'status'}
            data-testid="banner"
            className={`luna-banner absolute top-[4.5rem] inset-x-3 sm:inset-x-4 z-20 mx-auto flex max-w-3xl items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs shadow-xl backdrop-blur-md ${BANNER_STYLE[banner.kind]}`}
          >
            <div className="flex min-w-0 items-center gap-2">
              {banner.kind === 'error' ? (
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
              ) : banner.kind === 'warning' ? (
                <TriangleAlert className="h-4 w-4 shrink-0 text-amber-300" />
              ) : (
                <Info className="h-4 w-4 shrink-0 text-neutral-200" />
              )}
              <span className="line-clamp-3 break-words leading-snug">{banner.text}</span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {banner.action && (
                <button
                  type="button"
                  onClick={() => {
                    const run = banner.action!.run;
                    setBanner(null);
                    run();
                  }}
                  className="rounded-md bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-white/20 active:scale-95"
                >
                  {banner.action.label}
                </button>
              )}
              <button
                onClick={() => setBanner(null)}
                className="rounded-md p-1 text-neutral-400 transition-colors hover:text-white"
                aria-label="Tutup pemberitahuan"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {inShared ? (
          /* Percakapan yang dibagikan (hanya-baca) */
          <Suspense fallback={<PageLoading />}>
            <SharedChatView id={sharedId!} />
          </Suspense>
        ) : inArtifacts ? (
          /* Brankas Artefak pengguna */
          <div className="flex-1 min-h-0 flex flex-col pt-16">
            <Suspense fallback={<PageLoading />}>
              <ArtifactsView
                user={currentUser}
                chats={chats}
                onOpenChat={(chatId) => {
                  closeSidebarOnMobile();
                  navigate(chatPath(chatId));
                }}
                onChatsChanged={() => void fetchChats(userRef.current)}
                onRequireAuth={() => setIsAuthModalOpen(true)}
              />
            </Suspense>
          </div>
        ) : inLibrary ? (
          /* Perpustakaan: komik & dongeng Indonesia */
          <Suspense fallback={<PageLoading />}>
            <Library
              pathname={pathname}
              search={search}
              onAskLuna={askLuna}
              userName={
                currentUser?.uid
                  ? (currentUser.displayName || currentUser.username || '').split(' ')[0] || undefined
                  : undefined
              }
            />
          </Suspense>
        ) : (
          <>
            <ChatView
              messages={viewChat?.messages || []}
              currentUser={currentUser || createDefaultUser('pengguna@gmail.com', 'Pengguna')}
              isLoading={isLoading}
              selectedModel={selectedModel}
              onSendPrompt={handleSendMessage}
              onRegenerate={handleRegenerate}
              onSwitchModel={handleSuggestSwitch}
              onNewChat={startNewChat}
              loadState={loadState}
              onRetryLoad={retryOpenChat}
            />

            <ChatInput
              onSendMessage={handleSendMessage}
              isLoading={isLoading}
              selectedModel={selectedModel}
              onSelectModel={chooseModel}
              onStopGeneration={handleStop}
              locked={Boolean(viewChat?.locked)}
              onNewChat={startNewChat}
              disabled={loadState !== null}
            />
          </>
        )}
      </div>

      {/* Bagikan obrolan lewat tautan publik */}
      {currentUser?.uid && (
        <ShareModal
          chatId={shareChatId}
          chatTitle={chats.find((c) => c.id === shareChatId)?.title}
          user={currentUser}
          loadChat={loadChatForShare}
          onClose={() => setShareChatId(null)}
        />
      )}

      {/* Update terbaru (slide) untuk pengguna baru */}
      {currentUser?.uid && (
        <Suspense fallback={null}>
          <WhatsNew pathname={pathname} enabled userKey={currentUser.uid} />
        </Suspense>
      )}

      {/* Tawaran beralih ke Luna Coder untuk permintaan pemrograman */}
      <CodingSwitchModal
        isOpen={pendingCoding !== null}
        onConfirmSwitch={handleConfirmSwitchToCoder}
        onDecline={handleDeclineSwitchToCoder}
        currentModelName={getModelDef(selectedModel).name}
        userPromptSnippet={pendingCoding?.text}
      />

      {/* Login Google */}
      <AuthModal
        isOpen={isAuthModalOpen}
        onClose={() => {
          setIsAuthModalOpen(false);
          setPendingMessage(null);
        }}
        currentUser={currentUser}
        onLoginSuccess={handleLoginSuccess}
      />

      {/* Dashboard Profil, Trafik & Pengaturan */}
      <SettingsModal
        isOpen={isSettingsModalOpen}
        onClose={() => setIsSettingsModalOpen(false)}
        currentUser={currentUser || createDefaultUser('pengguna', 'Pengguna Tamu')}
        onUpdateUser={(updated) => {
          if (updated.uid) setCurrentUser(updated);
        }}
        onRequireAuth={() => {
          setIsSettingsModalOpen(false);
          setIsAuthModalOpen(true);
        }}
        onClearHistory={handleClearHistory}
        totalChats={chats.length}
        chats={chats}
        selectedModel={selectedModel}
        activeChatMessageCount={viewChat?.messages?.length ?? 0}
        onOpenChat={(chatId) => {
          setIsSettingsModalOpen(false);
          closeSidebarOnMobile();
          navigate(chatPath(chatId));
        }}
      />
    </div>
  );
}

function PageLoading() {
  return (
    <div className="flex flex-1 items-center justify-center text-sm text-neutral-400" role="status">
      <span className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-neutral-700 border-t-white" />
      Memuat...
    </div>
  );
}
