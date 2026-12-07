/**
 * Markdown -> berkas Word (.docx) tanpa pustaka tambahan (paket OOXML dirangkai sendiri lalu di-ZIP).
 * Mendukung judul, paragraf, tebal/miring/coret/kode/tautan, daftar bertingkat (bullet & nomor), daftar tugas,
 * kutipan, blok kode, tabel (dengan perataan kolom), garis pemisah, dan nomor halaman di kaki halaman.
 */
import { createZip } from './zipWriter';
import { documentTitle, parseMarkdown, plainText } from './mdDoc';
import type { Block, ListItem, Run } from './mdDoc';

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

// eslint-disable-next-line no-control-regex
const INVALID_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g;
const esc = (s: string) =>
  s
    .replace(INVALID_XML, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/* Lebar teks halaman A4 dengan margin 2,54 cm: 11906 - 2 x 1440 twip */
const TEXT_WIDTH = 9026;
const CODE_FONT = 'Consolas';

interface Ctx {
  links: string[];
  /** Nomor daftar bernomor berikutnya (numId 1 dipakai bullet). */
  nums: Array<{ numId: number; level: number; start: number }>;
}

function linkId(ctx: Ctx, href: string): string {
  let i = ctx.links.indexOf(href);
  if (i < 0) {
    ctx.links.push(href);
    i = ctx.links.length - 1;
  }
  return `rIdLink${i + 1}`;
}

/** Satu potongan teks -> satu atau lebih <w:r>. Mendukung \n (pemutus baris) dan \t (tab). */
function runXml(r: Run, extra: { color?: string; size?: number; bold?: boolean; italic?: boolean } = {}): string {
  if (r.br) return '<w:r><w:br/></w:r>';
  const props: string[] = [];
  if (r.href) props.push('<w:rStyle w:val="Hyperlink"/>');
  if (r.code) props.push(`<w:rFonts w:ascii="${CODE_FONT}" w:hAnsi="${CODE_FONT}" w:cs="${CODE_FONT}"/>`);
  if (r.bold || extra.bold) props.push('<w:b/><w:bCs/>');
  if (r.italic || extra.italic) props.push('<w:i/><w:iCs/>');
  if (r.strike) props.push('<w:strike/>');
  if (extra.color) props.push(`<w:color w:val="${extra.color}"/>`);
  if (r.code) props.push(`<w:sz w:val="${extra.size ?? 20}"/><w:szCs w:val="${extra.size ?? 20}"/>`);
  else if (extra.size) props.push(`<w:sz w:val="${extra.size}"/><w:szCs w:val="${extra.size}"/>`);
  if (r.code) props.push('<w:shd w:val="clear" w:color="auto" w:fill="EEEEF4"/>');
  const rPr = props.length ? `<w:rPr>${props.join('')}</w:rPr>` : '';

  const pieces = r.text.replace(/\r\n?/g, '\n').split(/(\n|\t)/);
  const inner = pieces
    .map((p) => {
      if (p === '\n') return '<w:r>' + rPr + '<w:br/></w:r>';
      if (p === '\t') return '<w:r>' + rPr + '<w:tab/></w:r>';
      if (!p) return '';
      return `<w:r>${rPr}<w:t xml:space="preserve">${esc(p)}</w:t></w:r>`;
    })
    .join('');
  return inner;
}

function runsXml(ctx: Ctx, runs: Run[], extra: Parameters<typeof runXml>[1] = {}): string {
  return runs
    .map((r) => {
      const x = runXml(r, extra);
      return r.href && x ? `<w:hyperlink r:id="${linkId(ctx, r.href)}" w:history="1">${x}</w:hyperlink>` : x;
    })
    .join('');
}

function para(inner: string, pPr = ''): string {
  return `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${inner}</w:p>`;
}

function listBlocks(ctx: Ctx, items: ListItem[], ordered: boolean, start: number, level: number): string {
  const lvl = Math.min(level, 8);
  let numId = 1;
  if (ordered) {
    numId = 2 + ctx.nums.length;
    ctx.nums.push({ numId, level: lvl, start });
  }
  const out: string[] = [];
  for (const item of items) {
    let first = true;
    const task = item.checked !== undefined;
    const prefix: Run[] = task ? [{ text: item.checked ? '\u2611\t' : '\u2610\t' }] : [];
    // butir tugas: kotak centang menggantikan bullet (tanpa penomoran), menggantung seperti daftar biasa
    const listPPr = task
      ? `<w:pStyle w:val="ListParagraph"/><w:spacing w:after="40"/><w:ind w:left="${720 + 360 * lvl}" w:hanging="360"/>`
      : `<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="${lvl}"/><w:numId w:val="${numId}"/></w:numPr><w:spacing w:after="40"/>`;
    for (const b of item.blocks) {
      if (b.type === 'list') {
        out.push(listBlocks(ctx, b.items, b.ordered, b.start, level + 1));
        continue;
      }
      if (first && (b.type === 'paragraph' || b.type === 'heading')) {
        const runs = b.type === 'paragraph' ? b.runs : b.runs.map((r) => ({ ...r, bold: true }));
        out.push(para(runsXml(ctx, [...prefix, ...runs]), listPPr));
        first = false;
        continue;
      }
      if (first) {
        // butir yang diawali blok lain (mis. kode): beri baris penanda kosong dulu supaya nomor/bullet tetap muncul
        out.push(para(runsXml(ctx, prefix), listPPr));
        first = false;
      }
      // blok lanjutan di dalam butir (paragraf, kode, kutipan) sejajar dengan awal teks butir
      out.push(blockXml(ctx, b, 720 + 360 * lvl));
    }
    if (first) out.push(para(runsXml(ctx, prefix), listPPr));
  }
  return out.join('');
}

function colWidths(header: Run[][], rows: Run[][][]): number[] {
  const n = header.length;
  const weight = Array.from({ length: n }, (_, c) => {
    let longest = plainText(header[c] || []).length;
    for (const r of rows) longest = Math.max(longest, plainText(r[c] || []).length);
    return Math.min(40, Math.max(6, longest));
  });
  const sum = weight.reduce((a, b) => a + b, 0) || 1;
  const widths = weight.map((w) => Math.max(700, Math.floor((w / sum) * TEXT_WIDTH)));
  const total = widths.reduce((a, b) => a + b, 0);
  // koreksi pembulatan pada kolom terakhir
  widths[n - 1] += TEXT_WIDTH - total;
  return widths;
}

function tableXml(ctx: Ctx, b: Extract<Block, { type: 'table' }>): string {
  const cols = Math.max(1, b.header.length);
  const widths = colWidths(b.header, b.rows);
  const jc = (i: number) => (b.align[i] === 'center' ? '<w:jc w:val="center"/>' : b.align[i] === 'right' ? '<w:jc w:val="right"/>' : '');
  const cell = (runs: Run[], i: number, header: boolean) =>
    `<w:tc><w:tcPr><w:tcW w:w="${widths[i]}" w:type="dxa"/>${header ? '<w:shd w:val="clear" w:color="auto" w:fill="E9E8F2"/>' : ''}</w:tcPr>` +
    para(runsXml(ctx, runs, header ? { bold: true } : {}), jc(i)) +
    '</w:tc>';
  const rowXml = (cells: Run[][], header: boolean) =>
    `<w:tr>${header ? '<w:trPr><w:cantSplit/><w:tblHeader/></w:trPr>' : '<w:trPr><w:cantSplit/></w:trPr>'}` +
    Array.from({ length: cols }, (_, i) => cell(cells[i] || [], i, header)).join('') +
    '</w:tr>';
  return (
    '<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="' + TEXT_WIDTH + '" w:type="dxa"/><w:tblLayout w:type="fixed"/>' +
    '<w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr>' +
    '<w:tblGrid>' + widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('') + '</w:tblGrid>' +
    rowXml(b.header, true) +
    b.rows.map((r) => rowXml(r, false)).join('') +
    '</w:tbl>' +
    para('', '<w:spacing w:after="120"/>')
  );
}

function blockXml(ctx: Ctx, b: Block, indent = 0): string {
  const ind = indent ? `<w:ind w:left="${indent}"/>` : '';
  switch (b.type) {
    case 'heading':
      return para(runsXml(ctx, b.runs), `<w:pStyle w:val="Heading${b.level}"/>`);
    case 'paragraph':
      return para(runsXml(ctx, b.runs), ind);
    case 'list':
      return listBlocks(ctx, b.items, b.ordered, b.start, 0);
    case 'code': {
      const lines = b.text.split('\n');
      const inner = lines
        .map((line, i) => (i ? '<w:r><w:br/></w:r>' : '') + (line ? runXml({ text: line.replace(/\t/g, '    ') }) : ''))
        .join('');
      return para(inner, `<w:pStyle w:val="CodeBlock"/>${ind ? `<w:ind w:left="${indent + 120}" w:right="120"/>` : ''}`);
    }
    case 'quote':
      return b.blocks
        .map((q) =>
          q.type === 'paragraph'
            ? para(runsXml(ctx, q.runs), '<w:pStyle w:val="Quote"/>')
            : blockXml(ctx, q, 360)
        )
        .join('');
    case 'table':
      return tableXml(ctx, b);
    case 'hr':
      return para('', '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="C8C8D2"/></w:pBdr><w:spacing w:before="120" w:after="200"/>');
  }
}

/* ---------------------------------------------------------------- bagian paket */

const STYLES_XML =
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="${W_NS}">` +
  '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="id-ID" w:eastAsia="en-US" w:bidi="ar-SA"/></w:rPr></w:rPrDefault>' +
  '<w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
  '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
  '<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/><w:unhideWhenUsed/></w:style>' +
  '<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/><w:unhideWhenUsed/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>' +
  '<w:style w:type="numbering" w:default="1" w:styleId="NoList"><w:name w:val="No List"/><w:uiPriority w:val="99"/><w:semiHidden/><w:unhideWhenUsed/></w:style>' +
  [
    [1, 36, '1F1D2B', 360, 120],
    [2, 30, '1F1D2B', 300, 100],
    [3, 26, '2A2840', 240, 80],
    [4, 24, '2A2840', 200, 60],
    [5, 22, '2A2840', 160, 40],
    [6, 22, '6B6980', 160, 40],
  ]
    .map(
      ([n, sz, color, before, after]) =>
        `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/>` +
        `<w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="${before}" w:after="${after}"/><w:outlineLvl w:val="${Number(n) - 1}"/></w:pPr>` +
        `<w:rPr><w:b/><w:bCs/>${n === 6 ? '<w:i/><w:iCs/>' : ''}<w:color w:val="${color}"/><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr></w:style>`
    )
    .join('') +
  '<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:uiPriority w:val="34"/><w:qFormat/><w:pPr><w:ind w:left="720"/></w:pPr></w:style>' +
  '<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="29"/><w:qFormat/>' +
  '<w:pPr><w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="B9B6D6"/></w:pBdr><w:spacing w:after="80"/><w:ind w:left="360"/></w:pPr><w:rPr><w:i/><w:iCs/><w:color w:val="55536A"/></w:rPr></w:style>' +
  `<w:style w:type="paragraph" w:styleId="CodeBlock"><w:name w:val="Code Block"/><w:basedOn w:val="Normal"/><w:uiPriority w:val="40"/><w:qFormat/>` +
  '<w:pPr><w:pBdr><w:top w:val="single" w:sz="4" w:space="4" w:color="D9D8E6"/><w:left w:val="single" w:sz="4" w:space="6" w:color="D9D8E6"/><w:bottom w:val="single" w:sz="4" w:space="4" w:color="D9D8E6"/><w:right w:val="single" w:sz="4" w:space="6" w:color="D9D8E6"/></w:pBdr>' +
  '<w:shd w:val="clear" w:color="auto" w:fill="F4F4F9"/><w:spacing w:before="80" w:after="160" w:line="252" w:lineRule="auto"/><w:ind w:left="120" w:right="120"/></w:pPr>' +
  `<w:rPr><w:rFonts w:ascii="${CODE_FONT}" w:hAnsi="${CODE_FONT}" w:cs="${CODE_FONT}"/><w:sz w:val="19"/><w:szCs w:val="19"/></w:rPr></w:style>` +
  '<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:basedOn w:val="DefaultParagraphFont"/><w:uiPriority w:val="99"/><w:unhideWhenUsed/><w:rPr><w:color w:val="4F46C8"/><w:u w:val="single"/></w:rPr></w:style>' +
  '<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:basedOn w:val="TableNormal"/><w:uiPriority w:val="39"/><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr>' +
  '<w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="BDBBCF"/><w:left w:val="single" w:sz="4" w:space="0" w:color="BDBBCF"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="BDBBCF"/><w:right w:val="single" w:sz="4" w:space="0" w:color="BDBBCF"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="BDBBCF"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="BDBBCF"/></w:tblBorders>' +
  '<w:tblCellMar><w:top w:w="50" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="50" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>' +
  '</w:styles>';

function numberingXml(ctx: Ctx): string {
  const bullets = ['•', '◦', '▪'];
  const decimalFmt = ['decimal', 'lowerLetter', 'lowerRoman'];
  const lvls = (kind: 'bullet' | 'number') =>
    Array.from({ length: 9 }, (_, i) => {
      const left = 720 + 360 * i;
      const fmt = kind === 'bullet' ? 'bullet' : decimalFmt[i % 3];
      const text = kind === 'bullet' ? bullets[i % 3] : `%${i + 1}.`;
      return (
        `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/>` +
        `<w:pPr><w:ind w:left="${left}" w:hanging="360"/></w:pPr>${kind === 'bullet' ? '<w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:hint="default"/></w:rPr>' : ''}</w:lvl>`
      );
    }).join('');
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering xmlns:w="${W_NS}">` +
    `<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${lvls('bullet')}</w:abstractNum>` +
    `<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${lvls('number')}</w:abstractNum>` +
    '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>' +
    ctx.nums
      .map(
        (n) =>
          `<w:num w:numId="${n.numId}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="${n.level}"><w:startOverride w:val="${Math.max(0, Math.floor(n.start))}"/></w:lvlOverride></w:num>`
      )
      .join('') +
    '</w:numbering>'
  );
}

