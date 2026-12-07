/**
 * Markdown -> berkas PDF (A4) tanpa pustaka tambahan, memakai font standar PDF (Helvetica & Courier, sandi WinAnsi).
 *
 * Mendukung judul, paragraf (tebal/miring/coret/kode/tautan yang bisa diklik), daftar bertingkat, daftar tugas,
 * kutipan, blok kode (berbingkai, dipecah antar halaman), tabel (judul diulang di halaman berikutnya), garis pemisah,
 * dan nomor halaman. Batasan jujur: font standar hanya memuat huruf Latin; huruf aksara lain (Arab, Mandarin, Kiril, …)
 * diganti "?" dan emoji dibuang. Simbol umum (→, ≥, ✓, …) dipetakan ke padanan ASCII.
 */
import { HELVETICA_BOLD_WIDTHS, HELVETICA_WIDTHS } from './pdfMetrics';
import { documentTitle, parseMarkdown } from './mdDoc';
import type { Block, ListItem, Run } from './mdDoc';

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN_X = 56.7;
const MARGIN_TOP = 62;
const MARGIN_BOTTOM = 66;
const CONTENT_W = PAGE_W - MARGIN_X * 2;

const BODY = 11;
const TEXT_COLOR = '1F1D2B';
const MUTED = '55536A';
const LINK_COLOR = '4F46C8';
const RULE = 'C8C8D2';

/* ------------------------------------------------------------------ penyandian WinAnsi */

const CP1252: Record<number, number> = {
  0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88,
  0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93,
  0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b,
  0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f,
};

const TRANSLIT: Record<string, string> = {
  '→': '->', '←': '<-', '↔': '<->', '⇒': '=>', '⇐': '<=', '↑': '^', '↓': 'v', '≥': '>=', '≤': '<=', '≠': '!=', '≈': '~',
  '≡': '=', '∞': 'tak hingga', '√': 'akar', '✓': 'v', '✔': 'v', '☑': '[x]', '☐': '[ ]', '✗': 'x', '✘': 'x', '✕': 'x',
  '★': '*', '☆': '*', '−': '-', '‐': '-', '‑': '-', '‒': '-', '―': '-', '′': "'", '″': '"', '‹': '<', '›': '>',
  '▪': '-', '◦': 'o', '►': '>', '▶': '>', '●': '*', '○': 'o', '■': '#', '□': '[ ]', '·': '·', ' ': ' ',
  ' ': ' ', ' ': ' ', ' ': ' ', ' ': ' ', '\t': '    ',
};

/** Ubah teks Unicode menjadi "string byte WinAnsi": tiap karakter hasil punya kode 32–255. */
export function toWinAnsi(input: string): string {
  const text = input.normalize('NFC');
  let out = '';
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if ((cp >= 32 && cp <= 126) || (cp >= 160 && cp <= 255)) {
      out += TRANSLIT[ch] ?? ch;
    } else if (CP1252[cp] !== undefined) {
      out += String.fromCharCode(CP1252[cp]);
    } else if (TRANSLIT[ch] !== undefined) {
      out += TRANSLIT[ch];
    } else if (cp === 10 || cp === 13) {
      out += '\n';
    } else if (/\p{M}|​|‌|‍|️|﻿/u.test(ch)) {
      // tanda gabung, pengait tanpa lebar, pemilih variasi: dibuang
    } else if (/\p{L}|\p{N}/u.test(ch)) {
      out += '?';
    }
    // simbol/emoji lainnya dibuang
  }
  return out;
}

/* ------------------------------------------------------------------ ukuran teks */

type FontId = 'F1' | 'F2' | 'F3' | 'F4' | 'F5';
const FONT_NAMES: Record<FontId, string> = {
  F1: 'Helvetica',
  F2: 'Helvetica-Bold',
  F3: 'Helvetica-Oblique',
  F4: 'Helvetica-BoldOblique',
  F5: 'Courier',
};

function charWidth(code: number, font: FontId): number {
  if (font === 'F5') return 600;
  const table = font === 'F2' || font === 'F4' ? HELVETICA_BOLD_WIDTHS : HELVETICA_WIDTHS;
  return table[code - 32] ?? 556;
}

