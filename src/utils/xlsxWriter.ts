/**
 * CSV -> berkas Excel (.xlsx) tanpa pustaka tambahan.
 *
 * - CSV dibaca menurut RFC 4180 (tanda kutip, "" sebagai kutip, baris baru di dalam sel); pemisah koma / titik koma / tab /
 *   garis tegak dikenali otomatis dari baris pertama.
 * - Baris pertama = judul kolom (tebal, berlatar, dibekukan, dengan filter otomatis).
 * - Angka, persen, dan tanggal ISO (2026-12-31) disimpan sebagai angka sungguhan; "0812…" dan angka sangat panjang
 *   tetap teks agar tidak rusak. Isi sel yang berawalan "=" hanya menjadi rumus bila memakai fungsi yang aman
 *   (SUM, AVERAGE, IF, …); selain itu disimpan sebagai TEKS biasa sehingga tidak pernah dijalankan.
 */
import { createZip } from './zipWriter';

const MAIN_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

// eslint-disable-next-line no-control-regex
const INVALID_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g;
const esc = (s: string) => s.replace(INVALID_XML, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const MAX_ROWS = 1_048_576;
const MAX_COLS = 16_384;

/* ------------------------------------------------------------------ CSV */

function detectDelimiter(text: string): string {
  const counts: Record<string, number> = { ',': 0, ';': 0, '\t': 0, '|': 0 };
  let inQuotes = false;
  for (let i = 0; i < text.length && i < 20_000; i++) {
    const ch = text[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes) {
      if (ch === '\n') {
        if (Object.values(counts).some((n) => n > 0)) break;
      } else if (ch in counts) counts[ch]++;
    }
  }
  let best = ',';
  for (const d of [',', ';', '\t', '|']) if (counts[d] > counts[best]) best = d;
  return best;
}

export function parseCsv(input: string, delimiter?: string): string[][] {
  const text = (input || '').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const delim = delimiter || detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let wasQuoted = false;

  const endField = () => {
    row.push(field);
    field = '';
    wasQuoted = false;
  };
  const endRow = () => {
    endField();
    rows.push(row);
    row = [];
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += ch;
      continue;
    }
    if (ch === '"' && field === '' && !wasQuoted) {
      inQuotes = true;
      wasQuoted = true;
    } else if (ch === delim) endField();
    else if (ch === '\n') endRow();
    else field += ch;
  }
  if (field !== '' || row.length || wasQuoted) endRow();

  // buang baris kosong di ujung dan baris yang sepenuhnya kosong
  while (rows.length && rows[rows.length - 1].every((c) => c.trim() === '')) rows.pop();
  return rows.filter((r, i) => i === 0 || r.some((c) => c.trim() !== '')).slice(0, MAX_ROWS).map((r) => r.slice(0, MAX_COLS));
}

/* ------------------------------------------------------------------ jenis sel */

const SAFE_FUNCS = new Set([
  'SUM', 'AVERAGE', 'MIN', 'MAX', 'COUNT', 'COUNTA', 'COUNTBLANK', 'ROUND', 'ROUNDUP', 'ROUNDDOWN', 'ABS', 'IF', 'IFERROR',
  'AND', 'OR', 'NOT', 'SUMIF', 'COUNTIF', 'AVERAGEIF', 'SUMPRODUCT', 'PRODUCT', 'MEDIAN', 'POWER', 'SQRT', 'MOD', 'INT',
  'LEN', 'LEFT', 'RIGHT', 'MID', 'UPPER', 'LOWER', 'TRIM', 'CONCATENATE', 'CONCAT', 'TEXT', 'TODAY', 'NOW', 'DATE', 'YEAR',
  'MONTH', 'DAY', 'CEILING', 'FLOOR', 'LARGE', 'SMALL', 'RANK',
]);

