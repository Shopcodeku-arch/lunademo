import React from 'react';
import { Check, Copy, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import type { ChatMessage } from '../../types';
import { getModelLabel } from '../../utils/modelLabel';
import { MarkdownRenderer } from '../MarkdownRenderer';
import { speechSupported } from '../../utils/speech';
import { LunaOrb } from '../LunaOrb';
import { DexterLoader } from '../DexterLoader';
import { FileCard } from '../FileCard';
import { ErrorNotice, ImageResultCard, TikTokCard, ToolProgress } from './ToolCards';
import type { PreviewImage } from './ImageLightbox';

interface AssistantMessageProps {
  msg: ChatMessage;
  /** Pertanyaan pengguna sebelum jawaban ini (untuk menyorot kata kunci). */
  userQuestion?: string;
  /** Jawaban terakhir di obrolan: hanya ini yang boleh "Buat ulang". */
  isLast: boolean;
  /** Luna sedang bekerja (menjawab atau memakai alat). */
  busy: boolean;
  copied: boolean;
  speaking: boolean;
  onCopy: (id: string, text: string) => void;
  onSpeak: (id: string, text: string) => void;
  onRegenerate: () => void;
  onPreviewImage: (image: PreviewImage) => void;
}

const timeFormat = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit' });

const actionBtn =
  'flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs text-neutral-400 transition-colors hover:bg-[#221f2d] hover:text-white';

/** Jawaban Luna: avatar gelombang, nama model, isi Markdown, kartu alat, dan tombol aksi. */
export const AssistantMessage = React.memo(function AssistantMessage({
  msg,
  userQuestion,
  isLast,
  busy,
  copied,
  speaking,
  onCopy,
  onSpeak,
  onRegenerate,
  onPreviewImage,
}: AssistantMessageProps) {
  const working = Boolean(msg.isStreaming || msg.isProcessingTool);
  const showActions = !working && !msg.isError && msg.content.trim().length > 0;

  let status: React.ReactNode;
  if (msg.isProcessingTool) {
    status = (
      <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-violet-400">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-violet-400" />
        sedang memproses…
      </span>
    );
  } else if (msg.isStreaming) {
    status = (
      <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-violet-400">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-violet-400" />
        {msg.content ? 'sedang menulis…' : 'sedang berpikir…'}
      </span>
    );
  } else {
    status = <span className="font-mono text-[11px] text-neutral-500">{timeFormat.format(new Date(msg.createdAt))}</span>;
  }

  let body: React.ReactNode;
  if (msg.isError) {
    body = <ErrorNotice message={msg.content} onRetry={isLast && !busy ? onRegenerate : undefined} />;
  } else if (msg.isProcessingTool) {
    body = <ToolProgress type={msg.processingToolType} />;
  } else if (msg.isStreaming && !msg.content) {
    body = <DexterLoader />;
  } else {
    body = (
      <div className="max-w-full text-neutral-200">
        <MarkdownRenderer content={msg.content} isStreaming={msg.isStreaming} userQuestion={userQuestion} />
        {msg.tiktokData && <TikTokCard data={msg.tiktokData} />}
        {msg.imageUrl && <ImageResultCard url={msg.imageUrl} name={msg.imageName} onPreview={onPreviewImage} />}
        {msg.fileAttachment && <FileCard file={msg.fileAttachment} variant="message" className="mt-3" />}
      </div>
    );
  }

  return (
    <div className="flex w-full max-w-full items-start gap-3 sm:gap-3.5">
      <div className="flex h-9 w-9 shrink-0 select-none items-center justify-center">
        <LunaOrb size={0.3} animated={working} />
      </div>

      <div className="min-w-0 max-w-full flex-1">
        <div className="mb-1.5 flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-neutral-200">{getModelLabel(msg.model)}</span>
          {status}
        </div>

        {body}

        {showActions && (
          <div className="fade-in -ml-2.5 mt-2.5 flex flex-wrap items-center gap-0.5">
            <button type="button" onClick={() => onCopy(msg.id, msg.content)} className={actionBtn} title="Salin jawaban">
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  <span className="text-emerald-400">Disalin</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Salin</span>
                </>
              )}
            </button>

            {speechSupported() && (
              <button
                type="button"
                onClick={() => onSpeak(msg.id, msg.content)}
                className={`${actionBtn} ${speaking ? 'bg-violet-950/40 !text-violet-300' : ''}`}
                title={speaking ? 'Hentikan suara' : 'Bacakan dengan suara'}
              >
                {speaking ? (
                  <>
                    <VolumeX className="h-3.5 w-3.5" />
                    <span>Hentikan</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="h-3.5 w-3.5" />
                    <span>Dengarkan</span>
                  </>
                )}
              </button>
            )}

            {isLast && (
              <button
                type="button"
                onClick={onRegenerate}
                disabled={busy}
                className={`${actionBtn} disabled:cursor-not-allowed disabled:opacity-40`}
                title="Buat ulang jawaban ini"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Buat ulang</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
});