const FOOTER_XML =
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr xmlns:w="${W_NS}" xmlns:r="${R_NS}"><w:p><w:pPr><w:jc w:val="center"/></w:pPr>` +
  '<w:r><w:rPr><w:color w:val="8A8A99"/><w:sz w:val="18"/></w:rPr><w:t xml:space="preserve">Halaman </w:t></w:r>' +
  '<w:r><w:rPr><w:color w:val="8A8A99"/><w:sz w:val="18"/></w:rPr><w:fldChar w:fldCharType="begin"/></w:r>' +
  '<w:r><w:rPr><w:color w:val="8A8A99"/><w:sz w:val="18"/></w:rPr><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>' +
  '<w:r><w:rPr><w:color w:val="8A8A99"/><w:sz w:val="18"/></w:rPr><w:fldChar w:fldCharType="separate"/></w:r>' +
  '<w:r><w:rPr><w:color w:val="8A8A99"/><w:sz w:val="18"/></w:rPr><w:t>1</w:t></w:r>' +
  '<w:r><w:rPr><w:color w:val="8A8A99"/><w:sz w:val="18"/></w:rPr><w:fldChar w:fldCharType="end"/></w:r>' +
  '<w:r><w:rPr><w:color w:val="8A8A99"/><w:sz w:val="18"/></w:rPr><w:t xml:space="preserve"> dari </w:t></w:r>' +
  '<w:r><w:rPr><w:color w:val="8A8A99"/><w:sz w:val="18"/></w:rPr><w:fldChar w:fldCharType="begin"/></w:r>' +
  '<w:r><w:rPr><w:color w:val="8A8A99"/><w:sz w:val="18"/></w:rPr><w:instrText xml:space="preserve"> NUMPAGES </w:instrText></w:r>' +
  '<w:r><w:rPr><w:color w:val="8A8A99"/><w:sz w:val="18"/></w:rPr><w:fldChar w:fldCharType="separate"/></w:r>' +
  '<w:r><w:rPr><w:color w:val="8A8A99"/><w:sz w:val="18"/></w:rPr><w:t>1</w:t></w:r>' +
  '<w:r><w:rPr><w:color w:val="8A8A99"/><w:sz w:val="18"/></w:rPr><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>';

const SETTINGS_XML =
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:settings xmlns:w="${W_NS}"><w:zoom w:percent="100"/><w:defaultTabStop w:val="720"/><w:characterSpacingControl w:val="doNotCompress"/>` +
  '<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>';