/** Rumus aman tanpa tanda "=", atau null bila memakai fungsi/karakter yang tidak diizinkan. */
export function safeFormula(raw: string): string | null {
  if (!raw.startsWith('=')) return null;
  const f = raw.slice(1).trim();
  if (!f || f.length > 500) return null;
  const withoutLiterals = f.replace(/"(?:[^"]|"")*"/g, '""');
  if (!/^[A-Za-z0-9_.,:$+\-*/^&<>=()% "]+$/.test(withoutLiterals)) return null;
  const calls = withoutLiterals.match(/[A-Za-z][A-Za-z0-9.]*(?=\s*\()/g) || [];
  if (calls.some((c) => !SAFE_FUNCS.has(c.toUpperCase()))) return null;
  let depth = 0;
  for (const ch of withoutLiterals) {
    if (ch === '(') depth++;
    else if (ch === ')' && --depth < 0) return null;
  }
  return depth === 0 ? f : null;
}

const NUMBER = /^-?\d+(\.\d+)?$/;
const PERCENT = /^-?\d+(\.\d+)?%$/;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

type Cell =
  | { kind: 'string'; text: string }
  | { kind: 'number'; value: string; style?: number }
  | { kind: 'formula'; formula: string };

function excelSerial(y: number, m: number, d: number): number | null {
  const date = Date.UTC(y, m - 1, d);
  const check = new Date(date);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null;
  return Math.round((date - Date.UTC(1899, 11, 30)) / 86_400_000);
}

export function classifyCell(raw: string): Cell | null {
  const v = raw.trim();
  if (v === '') return null;
  if (v.startsWith('=')) {
    const f = safeFormula(v);
    return f ? { kind: 'formula', formula: f } : { kind: 'string', text: raw };
  }
  if (NUMBER.test(v)) {
    const digits = v.replace(/[^0-9]/g, '');
    const leadingZero = /^-?0\d/.test(v);
    if (!leadingZero && digits.length <= 15) return { kind: 'number', value: v };
    return { kind: 'string', text: raw };
  }
  if (PERCENT.test(v)) {
    const n = Number(v.slice(0, -1)) / 100;
    if (Number.isFinite(n)) return { kind: 'number', value: String(Number(n.toPrecision(12))), style: v.includes('.') ? 3 : 2 };
  }
  const m = ISO_DATE.exec(v);
  if (m) {
    const serial = excelSerial(Number(m[1]), Number(m[2]), Number(m[3]));
    if (serial !== null) return { kind: 'number', value: String(serial), style: 4 };
  }
  return { kind: 'string', text: raw };
}

/* ------------------------------------------------------------------ paket */

function colName(index: number): string {
  let n = index + 1;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function sheetNameFrom(raw?: string): string {
  const clean = (raw || '').replace(/[[\]:*?/\\]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^'+|'+$/g, '').slice(0, 31);
  return clean || 'Data';
}

const STYLES_XML =
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="${MAIN_NS}">` +
  '<numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/></numFmts>' +
  '<fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts>' +
  '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE9E8F2"/><bgColor indexed="64"/></patternFill></fill></fills>' +
  '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFBDBBCF"/></bottom><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="6">' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>' +
  '<xf numFmtId="9" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="10" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>' +
  '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

export interface XlsxOptions {
  sheetName?: string;
  title?: string;
  date?: Date;
}

export async function csvToXlsx(csv: string, options: XlsxOptions = {}): Promise<Blob> {
  let rows = parseCsv(csv);
  if (!rows.length) rows = [['']];
  const colCount = Math.max(1, ...rows.map((r) => r.length));
  const sheetName = sheetNameFrom(options.sheetName);

  const sst: string[] = [];
  const sstIndex = new Map<string, number>();
  let sstCount = 0;
  const shared = (s: string) => {
    sstCount++;
    let i = sstIndex.get(s);
    if (i === undefined) {
      i = sst.length;
      sst.push(s);
      sstIndex.set(s, i);
    }
    return i;
  };

  const widths = new Array<number>(colCount).fill(8);
  const rowXml: string[] = [];
  rows.forEach((r, ri) => {
    const cells: string[] = [];
    for (let ci = 0; ci < colCount; ci++) {
      const raw = r[ci] ?? '';
      const ref = `${colName(ci)}${ri + 1}`;
      const header = ri === 0 && rows.length > 1;
      const cell = header ? (raw.trim() === '' ? null : ({ kind: 'string', text: raw } as Cell)) : classifyCell(raw);
      if (!cell) {
        if (header) cells.push(`<c r="${ref}" s="1"/>`);
        continue;
      }
      if (cell.kind === 'string') {
        const longest = Math.max(...cell.text.split('\n').map((l) => l.length));
        widths[ci] = Math.max(widths[ci], Math.min(60, longest + 2));
        const wrap = header ? 1 : cell.text.length > 60 || cell.text.includes('\n') ? 5 : 0;
        cells.push(`<c r="${ref}"${wrap ? ` s="${wrap}"` : ''} t="s"><v>${shared(cell.text)}</v></c>`);
      } else if (cell.kind === 'number') {
        widths[ci] = Math.max(widths[ci], Math.min(60, cell.value.length + 3));
        cells.push(`<c r="${ref}"${cell.style ? ` s="${cell.style}"` : ''}><v>${cell.value}</v></c>`);
      } else {
        widths[ci] = Math.max(widths[ci], 12);
        cells.push(`<c r="${ref}"><f>${esc(cell.formula)}</f></c>`);
      }
    }
    rowXml.push(`<row r="${ri + 1}">${cells.join('')}</row>`);
  });

  const lastRef = `${colName(colCount - 1)}${rows.length}`;
  const hasHeader = rows.length > 1;
  const sheetXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="${MAIN_NS}" xmlns:r="${REL_NS}">` +
    `<dimension ref="A1:${lastRef}"/>` +
    '<sheetViews><sheetView tabSelected="1" workbookViewId="0">' +
    (hasHeader ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/>' : '') +
    '</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>' +
    `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` +
    `<sheetData>${rowXml.join('')}</sheetData>` +
    (hasHeader ? `<autoFilter ref="A1:${lastRef}"/>` : '') +
    '<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>';

  const sharedXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst xmlns="${MAIN_NS}" count="${sstCount}" uniqueCount="${sst.length}">` +
    sst.map((s) => `<si><t xml:space="preserve">${esc(s)}</t></si>`).join('') +
    '</sst>';

  const quotedName = `'${sheetName.replace(/'/g, "''")}'`;
  const workbookXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="${MAIN_NS}" xmlns:r="${REL_NS}"><bookViews><workbookView xWindow="0" yWindow="0" windowWidth="24000" windowHeight="12000"/></bookViews>` +
    `<sheets><sheet name="${esc(sheetName)}" sheetId="1" r:id="rId1"/></sheets>` +
    (hasHeader ? `<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">${esc(quotedName)}!$A$1:$${colName(colCount - 1)}$${rows.length}</definedName></definedNames>` : '') +
    '<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>';

  const date = (options.date ?? new Date()).toISOString().replace(/\.\d+Z$/, 'Z');
  const core =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
    'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
    `<dc:title>${esc(options.title || sheetName)}</dc:title><dc:creator>Luna (Gimoy Studio)</dc:creator>` +
    `<dcterms:created xsi:type="dcterms:W3CDTF">${date}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${date}</dcterms:modified></cp:coreProperties>`;
  const app =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Luna (Gimoy Studio)</Application></Properties>';

  const contentTypes =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>' +
    '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
    '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>';
  const rootRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
    '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>';
  const wbRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
    '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>';

  const zip = await createZip(
    [
      { path: '[Content_Types].xml', data: contentTypes },
      { path: '_rels/.rels', data: rootRels },
      { path: 'xl/workbook.xml', data: workbookXml },
      { path: 'xl/_rels/workbook.xml.rels', data: wbRels },
      { path: 'xl/worksheets/sheet1.xml', data: sheetXml },
      { path: 'xl/styles.xml', data: STYLES_XML },
      { path: 'xl/sharedStrings.xml', data: sharedXml },
      { path: 'docProps/core.xml', data: core },
      { path: 'docProps/app.xml', data: app },
    ],
    { compress: true }
  );
  return new Blob([zip], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