export function textWidth(text: string, font: FontId, size: number): number {
  let w = 0;
  for (let i = 0; i < text.length; i++) w += charWidth(text.charCodeAt(i), font);
  return (w * size) / 1000;
}

/* ------------------------------------------------------------------ tata letak teks */

interface Style {
  font: FontId;
  size: number;
  color: string;
  underline?: boolean;
  strike?: boolean;
  bg?: string;
  href?: string;
}
interface Piece {
  kind: 'word';
  text: string;
  width: number;
  style: Style;
}
interface Space {
  kind: 'space';
  width: number;
  style: Style;
}
type Item = Piece | Space | { kind: 'br' };
interface Line {
  items: Array<Piece | Space>;
  width: number;
  height: number;
  size: number;
}

interface BaseText {
  size: number;
  color: string;
  bold?: boolean;
  italic?: boolean;
}

function fontFor(bold: boolean, italic: boolean): FontId {
  return bold ? (italic ? 'F4' : 'F2') : italic ? 'F3' : 'F1';
}

function runsToItems(runs: Run[], base: BaseText): Item[] {
  const items: Item[] = [];
  for (const r of runs) {
    if (r.br) {
      items.push({ kind: 'br' });
      continue;
    }
    const style: Style = {
      font: r.code ? 'F5' : fontFor(!!(r.bold || base.bold), !!(r.italic || base.italic)),
      size: r.code ? base.size * 0.9 : base.size,
      color: r.href ? LINK_COLOR : r.code ? '3B3A52' : base.color,
      underline: !!r.href,
      strike: r.strike,
      bg: r.code ? 'EEEEF4' : undefined,
      href: r.href,
    };
    for (const tok of toWinAnsi(r.text).split(/( +|\n)/)) {
      if (!tok) continue;
      if (tok === '\n' || /^ +$/.test(tok)) items.push({ kind: 'space', width: textWidth(' ', style.font, style.size), style });
      else items.push({ kind: 'word', text: tok, width: textWidth(tok, style.font, style.size), style });
    }
  }
  return items;
}

/** Bungkus butir teks menjadi baris selebar `maxW` (pemisah hanya di spasi; kata super panjang dipecah per huruf). */
function layoutItems(items: Item[], maxW: number, lineFactor: number, minSize: number): Line[] {
  const lines: Line[] = [];
  let cur: Array<Piece | Space> = [];
  let curW = 0;

  const pushLine = () => {
    while (cur.length && cur[cur.length - 1].kind === 'space') curW -= cur.pop()!.width;
    const size = Math.max(minSize, ...cur.map((i) => i.style.size));
    lines.push({ items: cur, width: curW, height: size * lineFactor, size });
    cur = [];
    curW = 0;
  };

  let i = 0;
  while (i < items.length) {
    const it = items[i];
    if (it.kind === 'br') {
      pushLine();
      i++;
      continue;
    }
    if (it.kind === 'space') {
      if (cur.length) {
        cur.push(it);
        curW += it.width;
      }
      i++;
      continue;
    }
    const cluster: Piece[] = [];
    while (i < items.length && items[i].kind === 'word') cluster.push(items[i++] as Piece);
    const cw = cluster.reduce((a, p) => a + p.width, 0);
    if (curW + cw <= maxW + 0.01) {
      cur.push(...cluster);
      curW += cw;
      continue;
    }
    if (cur.length) pushLine();
    if (cw <= maxW) {
      cur.push(...cluster);
      curW += cw;
      continue;
    }
    for (const p of cluster) {
      let rest = p.text;
      while (rest) {
        let n = 0;
        let w = 0;
        while (n < rest.length) {
          const c1 = textWidth(rest[n], p.style.font, p.style.size);
          if (curW + w + c1 > maxW && (n > 0 || cur.length)) break;
          w += c1;
          n++;
        }
        if (n === 0) {
          pushLine();
          continue;
        }
        cur.push({ kind: 'word', text: rest.slice(0, n), width: w, style: p.style });
        curW += w;
        rest = rest.slice(n);
        if (rest) pushLine();
      }
    }
  }
  if (cur.length || !lines.length) pushLine();
  return lines;
}

/* ------------------------------------------------------------------ penulis halaman */

