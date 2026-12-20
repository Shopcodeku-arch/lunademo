import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, WifiOff } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { ChatMessage, ModelVariant, UserProfile } from '../types';
import { copyText } from '../utils/clipboard';
import { resolveAttachment } from '../utils/attachment';
import { speak, stopSpeaking } from '../utils/speech';
import { AssistantMessage } from './chat/AssistantMessage';
import { EmptyState } from './chat/EmptyState';
import { ImageLightbox } from './chat/ImageLightbox';
import type { PreviewImage } from './chat/ImageLightbox';
import { SystemNote } from './chat/SystemNote';
import { UserMessage } from './chat/UserMessage';

interface ChatViewProps {
  messages: ChatMessage[];
  currentUser: UserProfile;
  isLoading: boolean;
  selectedModel: ModelVariant;
  onSendPrompt: (prompt: string) => void | Promise<void>;
  onRegenerate: () => void | Promise<void>;
  /** Pindah ke model yang disarankan Luna dan jawab ulang pertanyaan tadi. */
  onSwitchModel?: (model: ModelVariant) => void;
  /** Mulai obrolan baru (dari catatan "percakapan dikunci" dan layar galat). */
  onNewChat?: () => void;
  /** Obrolan dari alamat /chat/ID sedang dibuka ('loading') atau gagal dibuka karena jaringan ('failed'). */
  loadState?: 'loading' | 'failed' | null;
  onRetryLoad?: () => void;
}

/** Pesan yang baru dibuat (< 4 detik) masuk dengan animasi; riwayat lama muncul langsung tanpa animasi. */
const FRESH_MS = 4000;

interface RowProps {
  msg: ChatMessage;
  userQuestion?: string;
  isLast: boolean;
  busy: boolean;
  copied: boolean;
  speaking: boolean;
  onCopy: (id: string, text: string) => void;
  onSpeak: (id: string, text: string) => void;
  onRegenerate: () => void;
  onPreviewImage: (image: PreviewImage) => void;
  onSwitchModel: (model: ModelVariant) => void;
  onNewChat: () => void;
}

/** Satu baris obrolan. Dibungkus memo: saat jawaban mengalir, hanya baris yang berubah yang dirender ulang. */
const MessageRow = React.memo(function MessageRow({ msg, onNewChat, ...rest }: RowProps) {
  const [fresh] = useState(() => Date.now() - msg.createdAt < FRESH_MS);
  if (msg.role === 'system') {
    if (!msg.kind) return null;
    return (
      <div className={`w-full max-w-full ${fresh ? 'msg-in' : ''}`}>
        <SystemNote msg={msg} onNewChat={onNewChat} />
      </div>
    );
  }

  return (
    <div className={`w-full max-w-full ${fresh ? 'msg-in' : ''}`}>
      {msg.role === 'user' ? (
        <UserMessage msg={msg} onPreviewImage={rest.onPreviewImage} />
      ) : (
        <AssistantMessage msg={msg} {...rest} />
      )}
    </div>
  );
});

/** Kerangka saat obrolan dari alamat /chat/ID sedang diambil dari database. */
const ChatSkeleton: React.FC = () => (
  <div className="flex w-full max-w-full flex-col gap-7 pb-6" role="status" aria-label="Membuka obrolan" data-testid="chat-skeleton">
    <div className="flex justify-end">
      <div className="h-11 w-3/5 max-w-xs animate-pulse rounded-2xl rounded-br-md bg-white/[0.06]" />
    </div>
    <div className="flex items-start gap-3">
      <div className="h-9 w-9 shrink-0 animate-pulse rounded-full bg-white/[0.06]" />
      <div className="flex-1 space-y-2.5 pt-2">
        <div className="h-3 w-24 animate-pulse rounded bg-white/[0.07]" />
        <div className="h-3 w-full animate-pulse rounded bg-white/[0.05]" />
        <div className="h-3 w-11/12 animate-pulse rounded bg-white/[0.05]" />
        <div className="h-3 w-2/3 animate-pulse rounded bg-white/[0.05]" />
      </div>
    </div>
  </div>
);

