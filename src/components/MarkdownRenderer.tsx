import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Marked } from 'marked';
import { Check, Copy, Download, Terminal } from 'lucide-react';
import { copyText } from '../utils/clipboard';
import { downloadFromUrl } from '../utils/download';
import { extractQuestionKeywords, prepareTextPart, splitMarkdownParts } from '../utils/markdownParts';
import { filesFromParts, projectInfo } from '../utils/lunaFiles';
import { CodeBody } from './chat/CodeBody';
import { FileBubble, ProjectBar } from './chat/FileCards';

const escapeHtml = (v: string) =>
  v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const SAFE_URL = /^(https?:|mailto:|tel:|#|\/)/i;

/**
 * Instance marked khusus dengan sanitasi:
 * - HTML mentah dari AI/pengguna di-escape (mencegah XSS lewat dangerouslySetInnerHTML)
 * - Link hanya http(s)/mailto/tel dan selalu dibuka di tab baru
 * - Gambar ditampilkan sebagai tautan (tidak memuat resource eksternal otomatis)
 */
const safeMarked = new Marked({ breaks: true, gfm: true });
safeMarked.use({
  renderer: {
    html({ text }: { text: string }) {
      return escapeHtml(text);
    },
    link({ href, title, tokens }: any) {
      const inner = (this as any).parser.parseInline(tokens);
      if (!href || !SAFE_URL.test(href.trim())) return inner;
      const t = title ? ` title="${escapeHtml(title)}"` : '';
      return `<a href="${escapeHtml(href)}"${t} target="_blank" rel="noopener noreferrer nofollow">${inner}</a>`;
    },
    image({ href, text }: any) {
      const label = escapeHtml(text || 'gambar');
      if (!href || !SAFE_URL.test(href.trim())) return label;
      return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer nofollow">${label}</a>`;
    },
  },
});

export function renderSafeMarkdown(md: string): string {
  const html = safeMarked.parse(md) as string;
  // Bungkus tabel agar bisa digeser horizontal di layar kecil
  return html.replace(/<table>/g, '<div class="md-table-wrap"><table>').replace(/<\/table>/g, '</table></div>');
}

const CURSOR_HTML = '<span class="typing-cursor" aria-hidden="true"></span>';

/**
 * Menaruh kursor mengetik di ujung baris terakhir (di dalam paragraf / butir daftar terakhir),
 * bukan di baris baru di bawah teks. Mengembalikan null bila blok terakhir bukan teks biasa (tabel, dsb.).
 */
function injectCursor(html: string): string | null {
  const m = /<\/(?:p|li|h[1-6])>(?=(?:\s*<\/(?:ul|ol|blockquote|li)>)*\s*$)/.exec(html);
  if (!m) return null;
  return html.slice(0, m.index) + CURSOR_HTML + html.slice(m.index);
}

/**
 * Satu potongan teks biasa. Di-memo: selama streaming hanya potongan TERAKHIR yang berubah,
 * potongan sebelumnya tidak diurai ulang.
 */
const TextPart = React.memo(function TextPart({
  text,
  streaming,
  keywords,
}: {
  text: string;
  streaming: boolean;
  keywords: readonly string[];
}) {
  const { html, inlineCursor } = useMemo(() => {
    let out = renderSafeMarkdown(prepareTextPart(text, streaming, keywords));
    let inline = false;
    if (streaming) {
      const withCursor = injectCursor(out);
      if (withCursor) {
        out = withCursor;
        inline = true;
      }
    }
    return { html: out, inlineCursor: inline };
  }, [text, streaming, keywords]);

  return (
    <div className="relative max-w-full">
      <div className="md-html max-w-full break-words [overflow-wrap:anywhere]" dangerouslySetInnerHTML={{ __html: html }} />
      {streaming && !inlineCursor && <span className="typing-cursor" aria-hidden="true" />}
    </div>
  );
});

const EXTENSIONS: Record<string, string> = {
  python: 'py', py: 'py', javascript: 'js', js: 'js', jsx: 'jsx', typescript: 'ts', ts: 'ts', tsx: 'tsx',
  html: 'html', css: 'css', scss: 'scss', json: 'json', yaml: 'yml', yml: 'yml', toml: 'toml', xml: 'xml',
  bash: 'sh', sh: 'sh', shell: 'sh', zsh: 'sh', powershell: 'ps1', ps1: 'ps1', bat: 'bat', batch: 'bat',
  markdown: 'md', md: 'md', sql: 'sql', java: 'java', kotlin: 'kt', kt: 'kt', swift: 'swift', dart: 'dart',
  c: 'c', cpp: 'cpp', 'c++': 'cpp', 'c#': 'cs', csharp: 'cs', cs: 'cs', go: 'go', golang: 'go',
  rust: 'rs', rs: 'rs', php: 'php', ruby: 'rb', rb: 'rb', lua: 'lua', r: 'r', vue: 'vue', svelte: 'svelte',
  csv: 'csv', ini: 'ini', diff: 'diff',
};

export function extensionForLanguage(language: string): string {
  const lang = (language || '').toLowerCase().trim();
  if (EXTENSIONS[lang]) return EXTENSIONS[lang];
  return /^[a-z0-9]{1,5}$/.test(lang) && lang !== 'code' && lang !== 'text' ? lang : 'txt';
}

/** Gelembung kode: header bahasa, tombol unduh & salin, status "menulis kode" saat streaming. */
const CodeBubble = React.memo(function CodeBubble({
  language,
  code,
  streaming,
}: {
  language: string;
  code: string;
  streaming: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const cleanCode = code.trimEnd();
  const lineCount = cleanCode ? cleanCode.split('\n').length : 1;

  const handleCopy = async () => {
    if (await copyText(cleanCode)) {
      setCopied(true);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleDownload = () => {
    const blob = new Blob([cleanCode], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    void downloadFromUrl(url, `luna_file.${extensionForLanguage(language)}`);
    window.setTimeout(() => URL.revokeObjectURL(url), 15_000);
  };

  return (
    <div className="my-3 max-w-full overflow-hidden rounded-2xl border border-neutral-700/80 bg-[#0a090f] shadow-xl transition-colors hover:border-neutral-600">
      <div className="flex items-center justify-between gap-2 border-b border-neutral-800 bg-[#161b22] px-3 py-2 text-xs sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex min-w-0 items-center gap-1.5 rounded-md bg-neutral-800/90 px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wide text-indigo-300">
            <Terminal className="h-3 w-3 shrink-0 text-indigo-400" />
            <span className="truncate">{language || 'kode'}</span>
          </div>
          <span className="hidden font-mono text-[11px] text-neutral-400 sm:inline">· {lineCount} baris</span>
          {streaming && (
            <span className="inline-flex items-center gap-1 whitespace-nowrap font-mono text-[11px] text-violet-400">
              <span className="h-1.5 w-1.5 animate-ping rounded-full bg-violet-400" />
              menulis kode...
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={handleDownload}
            aria-label="Unduh sebagai berkas"
            title="Unduh sebagai berkas"
            className="flex items-center gap-1.5 rounded-lg border border-neutral-700/60 bg-neutral-800/80 px-2.5 py-1 text-[11px] font-medium text-neutral-300 transition-colors hover:bg-neutral-700 hover:text-white active:scale-95"
          >
            <Download className="h-3.5 w-3.5 text-cyan-400" />
            <span className="hidden min-[420px]:inline">Unduh</span>
          </button>

          <button
            type="button"
            onClick={handleCopy}
            aria-label="Salin kode"
            title="Salin kode"
            className="flex items-center gap-1.5 rounded-lg border border-neutral-700/60 bg-neutral-800/80 px-2.5 py-1 text-[11px] font-medium text-neutral-300 transition-colors hover:bg-neutral-700 hover:text-white active:scale-95"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-400" />
                <span className="font-semibold text-emerald-400">Tersalin!</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 text-neutral-400" />
                <span>Salin</span>
              </>
            )}
          </button>
        </div>
      </div>

      <CodeBody code={cleanCode} streaming={streaming} label={`Kode ${language || ''}`.trim()} />
    </div>
  );
});

function MarkdownParts({
  content,
  isStreaming,
  userQuestion,
}: {
  content: string;
  isStreaming: boolean;
  userQuestion?: string;
}) {
  const parts = useMemo(() => splitMarkdownParts(content), [content]);
  const keywords = useMemo(() => extractQuestionKeywords(userQuestion), [userQuestion]);

  // Berkas buatan Luna (blok kode berpenanda file="...") dalam pesan ini: dipakai untuk pratinjau dan ZIP proyek.
  // getFiles stabil (membaca ref), jadi kartu berkas yang sudah selesai tidak ikut dirender ulang saat streaming.
  const files = useMemo(() => filesFromParts(parts), [parts]);
  const filesRef = useRef(files);
  filesRef.current = files;
  const getFiles = useCallback(() => filesRef.current, []);
  const project = useMemo(() => projectInfo(files), [files]);
  const showProject = project.count >= 2 || (project.count >= 1 && /\bzip\b/i.test(userQuestion || ''));
  const firstFileIdx = showProject ? parts.findIndex((p) => p.type === 'code' && !!p.file) : -1;

  const lastIdx = parts.length - 1;
  const last = lastIdx >= 0 ? parts[lastIdx] : null;
  // Kursor berdiri sendiri hanya bila potongan terakhir bukan teks (mis. blok kode baru selesai) atau belum ada isi
  const standaloneCursor = isStreaming && (!last || (last.type === 'code' && !last.open));

  return (
    <div className="max-w-full space-y-3 overflow-hidden">
      {parts.map((part, idx) => {
        let node: React.ReactNode;
        if (part.type === 'text') {
          node = <TextPart text={part.text} streaming={isStreaming && idx === lastIdx} keywords={keywords} />;
        } else if (part.file) {
          node = (
            <FileBubble
              path={part.file}
              language={part.language}
              text={part.text}
              streaming={isStreaming && part.open}
              inProject={project.count >= 2}
              getFiles={getFiles}
            />
          );
        } else {
          node = <CodeBubble language={part.language} code={part.text} streaming={isStreaming && part.open} />;
        }
        return (
          <React.Fragment key={idx}>
            {idx === firstFileIdx && (
              <ProjectBar
                zipName={project.zipName}
                count={project.count}
                totalBytes={project.totalBytes}
                writing={isStreaming && project.writing}
                getFiles={getFiles}
              />
            )}
            {node}
          </React.Fragment>
        );
      })}
      {standaloneCursor && <span className="typing-cursor" aria-hidden="true" />}
    </div>
  );
}

interface MarkdownRendererProps {
  content: string;
  isStreaming?: boolean;
  userQuestion?: string;
}

const MarkdownRendererBase: React.FC<MarkdownRendererProps> = ({ content, isStreaming = false, userQuestion }) => {
  // Sorotan teks tebal hanya beranimasi ketika jawaban BARU selesai ditulis. Pesan yang dibuka dari riwayat
  // (tidak pernah streaming selama komponen ini hidup) langsung tampil tanpa animasi.
  const sawStreaming = useRef(false);
  if (isStreaming) sawStreaming.current = true;
  const mode = isStreaming ? 'streaming-mode' : sawStreaming.current ? 'finished-mode' : 'finished-mode finished-static';

  return (
    <div
      className={`relative markdown-body max-w-full text-[15px] leading-relaxed break-words [overflow-wrap:anywhere] ${mode}`}
    >
      <MarkdownParts content={content} isStreaming={isStreaming} userQuestion={userQuestion} />
    </div>
  );
};

export const MarkdownRenderer = React.memo(MarkdownRendererBase);