const hex2 = (n: number) => n.toFixed(3).replace(/\.?0+$/, '') || '0';
function rgb(hex: string): string {
  const n = parseInt(hex, 16);
  return `${hex2(((n >> 16) & 255) / 255)} ${hex2(((n >> 8) & 255) / 255)} ${hex2((n & 255) / 255)}`;
}
const f2 = (n: number) => n.toFixed(2);

function pdfString(bytes: string): string {
  let out = '(';
  for (let i = 0; i < bytes.length; i++) {
    const c = bytes.charCodeAt(i);
    if (c === 0x28 || c === 0x29 || c === 0x5c) out += '\\' + bytes[i];
    else if (c < 32 || c > 126) out += '\\' + c.toString(8).padStart(3, '0');
    else out += bytes[i];
  }
  return out + ')';
}

function uriString(href: string): string {
  const ascii = encodeURI(href).replace(/[^\x21-\x7e]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'));
  return pdfString(ascii);
}

interface Page {
  ops: string[];
  annots: string[];
}

interface BarState {
  x: number;
  color: string;
  segs: Map<Page, { top: number; bottom: number }>;
}

class Doc {
  pages: Page[] = [];
  page!: Page;
  y = MARGIN_TOP;
  bars: BarState[] = [];

  constructor() {
    this.newPage();
  }

  newPage() {
    this.page = { ops: [], annots: [] };
    this.pages.push(this.page);
    this.y = MARGIN_TOP;
  }

  get bottom() {
    return PAGE_H - MARGIN_BOTTOM;
  }

  /** Pastikan ada ruang setinggi h; bila tidak, halaman baru (kecuali sudah di puncak halaman). */
  ensure(h: number) {
    if (this.y + h > this.bottom && this.y > MARGIN_TOP + 1) this.newPage();
  }

  rect(x: number, top: number, w: number, h: number, fill?: string, stroke?: string, lineWidth = 0.6) {
    const ops = this.page.ops;
    const yb = PAGE_H - (top + h);
    if (fill) ops.push(`${rgb(fill)} rg ${f2(x)} ${f2(yb)} ${f2(w)} ${f2(h)} re f`);
    if (stroke) ops.push(`${rgb(stroke)} RG ${f2(lineWidth)} w ${f2(x)} ${f2(yb)} ${f2(w)} ${f2(h)} re S`);
  }

  hline(x1: number, x2: number, top: number, color: string, width = 0.7) {
    this.page.ops.push(`${rgb(color)} RG ${f2(width)} w ${f2(x1)} ${f2(PAGE_H - top)} m ${f2(x2)} ${f2(PAGE_H - top)} l S`);
  }

  vline(x: number, top: number, bottom: number, color: string, width = 0.6) {
    this.page.ops.push(`${rgb(color)} RG ${f2(width)} w ${f2(x)} ${f2(PAGE_H - top)} m ${f2(x)} ${f2(PAGE_H - bottom)} l S`);
  }

  /** Gambar satu baris di posisi (x, atas baris = this.y); y tidak digeser. */
  drawLine(line: Line, x: number, boxW: number, align: 'left' | 'center' | 'right' = 'left') {
    const base = this.y + (line.height - line.size) / 2 + line.size * 0.8;
    let cx = x;
    if (align === 'center') cx = x + (boxW - line.width) / 2;
    else if (align === 'right') cx = x + boxW - line.width;

    // gabungkan butir bergaya sama yang bersebelahan
    type Seg = { text: string; style: Style; x: number; w: number };
    const segs: Seg[] = [];
    let px = cx;
    for (const it of line.items) {
      const text = it.kind === 'space' ? ' ' : it.text;
      const last = segs[segs.length - 1];
      if (last && sameStyle(last.style, it.style)) {
        last.text += text;
        last.w += it.width;
      } else segs.push({ text, style: it.style, x: px, w: it.width });
      px += it.width;
    }

    const ops = this.page.ops;
    for (const s of segs) {
      if (s.style.bg) this.rect(s.x, base - s.style.size * 0.8, s.w, s.style.size * 1.1, s.style.bg);
    }
    for (const s of segs) {
      ops.push(`BT /${s.style.font} ${f2(s.style.size)} Tf ${rgb(s.style.color)} rg 1 0 0 1 ${f2(s.x)} ${f2(PAGE_H - base)} Tm ${pdfString(s.text)} Tj ET`);
      const trimmedW = s.w;
      if (s.style.underline) this.hline(s.x, s.x + trimmedW, base + s.style.size * 0.12, s.style.color, 0.5);
      if (s.style.strike) this.hline(s.x, s.x + trimmedW, base - s.style.size * 0.28, s.style.color, 0.6);
      if (s.style.href) {
        const y1 = PAGE_H - (base + s.style.size * 0.22);
        const y2 = PAGE_H - (base - s.style.size * 0.85);
        this.page.annots.push(
          `<< /Type /Annot /Subtype /Link /Rect [${f2(s.x)} ${f2(y1)} ${f2(s.x + s.w)} ${f2(y2)}] /Border [0 0 0] /A << /S /URI /URI ${uriString(s.style.href)} >> >>`
        );
      }
    }
    this.touchBars(line.height);
  }

  private touchBars(h: number) {
    for (const bar of this.bars) {
      const seg = bar.segs.get(this.page);
      if (!seg) bar.segs.set(this.page, { top: this.y, bottom: this.y + h });
      else {
        seg.top = Math.min(seg.top, this.y);
        seg.bottom = Math.max(seg.bottom, this.y + h);
      }
    }
  }

  /** Tulis baris-baris (dengan pemecahan halaman) mulai dari this.y. */
  paragraph(lines: Line[], x: number, w: number, align: 'left' | 'center' | 'right' = 'left') {
    for (const line of lines) {
      this.ensure(line.height);
      this.drawLine(line, x, w, align);
      this.y += line.height;
    }
  }

  beginBar(x: number, color: string): BarState {
    const bar: BarState = { x, color, segs: new Map() };
    this.bars.push(bar);
    return bar;
  }

  endBar(bar: BarState) {
    this.bars = this.bars.filter((b) => b !== bar);
    for (const [page, seg] of bar.segs) {
      const ops = page.ops;
      ops.push(`${rgb(bar.color)} rg ${f2(bar.x)} ${f2(PAGE_H - seg.bottom)} 2.2 ${f2(seg.bottom - seg.top)} re f`);
    }
  }
}

function sameStyle(a: Style, b: Style): boolean {
  return (
    a.font === b.font && a.size === b.size && a.color === b.color && a.underline === b.underline &&
    a.strike === b.strike && a.bg === b.bg && a.href === b.href
  );
}

/* ------------------------------------------------------------------ blok */

interface Ctx {
  color: string;
  italic?: boolean;
}

const HEADING_SIZE = [0, 22, 17, 14, 12.5, 11.5, 11];
const HEADING_BEFORE = [0, 16, 14, 12, 10, 9, 9];

function renderBlocks(doc: Doc, blocks: Block[], x: number, w: number, ctx: Ctx) {
  blocks.forEach((b, i) => renderBlock(doc, b, x, w, ctx, blocks[i + 1]));
}

/** Ruang minimum yang dibutuhkan blok sesudah judul agar judul tidak tertinggal sendirian di dasar halaman. */
function keepWithNext(next: Block | undefined): number {
  if (!next) return 44;
  if (next.type === 'table') return 100;
  if (next.type === 'code') return 72;
  return 44;
}

function renderBlock(doc: Doc, b: Block, x: number, w: number, ctx: Ctx, next?: Block) {
  switch (b.type) {
    case 'heading': {
      const size = HEADING_SIZE[b.level];
      const items = runsToItems(b.runs, { size, color: b.level === 6 ? MUTED : '1F1D2B', bold: true, italic: b.level === 6 });
      const lines = layoutItems(items, w, 1.25, size);
      const before = doc.y > MARGIN_TOP + 1 ? HEADING_BEFORE[b.level] : 0;
      doc.ensure(before + lines[0].height + keepWithNext(next));
      doc.y += doc.y > MARGIN_TOP + 1 ? before : 0;
      doc.paragraph(lines, x, w);
      doc.y += b.level <= 2 ? 6 : 4;
      if (b.level === 1) {
        doc.hline(x, x + w, doc.y - 2, RULE, 0.8);
        doc.y += 6;
      }
      return;
    }
    case 'paragraph': {
      const items = runsToItems(b.runs, { size: BODY, color: ctx.color, italic: ctx.italic });
      if (!items.length) return;
      doc.paragraph(layoutItems(items, w, 1.4, BODY), x, w);
      doc.y += 7;
      return;
    }
    case 'list':
      renderList(doc, b.items, b.ordered, b.start, x, w, ctx);
      doc.y += 3;
      return;
    case 'quote': {
      const bar = doc.beginBar(x, 'B9B6D6');
      renderBlocks(doc, b.blocks, x + 12, w - 12, { color: MUTED, italic: true });
      doc.endBar(bar);
      doc.y += 2;
      return;
    }
    case 'code':
      renderCode(doc, b.text, x, w);
      return;
    case 'table':
      renderTable(doc, b, x, w, ctx);
      return;
    case 'hr':
      doc.ensure(16);
      doc.y += 6;
      doc.hline(x, x + w, doc.y, RULE, 0.8);
      doc.y += 10;
      return;
  }
}

function renderList(doc: Doc, items: ListItem[], ordered: boolean, start: number, x: number, w: number, ctx: Ctx) {
  const indent = 20;
  items.forEach((item, idx) => {
    const marker =
      item.checked !== undefined ? (item.checked ? '[x]' : '[ ]') : ordered ? `${start + idx}.` : String.fromCharCode(0x95);
    let first = true;
    for (const blk of item.blocks) {
      if (blk.type === 'list') {
        renderList(doc, blk.items, blk.ordered, blk.start, x + indent, w - indent, ctx);
        continue;
      }
      if (first && (blk.type === 'paragraph' || blk.type === 'heading')) {
        const runs = blk.type === 'paragraph' ? blk.runs : blk.runs.map((r) => ({ ...r, bold: true }));
        const lines = layoutItems(runsToItems(runs, { size: BODY, color: ctx.color, italic: ctx.italic }), w - indent, 1.4, BODY);
        doc.ensure(lines[0].height);
        // penanda di baris pertama
        const mStyle: Style = { font: 'F1', size: BODY, color: ctx.color };
        const mLine: Line = {
          items: [{ kind: 'word', text: marker, width: textWidth(marker, 'F1', BODY), style: mStyle }],
          width: textWidth(marker, 'F1', BODY),
          height: lines[0].height,
          size: BODY,
        };
        doc.drawLine(mLine, x + 2, indent);
        doc.paragraph(lines, x + indent, w - indent);
        doc.y += 3;
        first = false;
        continue;
      }
      if (first) {
        doc.ensure(BODY * 1.4);
        const mStyle: Style = { font: 'F1', size: BODY, color: ctx.color };
        doc.drawLine(
          { items: [{ kind: 'word', text: marker, width: textWidth(marker, 'F1', BODY), style: mStyle }], width: 0, height: BODY * 1.4, size: BODY },
          x + 2,
          indent
        );
        doc.y += BODY * 1.4;
        first = false;
      }
      renderBlock(doc, blk, x + indent, w - indent, ctx);
    }
  });
}

const CODE_SIZE = 9;
const CODE_LINE = 12.2;
const CODE_PAD = 7;

function renderCode(doc: Doc, text: string, x: number, w: number) {
  const maxChars = Math.max(8, Math.floor((w - CODE_PAD * 2) / ((600 * CODE_SIZE) / 1000)));
  const lines: string[] = [];
  for (const raw of toWinAnsi(text).split('\n')) {
    let rest = raw;
    if (!rest.length) lines.push('');
    while (rest.length) {
      lines.push(rest.slice(0, maxChars));
      rest = rest.slice(maxChars);
    }
  }
  let i = 0;
  doc.y += 2;
  const style: Style = { font: 'F5', size: CODE_SIZE, color: '2A2840' };
  while (i < lines.length) {
    const avail = doc.bottom - doc.y - CODE_PAD * 2;
    let n = Math.floor(avail / CODE_LINE);
    if (n < 2 && lines.length - i > 1 && doc.y > MARGIN_TOP + 1) {
      doc.newPage();
      continue;
    }
    n = Math.max(1, Math.min(n, lines.length - i));
    const seg = lines.slice(i, i + n);
    const h = seg.length * CODE_LINE + CODE_PAD * 2;
    doc.rect(x, doc.y, w, h, 'F4F4F9', 'D9D8E6', 0.6);
    let top = doc.y + CODE_PAD;
    for (const ln of seg) {
      if (ln) {
        const piece: Piece = { kind: 'word', text: ln, width: textWidth(ln, 'F5', CODE_SIZE), style };
        const saveY = doc.y;
        doc.y = top;
        doc.drawLine({ items: [piece], width: piece.width, height: CODE_LINE, size: CODE_SIZE }, x + CODE_PAD, w - CODE_PAD * 2);
        doc.y = saveY;
      }
      top += CODE_LINE;
    }
    doc.y += h;
    i += n;
    if (i < lines.length) doc.newPage();
  }
  doc.y += 8;
}

const CELL_PAD_X = 5;
const CELL_PAD_Y = 4;

function renderTable(doc: Doc, b: Extract<Block, { type: 'table' }>, x: number, w: number, ctx: Ctx) {
  const cols = Math.max(1, b.header.length);
  const textOf = (runs: Run[]) => runs.map((r) => r.text).join('');
  const weights = Array.from({ length: cols }, (_, c) => {
    let longest = textOf(b.header[c] || []).length;
    for (const r of b.rows) longest = Math.max(longest, textOf(r[c] || []).length);
    return Math.min(40, Math.max(6, longest));
  });
  const sum = weights.reduce((a, v) => a + v, 0);
  const minW = Math.min(44, w / cols);
  let widths = weights.map((v) => Math.max(minW, (v / sum) * w));
  const scale = w / widths.reduce((a, v) => a + v, 0);
  widths = widths.map((v) => v * scale);

  const layoutRow = (cells: Run[][], header: boolean) =>
    Array.from({ length: cols }, (_, c) =>
      layoutItems(
        runsToItems(cells[c] || [], { size: 9.5, color: header ? '1F1D2B' : ctx.color, bold: header, italic: ctx.italic }),
        widths[c] - CELL_PAD_X * 2,
        1.35,
        9.5
      )
    );
  const rowHeight = (cells: Line[][]) => Math.max(...cells.map((ls) => ls.reduce((a, l) => a + l.height, 0))) + CELL_PAD_Y * 2;

  const drawRow = (cells: Line[][], header: boolean) => {
    const h = rowHeight(cells);
    let cx = x;
    for (let c = 0; c < cols; c++) {
      doc.rect(cx, doc.y, widths[c], h, header ? 'E9E8F2' : undefined, 'BDBBCF', 0.5);
      const saveY = doc.y;
      doc.y += CELL_PAD_Y;
      const align = b.align[c] || 'left';
      for (const line of cells[c]) {
        doc.drawLine(line, cx + CELL_PAD_X, widths[c] - CELL_PAD_X * 2, align);
        doc.y += line.height;
      }
      doc.y = saveY;
      cx += widths[c];
    }
    doc.y += h;
  };

  const headerCells = layoutRow(b.header, true);
  doc.y += 2;
  doc.ensure(rowHeight(headerCells) + 30);
  drawRow(headerCells, true);
  for (const r of b.rows) {
    const cells = layoutRow(r, false);
    const h = rowHeight(cells);
    if (doc.y + h > doc.bottom) {
      doc.newPage();
      drawRow(headerCells, true); // judul kolom diulang di halaman baru
    }
    drawRow(cells, false);
  }
  doc.y += 10;
}

/* ------------------------------------------------------------------ perakitan berkas */

const encoder = new TextEncoder();
const bin = (s: string) => encoder.encode(s);

async function deflate(data: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('deflate'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return null;
  }
}

function utf16Hex(s: string): string {
  let out = 'FEFF';
  for (let i = 0; i < s.length; i++) out += s.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0');
  return `<${out}>`;
}

export interface PdfOptions {
  title?: string;
  date?: Date;
}

export async function markdownToPdf(markdown: string, options: PdfOptions = {}): Promise<Blob> {
  const blocks = parseMarkdown(markdown);
  const doc = new Doc();
  renderBlocks(doc, blocks, MARGIN_X, CONTENT_W, { color: TEXT_COLOR });

  // nomor halaman
  const total = doc.pages.length;
  doc.pages.forEach((page, i) => {
    const label = toWinAnsi(`Halaman ${i + 1} dari ${total}`);
    const wLabel = textWidth(label, 'F1', 8.5);
    page.ops.push(`BT /F1 8.5 Tf ${rgb('8A8A99')} rg 1 0 0 1 ${f2((PAGE_W - wLabel) / 2)} ${f2(30)} Tm ${pdfString(label)} Tj ET`);
  });

  const title = (options.title || documentTitle(blocks, 'Dokumen Luna')).slice(0, 200);
  const created = options.date ?? new Date();
  const pdfDate = `D:${created.getUTCFullYear()}${String(created.getUTCMonth() + 1).padStart(2, '0')}${String(created.getUTCDate()).padStart(2, '0')}${String(created.getUTCHours()).padStart(2, '0')}${String(created.getUTCMinutes()).padStart(2, '0')}${String(created.getUTCSeconds()).padStart(2, '0')}Z`;

  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let pos = 0;
  const push = (data: Uint8Array | string) => {
    const b = typeof data === 'string' ? bin(data) : data;
    chunks.push(b);
    pos += b.length;
  };
  const object = (num: number, body: Array<Uint8Array | string>) => {
    offsets[num] = pos;
    push(`${num} 0 obj\n`);
    for (const part of body) push(part);
    push('\nendobj\n');
  };

  push('%PDF-1.4\n');
  push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  // nomor objek
  const fontIds: Record<FontId, number> = { F1: 3, F2: 4, F3: 5, F4: 6, F5: 7 };
  const infoId = 8;
  let next = 9;
  const pageIds = doc.pages.map((p) => {
    const pageId = next++;
    const contentId = next++;
    const annotIds = p.annots.map(() => next++);
    return { pageId, contentId, annotIds };
  });
  const objectCount = next;

  object(1, ['<< /Type /Catalog /Pages 2 0 R >>']);
  object(2, [`<< /Type /Pages /Kids [${pageIds.map((p) => `${p.pageId} 0 R`).join(' ')}] /Count ${doc.pages.length} >>`]);
  (Object.keys(fontIds) as FontId[]).forEach((id) =>
    object(fontIds[id], [`<< /Type /Font /Subtype /Type1 /BaseFont /${FONT_NAMES[id]} /Encoding /WinAnsiEncoding >>`])
  );
  object(infoId, [`<< /Title ${utf16Hex(title)} /Author (Luna - Gimoy Studio) /Producer (Luna - Gimoy Studio) /CreationDate (${pdfDate}) >>`]);

  const fontRes = (Object.keys(fontIds) as FontId[]).map((id) => `/${id} ${fontIds[id]} 0 R`).join(' ');
  for (let i = 0; i < doc.pages.length; i++) {
    const page = doc.pages[i];
    const ids = pageIds[i];
    object(ids.pageId, [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f2(PAGE_W)} ${f2(PAGE_H)}] /Resources << /Font << ${fontRes} >> >> /Contents ${ids.contentId} 0 R` +
        (ids.annotIds.length ? ` /Annots [${ids.annotIds.map((a) => `${a} 0 R`).join(' ')}]` : '') +
        ' >>',
    ]);
    const raw = bin(page.ops.join('\n'));
    const packed = await deflate(raw);
    if (packed && packed.length < raw.length) {
      object(ids.contentId, [`<< /Length ${packed.length} /Filter /FlateDecode >>\nstream\n`, packed, '\nendstream']);
    } else {
      object(ids.contentId, [`<< /Length ${raw.length} >>\nstream\n`, raw, '\nendstream']);
    }
    page.annots.forEach((a, k) => object(ids.annotIds[k], [a]));
  }

  const xrefPos = pos;
  let xref = `xref\n0 ${objectCount}\n0000000000 65535 f \n`;
  for (let n = 1; n < objectCount; n++) xref += `${String(offsets[n]).padStart(10, '0')} 00000 n \n`;
  push(xref);
  push(`trailer\n<< /Size ${objectCount} /Root 1 0 R /Info ${infoId} 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`);

  return new Blob(chunks as BlobPart[], { type: 'application/pdf' });
}
