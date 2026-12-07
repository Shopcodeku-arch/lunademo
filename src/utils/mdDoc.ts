/**
 * Markdown -> model dokumen sederhana (blok + potongan teks bergaya) untuk pembuat Word dan PDF.
 * Memakai pelexer `marked` yang sudah ada di aplikasi; tanpa DOM sehingga bisa diuji di Node.
 */
import { Lexer } from 'marked';
import type { Token, Tokens } from 'marked';

export interface Run {
  text: string;
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  code?: boolean;
  /** Tujuan tautan (hanya http/https/mailto). */
  href?: string;
  /** Pemutus baris paksa. */
  br?: boolean;
}

export type Block =
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; runs: Run[] }
  | { type: 'paragraph'; runs: Run[] }
  | { type: 'list'; ordered: boolean; start: number; items: ListItem[] }
  | { type: 'code'; lang: string; text: string }
  | { type: 'quote'; blocks: Block[] }
  | { type: 'table'; header: Run[][]; rows: Run[][][]; align: Array<'left' | 'center' | 'right' | null> }
  | { type: 'hr' };

export interface ListItem {
  /** Kotak centang daftar tugas: undefined bila bukan butir tugas. */
  checked?: boolean;
  blocks: Block[];
}

const SAFE_HREF = /^(https?:\/\/|mailto:)/i;

function stripTags(html: string): string {
  return html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/?[a-z][^>]*>/gi, '');
}

type Style = Pick<Run, 'bold' | 'italic' | 'strike' | 'code' | 'href'>;

export function inlineRuns(tokens: Token[] | undefined, base: Style = {}): Run[] {
  const out: Run[] = [];
  for (const t of tokens || []) {
    switch (t.type) {
      case 'text':
      case 'escape': {
        const tt = t as Tokens.Text;
        if (tt.tokens && tt.tokens.length) out.push(...inlineRuns(tt.tokens, base));
        else if (tt.text) out.push({ ...base, text: tt.text });
        break;
      }
      case 'strong':
        out.push(...inlineRuns((t as Tokens.Strong).tokens, { ...base, bold: true }));
        break;
      case 'em':
        out.push(...inlineRuns((t as Tokens.Em).tokens, { ...base, italic: true }));
        break;
      case 'del':
        out.push(...inlineRuns((t as Tokens.Del).tokens, { ...base, strike: true }));
        break;
      case 'codespan':
        out.push({ ...base, text: (t as Tokens.Codespan).text, code: true });
        break;
      case 'br':
        out.push({ text: '\n', br: true });
        break;
      case 'link': {
        const l = t as Tokens.Link;
        const href = SAFE_HREF.test((l.href || '').trim()) ? l.href.trim() : undefined;
        out.push(...inlineRuns(l.tokens, href ? { ...base, href } : base));
        break;
      }
      case 'image': {
        const im = t as Tokens.Image;
        out.push({ ...base, text: `[gambar: ${im.text || 'tanpa teks'}]`, italic: true });
        break;
      }
      case 'html': {
        const txt = stripTags((t as Tokens.HTML).text);
        if (txt) out.push({ ...base, text: txt });
        break;
      }
      default: {
        const raw = (t as { text?: string; raw?: string }).text ?? (t as { raw?: string }).raw ?? '';
        if (raw) out.push({ ...base, text: raw });
      }
    }
  }
  return mergeRuns(out);
}

/** Gabungkan potongan bersebelahan yang bergaya sama (hasil lebih ringkas di Word/PDF). */
function mergeRuns(runs: Run[]): Run[] {
  const out: Run[] = [];
  for (const r of runs) {
    const prev = out[out.length - 1];
    if (
      prev &&
      !prev.br &&
      !r.br &&
      !!prev.bold === !!r.bold &&
      !!prev.italic === !!r.italic &&
      !!prev.strike === !!r.strike &&
      !!prev.code === !!r.code &&
      prev.href === r.href
    ) {
      prev.text += r.text;
    } else {
      out.push({ ...r });
    }
  }
  return out;
}

function blocksFromTokens(tokens: Token[]): Block[] {
  const out: Block[] = [];
  for (const t of tokens) {
    switch (t.type) {
      case 'heading': {
        const h = t as Tokens.Heading;
        out.push({ type: 'heading', level: Math.min(6, Math.max(1, h.depth)) as 1 | 2 | 3 | 4 | 5 | 6, runs: inlineRuns(h.tokens) });
        break;
      }
      case 'paragraph':
        out.push({ type: 'paragraph', runs: inlineRuns((t as Tokens.Paragraph).tokens) });
        break;
      case 'text': {
        // teks tingkat blok (di dalam butir daftar rapat)
        const tt = t as Tokens.Text;
        const runs = tt.tokens ? inlineRuns(tt.tokens) : [{ text: tt.text }];
        if (runs.length) out.push({ type: 'paragraph', runs });
        break;
      }
      case 'code': {
        const c = t as Tokens.Code;
        out.push({ type: 'code', lang: (c.lang || '').split(/\s+/)[0] || '', text: c.text.replace(/\n+$/, '') });
        break;
      }
      case 'blockquote':
        out.push({ type: 'quote', blocks: blocksFromTokens((t as Tokens.Blockquote).tokens) });
        break;
      case 'list': {
        const l = t as Tokens.List;
        out.push({
          type: 'list',
          ordered: !!l.ordered,
          start: typeof l.start === 'number' ? l.start : 1,
          items: l.items.map((it) => ({
            checked: it.task ? !!it.checked : undefined,
            blocks: blocksFromTokens(it.tokens),
          })),
        });
        break;
      }
      case 'table': {
        const tb = t as Tokens.Table;
        out.push({
          type: 'table',
          header: tb.header.map((c) => inlineRuns(c.tokens)),
          rows: tb.rows.map((r) => r.map((c) => inlineRuns(c.tokens))),
          align: tb.align as Array<'left' | 'center' | 'right' | null>,
        });
        break;
      }
      case 'hr':
        out.push({ type: 'hr' });
        break;
      case 'html': {
        const txt = stripTags((t as Tokens.HTML).text).trim();
        if (txt) out.push({ type: 'paragraph', runs: [{ text: txt }] });
        break;
      }
      default:
        break; // space, def, dll.
    }
  }
  return out;
}

export function parseMarkdown(md: string): Block[] {
  const src = (md || '').replace(/\r\n?/g, '\n');
  return blocksFromTokens(Lexer.lex(src, { gfm: true, breaks: false }));
}

/** Teks polos sebuah deret potongan (untuk lebar kolom, judul, dll.). */
export function plainText(runs: Run[]): string {
  return runs.map((r) => r.text).join('');
}

/** Judul dokumen: heading level 1 pertama, kalau tidak ada nama berkas tanpa ekstensi. */
export function documentTitle(blocks: Block[], fallback: string): string {
  const h = blocks.find((b): b is Extract<Block, { type: 'heading' }> => b.type === 'heading');
  const t = h ? plainText(h.runs).trim() : '';
  return t || fallback;
}