export const ChatView: React.FC<ChatViewProps> = ({
  messages,
  currentUser,
  isLoading,
  selectedModel,
  onSendPrompt,
  onRegenerate,
  onSwitchModel,
  onNewChat,
  loadState = null,
  onRetryLoad,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  /** Layar awal (belum ada pesan). Di sini TIDAK boleh menempel ke dasar: sapaan ada di atas dan harus tetap terlihat. */
  const isEmpty = messages.length === 0 && !loadState;
  const emptyRef = useRef(isEmpty);
  emptyRef.current = isEmpty;
  /** true = layar mengikuti pesan terbaru. Menjadi false bila pengguna menggulir ke atas untuk membaca. */
  const stickRef = useRef(true);
  /** Posisi gulir terakhir, untuk mengenali arah gulir. */
  const lastTopRef = useRef(0);
  /** Waktu terakhir pengguna menyentuh / memutar roda / menekan tombol gulir. Gulir tanpa niat pengguna (mis. posisi
   *  terpotong karena isi menyusut sesaat) tidak boleh menghentikan pengikutan. */
  const intentAtRef = useRef(-Infinity);
  const markIntent = useCallback(() => {
    intentAtRef.current = performance.now();
  }, []);
  const [showScrollDown, setShowScrollDown] = useState(false);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewImage | null>(null);
  const copyTimer = useRef<number | undefined>(undefined);
  const speakingRef = useRef<string | null>(null);

  // Pegangan stabil: App membuat fungsi baru di setiap render, dan itu tidak boleh membuat semua baris dirender ulang.
  const regenerateRef = useRef(onRegenerate);
  regenerateRef.current = onRegenerate;
  const handleRegenerate = useCallback(() => {
    void regenerateRef.current();
  }, []);
  const switchRef = useRef(onSwitchModel);
  switchRef.current = onSwitchModel;
  const handleSwitchModel = useCallback((model: ModelVariant) => switchRef.current?.(model), []);
  const newChatRef = useRef(onNewChat);
  newChatRef.current = onNewChat;
  const handleNewChat = useCallback(() => newChatRef.current?.(), []);

  // --- Gulir ---
  // Penyebab sapaan "tertutup header" di HP: layar awal yang lebih tinggi dari layar (nama panjang yang turun beberapa baris,
  // layar pendek) ikut ditempelkan ke dasar seperti obrolan, sehingga bagian atasnya (sapaan) tergulir ke balik header.
  const pinToBottom = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = emptyRef.current ? 0 : el.scrollHeight;
    lastTopRef.current = el.scrollTop;
  }, []);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const top = el.scrollTop;
    const distance = el.scrollHeight - top - el.clientHeight;
    const scrolledUp = top < lastTopRef.current - 1;
    lastTopRef.current = top;
    // Hanya gulir KE ATAS yang disengaja pengguna yang menghentikan pengikutan. Jarak ke dasar yang membesar karena isi
    // bertambah (gambar selesai dimuat, jawaban mengalir) atau posisi yang terpotong saat isi menyusut tidak boleh
    // melepasnya; ResizeObserver di bawah menariknya turun lagi.
    if (scrolledUp && performance.now() - intentAtRef.current < 800) stickRef.current = false;
    if (distance < 24) stickRef.current = true;
    setShowScrollDown(distance > 240);
  }, []);

  const scrollToBottom = useCallback(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, []);

  // Tinggi isi bertambah (jawaban mengalir, gambar selesai dimuat, blok kode membesar) atau area gulir menyusut
  // (kolom pesan membesar, keyboard HP terbuka): tetap di dasar bila sedang mengikuti.
  useEffect(() => {
    const content = contentRef.current;
    const viewport = scrollRef.current;
    if (!content || !viewport || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (stickRef.current) pinToBottom();
    });
    observer.observe(content);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [pinToBottom]);

  // Tombol keyboard yang menggulir ke atas dianggap niat pengguna juga
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'PageUp' || e.key === 'Home' || e.key === 'ArrowUp') markIntent();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [markIntent]);

  // Obrolan dibuka / diganti: langsung ke pesan terbaru (tanpa animasi gulir panjang)
  const firstId = messages[0]?.id;
  useLayoutEffect(() => {
    stickRef.current = true;
    pinToBottom();
  }, [firstId, isEmpty, pinToBottom]);

  // Pengguna mengirim pesan: selalu turun ke bawah, walau tadinya sedang membaca riwayat
  const last = messages[messages.length - 1];
  const lastId = last?.id;
  const lastRole = last?.role;
  useLayoutEffect(() => {
    if (lastRole === 'user') {
      stickRef.current = true;
      pinToBottom();
    }
  }, [lastId, lastRole, pinToBottom]);

  // --- Salin & suara ---
  const handleCopy = useCallback(async (id: string, text: string) => {
    if (!(await copyText(text))) return;
    setCopiedId(id);
    window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopiedId(null), 2000);
  }, []);

  const handleSpeak = useCallback((id: string, text: string) => {
    if (speakingRef.current === id) {
      stopSpeaking();
      speakingRef.current = null;
      setSpeakingId(null);
      return;
    }
    speakingRef.current = id;
    setSpeakingId(id);
    speak(text, () => {
      if (speakingRef.current === id) {
        speakingRef.current = null;
        setSpeakingId(null);
      }
    });
  }, []);

  useEffect(
    () => () => {
      window.clearTimeout(copyTimer.current);
      stopSpeaking();
    },
    []
  );

  const closePreview = useCallback(() => setPreview(null), []);

  // Pertanyaan pengguna sebelum tiap jawaban (untuk sorotan kata kunci), dihitung sekali per perubahan, bukan per jawaban
  const questions = useMemo(() => {
    const map = new Map<string, string | undefined>();
    let lastQuestion: string | undefined;
    for (const m of messages) {
      if (m.role === 'user') lastQuestion = resolveAttachment(m).text;
      else map.set(m.id, lastQuestion);
    }
    return map;
  }, [messages]);

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        onWheel={markIntent}
        onTouchStart={markIntent}
        onTouchMove={markIntent}
        onPointerDown={markIntent}
        className={`scrollbar-thin w-full min-h-0 flex-1 overflow-x-hidden overscroll-none px-4 [overflow-anchor:none] ${
          isEmpty
            ? 'flex flex-col overflow-y-auto pb-4 pt-20 sm:pt-24'
            : 'overflow-y-auto pb-6 pt-20 sm:pt-22'
        }`}
      >
        {/* Layar awal dipusatkan dengan margin otomatis: bila isinya lebih tinggi dari layar (nama panjang, layar pendek),
            ia mulai dari atas dan bisa digulir, tidak terpotong di bawah header seperti pada justify-center. */}
        <div ref={contentRef} className={`mx-auto w-full max-w-3xl ${isEmpty ? 'my-auto' : ''}`}>
          {loadState === 'loading' ? (
            <ChatSkeleton />
          ) : loadState === 'failed' ? (
            <div className="mx-auto flex max-w-sm flex-col items-center gap-3 py-16 text-center" role="alert" data-testid="chat-load-failed">
              <div className="grid h-12 w-12 place-items-center rounded-full bg-amber-500/10 text-amber-300">
                <WifiOff className="h-5 w-5" aria-hidden="true" />
              </div>
              <p className="text-sm font-semibold text-neutral-100">Obrolan belum bisa dibuka</p>
              <p className="text-xs leading-relaxed text-neutral-400">
                Koneksi ke database terputus. Obrolan ini tidak hilang, coba lagi sebentar lagi.
              </p>
              <div className="mt-1 flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={onRetryLoad}
                  className="rounded-full bg-violet-500 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-violet-400 active:scale-95"
                >
                  Coba lagi
                </button>
                <button
                  type="button"
                  onClick={onNewChat}
                  className="rounded-full border border-white/10 px-4 py-2 text-xs font-semibold text-neutral-200 transition-colors hover:bg-white/[0.06] active:scale-95"
                >
                  Obrolan baru
                </button>
              </div>
            </div>
          ) : isEmpty ? (
            <EmptyState currentUser={currentUser} selectedModel={selectedModel} onSendPrompt={onSendPrompt} />
          ) : (
            <div className="flex w-full max-w-full flex-col gap-6 pb-6" role="log" aria-live="off" aria-label="Percakapan">
              {messages.map((msg, i) => {
                const isLastRow = i === messages.length - 1;
                return (
                  <MessageRow
                    key={msg.id}
                    msg={msg}
                    userQuestion={questions.get(msg.id)}
                    isLast={isLastRow}
                    busy={isLastRow && isLoading}
                    copied={copiedId === msg.id}
                    speaking={speakingId === msg.id}
                    onCopy={handleCopy}
                    onSpeak={handleSpeak}
                    onRegenerate={handleRegenerate}
                    onPreviewImage={setPreview}
                    onSwitchModel={handleSwitchModel}
                    onNewChat={handleNewChat}
                  />
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Tombol gulir ke pesan terbaru */}
      <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex justify-center">
        <AnimatePresence>
          {showScrollDown && !isEmpty && (
            <motion.button
              key="scroll-down"
              type="button"
              onClick={scrollToBottom}
              initial={{ opacity: 0, y: 10, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.9 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="pointer-events-auto grid h-10 w-10 place-items-center rounded-full border border-violet-300/20 bg-[#150f24]/95 text-violet-100 shadow-[0_10px_28px_-8px_rgba(124,58,237,0.55)] backdrop-blur-md transition-all hover:border-violet-400/45 hover:bg-[#1f1636] hover:text-white active:scale-90"
              aria-label="Gulir ke pesan terbaru"
              title="Ke pesan terbaru"
            >
              <ArrowDown className="h-[18px] w-[18px]" />
            </motion.button>
          )}
        </AnimatePresence>
      </div>

      <AnimatePresence>{preview && <ImageLightbox key="lightbox" image={preview} onClose={closePreview} />}</AnimatePresence>
    </div>
  );
};
