import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, ImageIcon, Loader2, Lock, Mic, MicOff, Paperclip, Plus, Square, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';

import type { AttachedFile, AttachedImage, ModelVariant, SendOptions } from '../types';
import { ModelSelector } from './ModelSelector';
import { FileCard } from './FileCard';
import { getModelDef } from '../models';
import { detectFileKind, formatBytes } from '../utils/fileType';
import { MAX_FILE_BYTES, readFileForAI } from '../utils/fileText';
import { optimizeImage } from '../utils/imageOptimizer';
import { readHead, sniffImage } from '../utils/imageDecode';

export interface SlashTool {
  id: string;
  command: string;
  name: string;
  desc: string;
}

export const SLASH_TOOLS: SlashTool[] = [
  {
    id: 'tiktoknowm',
    command: '/tiktoknowm',
    name: 'Download TikTok No WM',
    desc: 'Unduh video TikTok tanpa watermark otomatis',
  },
  {
    id: 'hapuslatarbelakang',
    command: '/hapuslatarbelakang',
    name: 'Hapus Latar Belakang',
    desc: 'Hapus background foto menjadi transparan',
  },
];

interface ChatInputProps {
  onSendMessage: (message: string, options?: SendOptions) => void;
  isLoading: boolean;
  selectedModel: ModelVariant;
  onSelectModel: (variant: ModelVariant) => void;
  onStopGeneration?: () => void;
  /** Percakapan dikunci (melanggar kebijakan): kolom pesan diganti pemberitahuan dan tombol obrolan baru. */
  locked?: boolean;
  onNewChat?: () => void;
  /** Sementara tidak bisa mengirim (mis. obrolan sedang dibuka dari alamat /chat/ID). */
  disabled?: boolean;
}

/** Foto kamera modern bisa puluhan MB; gambar diperkecil di perangkat sebelum dikirim, jadi batasnya longgar. */
const MAX_IMAGE_BYTES = 80 * 1024 * 1024;

/**
 * Apakah berkas ini gambar? Nama/MIME dicek lebih dulu; bila tidak membantu (galeri ponsel sering memberi nama tanpa
 * ekstensi dan MIME kosong), isi berkasnya yang diperiksa.
 */
async function isImageFile(file: File): Promise<boolean> {
  if (file.type.startsWith('image/') || detectFileKind(file.name, file.type) === 'image') return true;
  if (file.type && file.type !== 'application/octet-stream') return false;
  try {
    return sniffImage(await readHead(file, 64 * 1024)) !== null;
  } catch {
    return false;
  }
}

function hasFiles(e: React.DragEvent): boolean {
  return Array.from(e.dataTransfer?.types ?? []).includes('Files');
}

const cardShell =
  'relative flex w-full min-w-0 max-w-[20rem] items-center gap-3 rounded-2xl border border-neutral-700/70 bg-[#1b1a24] p-2.5 pr-9';

