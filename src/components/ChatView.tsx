import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { ChatMessage, ModelVariant, UserProfile } from '../types';
import { copyText } from '../utils/clipboard';
import { resolveAttachment } from '../utils/attachment';
import { speak, stopSpeaking } from '../utils/speech';
import { AssistantMessage } from './chat/AssistantMessage';
import { EmptyState } from './chat/EmptyState';
import { ImageLightbox } from './chat/ImageLightbox';
import type { PreviewImage } from './chat/ImageLightbox';
import { UserMessage } from './chat/UserMessage';

interface ChatViewProps {
  messages: ChatMessage[];
  currentUser: UserProfile;
  isLoading: boolean;
  selectedModel: ModelVariant;
  onSendPrompt: (prompt: string) => void | Promise<void>;
  onRegenerate: () => void | Promise<void>;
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
}

/** Satu baris obrolan. Dibungkus memo: saat jawaban mengalir, hanya baris yang berubah yang dirender ulang. */
const MessageRow = React.memo(function MessageRow({ msg, ...rest }: RowProps) {
  const [fresh] = useState(() => Date.now() - msg.createdAt < FRESH_MS);
  if (msg.role === 'system') return null;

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

export const ChatView: React.FC<ChatViewProps> = ({
  messages,
  currentUser,
  isLoading,
  selectedModel,
  onSendPrompt,
  onRegenerate,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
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

  // --- Gulir ---
  const pinToBottom = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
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
  }, [firstId, pinToBottom]);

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

  const isEmpty = messages.length === 0;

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
            ? 'flex flex-col justify-center overflow-y-auto pb-4 pt-20 sm:overflow-y-hidden sm:pt-24'
            : 'overflow-y-auto pb-6 pt-20 sm:pt-22'
        }`}
      >
        <div ref={contentRef} className="mx-auto w-full max-w-3xl">
          {isEmpty ? (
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
              className="pointer-events-auto grid h-10 w-10 place-items-center rounded-full border border-white/10 bg-[#1a1922]/95 text-neutral-200 shadow-lg shadow-black/40 backdrop-blur transition-colors hover:bg-[#25232f] hover:text-white active:scale-90"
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
