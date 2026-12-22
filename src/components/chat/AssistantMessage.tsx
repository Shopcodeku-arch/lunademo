import React from 'react';
import { ArrowLeftRight, Check, Copy, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import type { ChatMessage, ModelVariant } from '../../types';
import { getModelDef, LUMI_MODEL_VERSION } from '../../models';
import { getModelLabel } from '../../utils/modelLabel';
import { MarkdownRenderer } from '../MarkdownRenderer';
import { speechSupported } from '../../utils/speech';
import { LunaOrb } from '../LunaOrb';
import { ModelIcon } from '../icons/LumiIcons';
import { DexterLoader } from '../DexterLoader';
import { FileCard } from '../FileCard';
import { ErrorNotice, ImageResultCard, TikTokCard, ToolProgress } from './ToolCards';
import { ProcessPanel } from './ProcessPanel';
import type { PreviewImage } from './ImageLightbox';

interface AssistantMessageProps {
  msg: ChatMessage;
  /** Pertanyaan pengguna sebelum jawaban ini (untuk menyorot kata kunci). */
  userQuestion?: string;
  /** Jawaban terakhir di obrolan: hanya ini yang boleh "Buat ulang". */
  isLast: boolean;
  /** Lumi sedang bekerja (menjawab atau memakai alat). */
  busy: boolean;
  copied: boolean;
  speaking: boolean;
  onCopy: (id: string, text: string) => void;
  onSpeak: (id: string, text: string) => void;
  onRegenerate: () => void;
  onPreviewImage: (image: PreviewImage) => void;
  /** Pindah ke model yang disarankan Lumi lalu jawab ulang pertanyaan tadi. */
  onSwitchModel?: (model: ModelVariant) => void;
}

const timeFormat = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit' });

const actionBtn =
  'flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[11.5px] font-medium text-[#8d909d] transition-all duration-150 hover:bg-white/[0.08] hover:text-white active:scale-95';

/** Jawaban Lumi: avatar gelombang, nama model, isi Markdown, kartu alat, dan tombol aksi. */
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
  onSwitchModel,
}: AssistantMessageProps) {
  const working = Boolean(msg.isStreaming || msg.isProcessingTool);
  const showActions = !working && !msg.isError && msg.content.trim().length > 0;
  const hasProcess = !msg.isError && !msg.isProcessingTool && Boolean(msg.steps?.length || msg.thinking?.trim());
  const suggested = msg.suggestModel && getModelDef(msg.model).id !== msg.suggestModel ? getModelDef(msg.suggestModel) : null;
  const showSuggest = Boolean(suggested && isLast && !working && !msg.isError && onSwitchModel);

  let status: React.ReactNode;
  if (msg.isProcessingTool) {
    status = (
      <span className="luna-shimmer-text text-[11px] font-medium">
        memproses alat…
      </span>
    );
  } else if (msg.isStreaming) {
    status = (
      <span className="luna-shimmer-text text-[11px] font-medium">
        {msg.content ? 'menulis…' : 'berpikir…'}
      </span>
    );
  } else {
    status = <span className="text-[11px] tabular-nums text-[#7f8392]">{timeFormat.format(new Date(msg.createdAt))}</span>;
  }

  let body: React.ReactNode;
  if (msg.isError) {
    body = <ErrorNotice message={msg.content} onRetry={isLast && !busy ? onRegenerate : undefined} />;
  } else if (msg.isProcessingTool) {
    body = <ToolProgress type={msg.processingToolType} />;
  } else if (msg.isStreaming && !msg.content) {
    body = hasProcess ? null : <DexterLoader />;
  } else {
    body = (
      <div className="max-w-full text-[15px] leading-[1.7] text-[#e7e9f0]">
        <MarkdownRenderer content={msg.content} isStreaming={msg.isStreaming} userQuestion={userQuestion} />
        {msg.tiktokData && <TikTokCard data={msg.tiktokData} />}
        {msg.imageUrl && <ImageResultCard url={msg.imageUrl} name={msg.imageName} onPreview={onPreviewImage} />}
        {msg.fileAttachment && <FileCard file={msg.fileAttachment} variant="message" className="mt-3" />}
      </div>
    );
  }

  return (
    <div className="group/msg flex w-full max-w-full items-start gap-3 sm:gap-3.5">
      <div className="mt-0.5 flex h-8 w-8 shrink-0 select-none items-center justify-center">
        <LunaOrb size={0.28} animated={working} />
      </div>

      <div className="min-w-0 max-w-full flex-1">
        <div className="mb-1.5 flex flex-wrap items-center gap-2">
          <span className="text-[13px] font-semibold tracking-[-0.01em] text-white">{getModelLabel(msg.model)}</span>
          <span className="rounded-full border border-white/[0.08] bg-white/[0.04] px-1.5 py-0 font-mono text-[9.5px] text-neutral-400">
            {LUMI_MODEL_VERSION}
          </span>
          <span className="text-white/25" aria-hidden="true">·</span>
          {status}
        </div>

        {hasProcess && (
          <ProcessPanel
            steps={msg.steps}
            thinking={msg.thinking}
            thinkingMs={msg.thinkingMs}
            live={Boolean(msg.isStreaming)}
            answering={msg.content.trim().length > 0}
          />
        )}

        {body}

        {showSuggest && suggested && (
          <div className="fade-in mt-3.5 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-white/[0.14] bg-white/[0.04] px-3.5 py-2.5">
            <ModelIcon model={suggested.id} className="h-4 w-4 shrink-0 text-neutral-200" />
            <p className="min-w-0 flex-1 basis-48 text-xs leading-snug text-neutral-200">
              Pertanyaan ini lebih cocok untuk <span className="font-semibold text-white">{suggested.name}</span> · {suggested.domain}
            </p>
            <button
              type="button"
              onClick={() => onSwitchModel?.(suggested.id)}
              className="shrink-0 rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-neutral-950 transition-all hover:bg-neutral-200 active:scale-95"
            >
              Pindah ke {suggested.name}
            </button>
          </div>
        )}

        {showActions && (
          <div className="fade-in -ml-2 mt-2.5 flex flex-wrap items-center gap-0.5 opacity-85 transition-opacity duration-200 sm:opacity-65 sm:group-hover/msg:opacity-100">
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
                className={`${actionBtn} ${speaking ? 'bg-white/[0.12] !text-white' : ''}`}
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