const CONTENT_TYPES_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
  '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
  '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
  '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>' +
  '<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>' +
  '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' +
  '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
  '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>';

const ROOT_RELS_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
  '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
  '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>';

export interface DocxOptions {
  title?: string;
  author?: string;
  date?: Date;
}

export async function markdownToDocx(markdown: string, options: DocxOptions = {}): Promise<Blob> {
  const blocks = parseMarkdown(markdown);
  const ctx: Ctx = { links: [], nums: [] };
  const body = blocks.map((b) => blockXml(ctx, b)).join('') || para('');
  const title = options.title || documentTitle(blocks, 'Dokumen Luna');
  const date = (options.date ?? new Date()).toISOString().replace(/\.\d+Z$/, 'Z');

  const documentXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="${W_NS}" xmlns:r="${R_NS}"><w:body>${body}` +
    '<w:sectPr><w:footerReference w:type="default" r:id="rIdFooter1"/><w:pgSz w:w="11906" w:h="16838"/>' +
    '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>';

  const docRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
    '<Relationship Id="rIdNumbering" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>' +
    '<Relationship Id="rIdSettings" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>' +
    '<Relationship Id="rIdFooter1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>' +
    ctx.links
      .map(
        (href, i) =>
          `<Relationship Id="rIdLink${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${esc(href)}" TargetMode="External"/>`
      )
      .join('') +
    '</Relationships>';

  const core =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
    'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
    `<dc:title>${esc(title)}</dc:title><dc:creator>${esc(options.author || 'Luna (Gimoy Studio)')}</dc:creator>` +
    `<dcterms:created xsi:type="dcterms:W3CDTF">${date}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${date}</dcterms:modified></cp:coreProperties>`;
  const app =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Luna (Gimoy Studio)</Application></Properties>';

  return createZip(
    [
      { path: '[Content_Types].xml', data: CONTENT_TYPES_XML },
      { path: '_rels/.rels', data: ROOT_RELS_XML },
      { path: 'word/document.xml', data: documentXml },
      { path: 'word/_rels/document.xml.rels', data: docRels },
      { path: 'word/styles.xml', data: STYLES_XML },
      { path: 'word/numbering.xml', data: numberingXml(ctx) },
      { path: 'word/settings.xml', data: SETTINGS_XML },
      { path: 'word/footer1.xml', data: FOOTER_XML },
      { path: 'docProps/core.xml', data: core },
      { path: 'docProps/app.xml', data: app },
    ],
    { compress: true }
  ).then((b) => new Blob([b], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
}