export const ChatInput: React.FC<ChatInputProps> = ({
  onSendMessage,
  isLoading,
  selectedModel,
  onSelectModel,
  onStopGeneration,
  locked = false,
  onNewChat,
  disabled = false,
}) => {
  const [text, setText] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [imageAttachment, setImageAttachment] = useState<AttachedImage | null>(null);
  const [imageBusy, setImageBusy] = useState(false);
  const [imageStatus, setImageStatus] = useState<string | null>(null);
  const [fileAttachment, setFileAttachment] = useState<AttachedFile | null>(null);
  const [fileReading, setFileReading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [showToolsMenu, setShowToolsMenu] = useState(false);

  const toolsMenuRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<any>(null);

  // Token menolak hasil proses yang sudah usang (lampiran dihapus / diganti saat masih diproses)
  const imageTokenRef = useRef(0);
  const fileTokenRef = useRef(0);
  const fileRef = useRef<AttachedFile | null>(null);

  const modelDef = getModelDef(selectedModel);

  useEffect(() => {
    if (!showToolsMenu) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (toolsMenuRef.current && !toolsMenuRef.current.contains(e.target as Node)) {
        setShowToolsMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showToolsMenu]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop?.();
      } catch {
        // abaikan
      }
      recognitionRef.current = null;
    };
  }, []);

  // Perangkat sentuh: Enter = baris baru. Desktop: Enter = kirim, Shift+Enter = baris baru.
  const isTouch = useMemo(
    () => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches,
    []
  );

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 28), 160)}px`;
  }, [text]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(t);
  }, [notice]);

  useEffect(
    () => () => {
      recognitionRef.current?.abort?.();
      // Lampiran yang belum terkirim tidak dipakai lagi: lepaskan URL sementaranya
      const pending = fileRef.current;
      if (pending?.url) URL.revokeObjectURL(pending.url);
    },
    []
  );

  const handleTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    setText(val);
    if (val === '/') setShowToolsMenu(true);
    else if (showToolsMenu) setShowToolsMenu(false);
  };

  const handleSelectTool = (tool: SlashTool) => {
    setText(`${tool.command} `);
    setShowToolsMenu(false);
    setTimeout(() => textareaRef.current?.focus(), 50);
  };

  // ---------- Lampiran ----------

  const setFile = (next: AttachedFile | null) => {
    fileRef.current = next;
    setFileAttachment(next);
  };

  /** Buang berkas yang belum terkirim (URL sementara dilepas). */
  const discardFile = () => {
    fileTokenRef.current++;
    const prev = fileRef.current;
    if (prev?.url) URL.revokeObjectURL(prev.url);
    setFile(null);
    setFileReading(false);
  };

  const discardImage = () => {
    imageTokenRef.current++;
    setImageAttachment(null);
    setImageBusy(false);
    setImageStatus(null);
  };

  const attachImage = useCallback(async (file: File) => {
    if (file.size > MAX_IMAGE_BYTES) {
      setNotice(`Ukuran gambar maksimal ${Math.round(MAX_IMAGE_BYTES / (1024 * 1024))} MB.`);
      return;
    }
    const token = ++imageTokenRef.current;
    setImageBusy(true);
    setImageStatus(null);
    try {
      // Perkecil & kompres dulu agar cepat dikirim dan muat di batas ukuran permintaan server.
      // Format dikenali dari isi berkas; HEIC dikonversi otomatis bila peramban tidak bisa membukanya.
      const optimized = await optimizeImage(file, {
        fileName: file.name,
        onStatus: (message) => {
          if (token === imageTokenRef.current) setImageStatus(message);
        },
      });
      if (token !== imageTokenRef.current) return;
      setImageAttachment({
        dataUrl: optimized.dataUrl,
        name: optimized.name,
        size: optimized.size,
        file: optimized.blob ? new File([optimized.blob], optimized.name, { type: optimized.mime }) : file,
      });
    } catch (err) {
      if (token === imageTokenRef.current) {
        setNotice(err instanceof Error ? err.message : 'Gagal membaca gambar. Coba berkas lain.');
      }
    } finally {
      if (token === imageTokenRef.current) {
        setImageBusy(false);
        setImageStatus(null);
      }
    }
  }, []);

  const attachDocument = useCallback(async (file: File) => {
    if (file.size > MAX_FILE_BYTES) {
      setNotice('Ukuran berkas maksimal 25 MB.');
      return;
    }
    discardFile();
    const token = ++fileTokenRef.current;
    const base: AttachedFile = {
      name: file.name,
      size: file.size,
      type: file.type || undefined,
      // Tautan sementara agar berkas bisa diunduh lagi dari gelembung chat pada sesi ini
      url: URL.createObjectURL(file),
      file,
    };
    setFile(base);
    setFileReading(true);
    try {
      // Isi dokumen dibaca di perangkat pengguna (PDF, Word, Excel, PowerPoint, teks, kode, ZIP)
      const result = await readFileForAI(file, file.name, file.type);
      if (token !== fileTokenRef.current) return;
      setFile({
        ...base,
        text: result.text || undefined,
        truncated: result.truncated || undefined,
        pages: result.pages,
        note: result.note,
      });
    } catch (err) {
      if (token === fileTokenRef.current) {
        setFile({ ...base, note: err instanceof Error ? err.message : 'Isi berkas tidak dapat dibaca.' });
      }
    } finally {
      if (token === fileTokenRef.current) setFileReading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const attachFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      const flags = await Promise.all(files.map((f) => isImageFile(f)));
      const image = files.find((_, i) => flags[i]);
      const doc = files.find((_, i) => !flags[i]);
      if (image) void attachImage(image);
      if (doc) void attachDocument(doc);
      if (files.length > (image ? 1 : 0) + (doc ? 1 : 0)) {
        setNotice('Hanya satu gambar dan satu berkas yang bisa dilampirkan sekaligus.');
      }
    },
    [attachImage, attachDocument]
  );

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    void attachFiles(files);
  };

  // Tempel dari papan klip: hanya ambil berkas bila tidak ada teks
  // (menyalin sel Excel / teks Word juga menyertakan gambar, dan itu tidak boleh menggantikan teksnya).
  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const data = e.clipboardData;
    if (!data || data.files.length === 0) return;
    if (data.getData('text/plain')) return;
    e.preventDefault();
    void attachFiles(Array.from(data.files));
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    // Berpindah ke elemen anak juga memicu dragleave; abaikan agar tampilan tidak berkedip
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    setIsDragging(false);
    void attachFiles(Array.from(e.dataTransfer.files));
  };

  // ---------- Kirim ----------

  const hasContent = text.trim().length > 0 || imageAttachment !== null || fileAttachment !== null;
  const canSubmit = hasContent && !isLoading && !disabled && !imageBusy && !fileReading;

  const handleSend = () => {
    if (!canSubmit) return;
    onSendMessage(text.trim(), {
      image: imageAttachment || undefined,
      fileAttachment: fileAttachment || undefined,
    });

    setText('');
    setShowToolsMenu(false);
    // Berkas ikut terkirim: URL sementaranya masih dipakai gelembung chat, jadi tidak dilepas di sini
    imageTokenRef.current++;
    fileTokenRef.current++;
    setImageAttachment(null);
    setFile(null);
    if (isTouch) textareaRef.current?.blur();
    else textareaRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || isTouch) return;
    e.preventDefault();
    handleSend();
  };

  const toggleSpeechRecognition = () => {
    if (isListening) {
      recognitionRef.current?.stop?.();
      return;
    }

    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setNotice('Browser ini belum mendukung input suara.');
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognition.lang = 'id-ID';
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.onstart = () => setIsListening(true);
      recognition.onresult = (event: any) => {
        const transcript = event.results?.[0]?.[0]?.transcript;
        if (transcript) setText((prev) => (prev ? `${prev} ${transcript}` : transcript));
      };
      recognition.onerror = (event: any) => {
        setIsListening(false);
        if (event?.error === 'not-allowed') setNotice('Izin mikrofon ditolak. Aktifkan di pengaturan browser.');
      };
      recognition.onend = () => {
        setIsListening(false);
        recognitionRef.current = null;
      };
      recognitionRef.current = recognition;
      recognition.start();
    } catch (err) {
      console.error('Speech recognition error:', err);
      setIsListening(false);
    }
  };

  const iconBtn =
    'flex h-10 w-10 sm:h-9 sm:w-9 items-center justify-center rounded-full text-neutral-400 hover:text-violet-100 hover:bg-violet-500/10 active:scale-90 transition-all duration-150';

  const placeholder = disabled
    ? 'Membuka obrolan...'
    : isLoading
    ? 'Luna sedang menjawab...'
    : fileAttachment
    ? 'Tanyakan sesuatu tentang dokumen ini, atau langsung kirim...'
    : imageAttachment
    ? 'Tanyakan sesuatu tentang gambar ini, atau langsung kirim...'
    : modelDef.placeholder;

  const showAttachments = !!(imageAttachment || imageBusy || fileAttachment || notice);

  if (locked) {
    return (
      <div className="w-full max-w-3xl mx-auto px-3 sm:px-4 pt-1 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:pb-4 shrink-0">
        <div
          role="status"
          data-testid="locked-bar"
          className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 rounded-[26px] border border-rose-500/25 bg-rose-500/[0.07] px-4 py-3"
        >
          <div className="flex min-w-0 items-center gap-2.5 text-xs leading-snug text-rose-100">
            <Lock className="h-4 w-4 shrink-0 text-rose-300" aria-hidden="true" />
            <span>Percakapan ini dikunci, jadi tidak bisa dilanjutkan. Obrolan baru tetap bisa.</span>
          </div>
          <button
            type="button"
            onClick={onNewChat}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-semibold text-neutral-900 transition-all hover:bg-neutral-100 active:scale-95"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Obrolan baru
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-3xl mx-auto px-3 sm:px-4 pt-1 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:pb-4 shrink-0">
      {/* Lampiran dan pemberitahuan */}
      {showAttachments && (
        <div className="mb-2 flex flex-wrap items-start gap-2">
          <AnimatePresence initial={false}>
            {fileAttachment && (
              <motion.div
                key="file"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 4 }}
                transition={{ duration: 0.16, ease: 'easeOut' }}
                className="w-full max-w-[20rem]"
              >
                <FileCard
                  file={fileAttachment}
                  variant="composer"
                  status={fileReading ? 'reading' : 'ready'}
                  onRemove={discardFile}
                />
              </motion.div>
            )}

            {(imageAttachment || imageBusy) && (
              <motion.div
                key="image"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 4 }}
                transition={{ duration: 0.16, ease: 'easeOut' }}
                className="w-full max-w-[20rem]"
              >
                {imageAttachment ? (
                  <div className={cardShell}>
                    <img
                      src={imageAttachment.dataUrl}
                      alt={imageAttachment.name}
                      className="h-[41px] w-[41px] shrink-0 rounded-lg border border-neutral-700/70 bg-neutral-900 object-cover"
                    />
                    <div className="min-w-0 flex-1 text-left">
                      <div className="truncate text-[13px] font-semibold leading-snug text-neutral-50" title={imageAttachment.name}>
                        {imageAttachment.name}
                      </div>
                      <div className="mt-0.5 truncate text-[11px] leading-snug text-neutral-400">
                        Gambar · {formatBytes(imageAttachment.size || 0)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={discardImage}
                      className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full text-neutral-400 transition-colors hover:bg-neutral-700 hover:text-white"
                      aria-label="Hapus gambar lampiran"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                ) : (
                  <div className={`${cardShell} text-[12px] text-neutral-300`}>
                    <Loader2 className="h-4 w-4 animate-spin text-neutral-400" />
                    {imageStatus || 'Menyiapkan gambar...'}
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          {notice && (
            <div role="status" className="fade-in rounded-lg border border-rose-800/60 bg-rose-950/50 px-3 py-1.5 text-xs text-rose-200">
              {notice}
            </div>
          )}
        </div>
      )}

      {/* Pemilih model */}
      <div className="flex items-center justify-between mb-2 px-0.5">
        <ModelSelector selectedModel={selectedModel} onSelectModel={onSelectModel} disabled={isLoading} />
      </div>

      {/* Kotak pesan (bisa menerima seret-lepas dan tempel berkas) */}
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`relative flex flex-col rounded-[26px] border bg-gradient-to-b from-[#151023]/95 to-[#0f0b1a]/95 backdrop-blur-md transition-all duration-200 ${
          isDragging
            ? 'border-violet-400/70 shadow-[0_0_0_3px_rgba(139,92,246,0.2),0_18px_40px_-16px_rgba(124,58,237,0.5)]'
            : 'border-violet-300/[0.11] shadow-[0_14px_38px_-16px_rgba(0,0,0,0.8)] focus-within:border-violet-400/45 focus-within:shadow-[0_0_0_3px_rgba(139,92,246,0.12),0_18px_44px_-16px_rgba(109,40,217,0.35)]'
        }`}
      >
        {isDragging && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-[26px] bg-[#140e24]/92 text-sm font-medium text-violet-100">
            Lepaskan untuk melampirkan
          </div>
        )}

        <input type="file" ref={fileInputRef} onChange={handleFileChange} multiple className="hidden" />
        <input
          type="file"
          ref={imageInputRef}
          onChange={handleFileChange}
          accept="image/*"
          className="hidden"
        />

        <div className="px-4 pt-3 pb-1">
          <textarea
            ref={textareaRef}
            value={text}
            onChange={handleTextChange}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            placeholder={placeholder}
            rows={1}
            enterKeyHint={isTouch ? 'enter' : 'send'}
            aria-label="Pesan untuk Luna"
            className="block w-full resize-none bg-transparent text-base sm:text-[15px] text-neutral-100 placeholder-neutral-500 outline-none max-h-40 leading-relaxed"
          />
        </div>

        <div className="flex items-center justify-between px-2 sm:px-3 pb-2 pt-0.5">
          <div className="flex items-center gap-1 sm:gap-1.5">
            <button
              type="button"
              onClick={() => imageInputRef.current?.click()}
              className={`${iconBtn} ${imageAttachment ? '!text-neutral-100 !bg-neutral-800' : ''}`}
              title="Kirim gambar ke Luna"
              aria-label="Kirim gambar ke Luna"
            >
              <ImageIcon className="h-[18px] w-[18px]" />
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className={`${iconBtn} ${fileAttachment ? '!text-neutral-100 !bg-neutral-800' : ''}`}
              title="Lampirkan dokumen (PDF, Word, Excel, PowerPoint, teks, kode, ZIP)"
              aria-label="Lampirkan dokumen"
            >
              <Paperclip className="h-[18px] w-[18px]" />
            </button>

            {/* Tombol mode Tools */}
            <div className="relative" ref={toolsMenuRef}>
              <button
                type="button"
                onClick={() => setShowToolsMenu((prev) => !prev)}
                className={`${iconBtn} ${showToolsMenu ? '!text-neutral-100 !bg-neutral-800' : ''}`}
                title="Mode Tools (/)"
                aria-label="Mode Tools"
                aria-expanded={showToolsMenu}
              >
                <span className="font-mono text-base font-normal leading-none select-none">/</span>
              </button>

              <AnimatePresence>
                {showToolsMenu && (
                  <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 6 }}
                    transition={{ duration: 0.16, ease: 'easeOut' }}
                    className="absolute left-0 bottom-full mb-2 w-60 sm:w-64 rounded-xl bg-[#1c1a24] border border-neutral-700/60 p-1 shadow-xl z-50 overflow-hidden"
                  >
                    <div className="flex flex-col">
                      {SLASH_TOOLS.map((tool) => (
                        <button
                          key={tool.id}
                          type="button"
                          onClick={() => handleSelectTool(tool)}
                          className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-neutral-800 active:bg-neutral-700 transition cursor-pointer"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-mono text-xs font-semibold text-neutral-200">{tool.command}</span>
                            <span className="text-[10px] text-emerald-400 font-medium">Aktif</span>
                          </div>
                          <div className="text-[11px] text-neutral-400 mt-0.5 leading-snug">{tool.desc}</div>
                        </button>
                      ))}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <button
              type="button"
              onClick={toggleSpeechRecognition}
              className={`${iconBtn} ${isListening ? '!bg-rose-500/20 !text-rose-400 animate-pulse' : ''}`}
              title={isListening ? 'Hentikan perekaman' : 'Ketik dengan suara (Bahasa Indonesia)'}
              aria-label={isListening ? 'Hentikan perekaman' : 'Ketik dengan suara'}
            >
              {isListening ? <MicOff className="h-[18px] w-[18px]" /> : <Mic className="h-[18px] w-[18px]" />}
            </button>
          </div>

          {isLoading ? (
            <button
              type="button"
              onClick={onStopGeneration}
              className="flex h-10 w-10 sm:h-9 sm:w-9 items-center justify-center rounded-full bg-white text-[#120c21] shadow-[0_0_20px_-4px_rgba(255,255,255,0.45)] hover:bg-violet-100 active:scale-90 transition-all"
              title="Hentikan jawaban"
              aria-label="Hentikan jawaban"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSend}
              disabled={!canSubmit}
              className={`flex h-10 w-10 sm:h-9 sm:w-9 items-center justify-center rounded-full transition-all duration-200 ${
                canSubmit
                  ? 'bg-gradient-to-tr from-violet-600 via-purple-500 to-fuchsia-400 text-white shadow-[0_8px_22px_-6px_rgba(139,92,246,0.75)] hover:brightness-110 active:scale-90'
                  : 'bg-white/[0.06] text-neutral-500 cursor-not-allowed'
              }`}
              title={fileReading || imageBusy ? 'Menyiapkan lampiran...' : 'Kirim pesan'}
              aria-label="Kirim pesan"
            >
              <ArrowUp className="h-[18px] w-[18px] stroke-[2.5]" />
            </button>
          )}
        </div>
      </div>

      <div className="mt-2 text-center text-[11px] leading-snug text-neutral-400">
        Luna dapat membuat kekeliruan. Verifikasi informasi penting.
      </div>
    </div>
  );
};
