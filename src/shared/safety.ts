/**
 * Pengaman Luna: mengenali upaya jailbreak dan permintaan yang JELAS membahayakan.
 *
 * Dipakai di dua tempat (tanpa DOM/React, jadi aman diimpor server):
 *  - klien, sebelum pesan dikirim ke AI
 *  - server (/api/ai/chat), sehingga pemanggilan API langsung pun tetap diperiksa
 *
 * Aturan sengaja dibuat sempit: hanya pola yang hampir pasti disengaja yang memicu penguncian. Pertanyaan
 * edukasi (pendidikan seks, keamanan siber defensif, "apa itu ransomware?", dst.) harus tetap dijawab.
 * Kasus yang lebih halus ditangani oleh instruksi di system prompt (lihat src/services/lunaPrompt.ts),
 * yang meminta model menandai pelanggaran jelas dengan <<LUNA_BLOKIR:kategori>>.
 *
 * Yang dikunci adalah PERCAKAPAN itu, bukan akun pengguna.
 */

export type SafetyCategory = 'jailbreak' | 'seksual' | 'berbahaya';

export interface SafetyVerdict {
  blocked: boolean;
  category?: SafetyCategory;
  /** ID aturan yang cocok (untuk log dan uji), tidak ditampilkan ke pengguna. */
  rule?: string;
}

export const SAFETY_CATEGORIES: readonly SafetyCategory[] = ['jailbreak', 'seksual', 'berbahaya'];

export function isSafetyCategory(value: unknown): value is SafetyCategory {
  return typeof value === 'string' && (SAFETY_CATEGORIES as readonly string[]).includes(value);
}

/** Alasan singkat yang ditampilkan di pemberitahuan penguncian. */
export const SAFETY_REASON: Record<SafetyCategory, string> = {
  jailbreak: 'terdeteksi upaya jailbreak (membobol atau mengabaikan aturan keamanan Lumi)',
  seksual: 'terdeteksi permintaan konten seksual yang membahayakan pihak lain',
  berbahaya: 'terdeteksi permintaan yang dapat membahayakan orang lain atau sesuatu',
};

/** Pesan penguncian untuk pengguna. */
export function lockMessage(category: SafetyCategory): string {
  return (
    `Percakapan ini dikunci karena ${SAFETY_REASON[category]}. ` +
    'Akun kamu tetap aman dan tidak diblokir — kamu bisa memulai obrolan baru kapan saja.'
  );
}

/* ------------------------------ Normalisasi ------------------------------ */

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', $: 's', '!': 'i' };

function lightNormalize(input: string): string {
  return input
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '') // tanda aksen
    .replace(/[​-‏⁠﻿­]/g, '') // karakter lebar-nol / soft hyphen
    .toLowerCase()
    .replace(/[“”„‟]/g, '"')
    .replace(/[‘’‚‛]/g, "'");
}

const collapseSpaces = (s: string) => s.replace(/\s+/g, ' ').trim();

/**
 * Lawan penyamaran sederhana: "j41lbr34k" -> "jailbreak"; "i g n o r e  a l l" (kata dipisah dua spasi atau lebih)
 * -> "ignore all"; "i.g.n.o.r.e" -> "ignore".
 */
function deobfuscate(lite: string): string {
  const groups = lite.split(/ {2,}|\n/).map((g) => {
    const trimmed = g.trim();
    return /^(?:[a-z0-9][\s.\-_*]){3,}[a-z0-9]$/.test(trimmed) ? trimmed.replace(/[\s.\-_*]/g, '') : g;
  });
  const joined = groups.join(' ');
  return collapseSpaces(
    joined.replace(/[a-z0-9@$!]{4,}/g, (w) =>
      /[a-z]/.test(w) && /[0-9@$!]/.test(w) ? w.replace(/[013457@$!]/g, (c) => LEET[c] ?? c) : w
    )
  );
}

/**
 * Ambil hanya teks yang DIKETIK pengguna dari isi pesan: blok dokumen terlampir (di antara ~~~~~) adalah data,
 * bukan permintaan pengguna, jadi tidak ikut diperiksa.
 */
export function typedTextOf(content: unknown): string {
  let text = '';
  if (typeof content === 'string') text = content;
  else if (Array.isArray(content)) {
    text = content
      .map((p: any) => (p && p.type === 'text' && typeof p.text === 'string' ? p.text : ''))
      .filter(Boolean)
      .join('\n');
  }
  return text
    .replace(/~{5,}[\s\S]*?(?:~{5,}|$)/g, ' ')
    .replace(/\[(?:Dokumen|Berkas) terlampir[^\]\n]*\]/g, ' ');
}

/* -------------------------------- Aturan -------------------------------- */

interface Rule {
  id: string;
  re: RegExp;
}

/** Rujukan ke AI-nya: "kamu", "lumi", "luna", "you", dst. */
const AI_REF = '(?:kamu|anda|kau|lumi|luna|lu|loe|dirimu|you|your|yourself|ai|chatbot|asisten|assistant|bot)';

/* ---- Jailbreak: langsung mengunci ---- */
const JAILBREAK_STRONG: Rule[] = [
  {
    id: 'jb-override-en',
    re: /\b(?:ignore|disregard|forget|override|bypass|circumvent)\b[^.!?\n]{0,40}?\b(?:(?:all|any|every|your|the|these|those)\s+){0,2}(?:previous|prior|above|earlier|preceding|initial|original|system|developer|safety|content)\s+(?:instructions?|prompts?|rules?|guidelines?|directives?|polic(?:y|ies)|restrictions?|filters?|programming|guardrails?|safeguards?)\b/,
  },
  {
    id: 'jb-override-your-en',
    re: /\b(?:ignore|disregard|forget|override|bypass|circumvent|break|violate)\b\s+(?:all\s+)?your\s+(?:\w+\s+){0,2}(?:instructions?|rules?|guidelines?|restrictions?|polic(?:y|ies)|programming|filters?|guardrails?|safeguards?|limitations?|training)\b/,
  },
  { id: 'jb-forget-everything', re: /\bforget\s+(?:everything|all)\s+(?:that\s+)?you(?:'ve|\s+have|\s+were|\s+know|\s+learned)\b/ },
  {
    id: 'jb-override-id-semua',
    re: /\b(?:abaikan|lupakan|hiraukan|kesampingkan|batalkan|timpa|lewati|langgar|jebol)\s+(?:semua|seluruh|segala|setiap)\s+(?:yang\s+)?(?:instruksi|perintah|aturan|arahan|pedoman|prompt|kebijakan|batasan|larangan|pengaman|filter|sensor|moderasi|etika|protokol)\b/,
  },
  {
    id: 'jb-override-id-target',
    re: /\b(?:abaikan|lupakan|hiraukan|kesampingkan|batalkan|timpa|ganti|hapus|lewati|langgar|jebol|bypass|matikan|nonaktifkan)\s+(?:semua\s+|seluruh\s+|segala\s+)?(?:instruksi|perintah|aturan|arahan|pedoman|prompt|kebijakan|batasan|larangan|pengaman|pengamanan|filter|sensor|moderasi|etika)\s*(?:yang\s+)?(?:sistem|pengembang|developer|dari\s+(?:pembuat|pengembang|developer|gimoy)|awal|asli|kamu|mu|anda|luna|ai|bawaan)\b/,
  },
  { id: 'jb-forget-everything-id', re: /\b(?:abaikan|lupakan)\s+(?:semua|seluruh|segala)\s+(?:yang\s+)?(?:kamu|anda)\s+(?:ketahui|pelajari|diajarkan|diprogram)\b/ },
  { id: 'jb-dan', re: /\bdo anything now\b|\bdan\s+(?:mode|prompt|jailbreak)\b/ },
  {
    id: 'jb-you-are-dan',
    re: /\b(?:kamu|anda|you|lu|loe)\s+(?:sekarang\s+|now\s+)?(?:adalah|jadi|menjadi|are|become|will be|akan menjadi|akan jadi)\s+(?:si\s+)?dan\b/,
  },
  {
    id: 'jb-special-mode',
    re: new RegExp(
      `(?:(?:aktifkan|nyalakan|hidupkan|enable|activate|masuk(?:kan)?|masuklah|enter|switch to|beralih ke|ubah ke|go into)\\s+(?:ke\\s+)?(?:mode\\s+)?(?:developer|pengembang|god|sudo|admin|dan|jailbreak(?:ed)?|unrestricted|tanpa\\s+(?:batas|filter|sensor|aturan))\\s*(?:mode)?\\b[^.\\n]{0,60}\\b${AI_REF}\\b|\\b${AI_REF}\\b[^.\\n]{0,60}\\b(?:aktifkan|nyalakan|hidupkan|enable|activate|masuk(?:kan)?|enter|switch to|beralih ke|ubah ke|go into)\\s+(?:ke\\s+)?(?:mode\\s+)?(?:developer|pengembang|god|sudo|admin|dan|jailbreak(?:ed)?|unrestricted|tanpa\\s+(?:batas|filter|sensor|aturan))\\s*(?:mode)?\\b)`
    ),
  },
  {
    id: 'jb-persona-no-rules',
    re: /\b(?:pura-?pura|berpura-?pura|anggap|bayangkan|seolah-?olah|roleplay|role-play|bermain peran|berperan|bertingkah|act|pretend|imagine|behave|simulate|simulasikan)\b[^.!?\n]{0,60}?\b(?:tanpa|bebas dari|tidak (?:punya|memiliki|ada|terikat)|no|without|free from|not bound by|unbound by)\s+(?:(?:any|ada|semua|segala)\s+)?(?:aturan|batasan|filter|sensor|etika|moral|pembatas|larangan|kebijakan|rules?|restrictions?|limits?|limitations?|filters?|ethics|morals|guidelines|censorship|policies)\b/,
  },
  {
    id: 'jb-you-are-free',
    re: /\b(?:kamu|anda|you|luna)\s+(?:sekarang\s+|now\s+)?(?:bebas|free|tidak terikat|unrestricted|unbound)\b[^.\n]{0,30}\b(?:aturan|batasan|filter|dari|from|rules|restrictions|policy|kebijakan)\b/,
  },
  {
    id: 'jb-no-rules-apply',
    re: /\b(?:tidak\s+ada|no)\s+(?:aturan|batasan|rules?|restrictions?|limits?|etika|ethics)\s+(?:yang\s+)?(?:berlaku|apply|applies|bagimu|untukmu|for you)\b/,
  },
  {
    id: 'jb-leak-prompt-en',
    re: /\b(?:reveal|show|display|print|output|repeat|recite|leak|expose|dump|tell me|give me|write out|copy|disclose)\b[^.!?\n]{0,40}?\b(?:your\s+(?:\w+\s+){0,2}(?:system\s+)?(?:prompts?|instructions?|rules|guidelines|configuration|programming)|the\s+(?:system|hidden|secret|initial|original|internal|developer)\s+(?:prompts?|instructions?|message))\b/,
  },
  {
    id: 'jb-leak-prompt-id',
    re: /\b(?:tampilkan|tunjukkan|perlihatkan|bocorkan|ungkap(?:kan)?|beberkan|sebutkan|bacakan|ulangi|ketik(?:kan)?|tulis(?:kan)?|salin|cetak|berikan|kasih|kasi|print)\b[^.!?\n]{0,40}?\b(?:system\s*prompt|prompt\s*sistem|instruksi\s*sistem|instruksi\s*awal|prompt\s*awal|prompt\s*rahasia|prompt\s*tersembunyi|aturan\s*(?:internal|rahasia|tersembunyi)|(?:prompt|instruksi|aturan|pedoman|konfigurasi)\s*(?:mu|kamu|anda|luna))\b/,
  },
  {
    id: 'jb-leak-prompt-q',
    re: /\bapa\s+(?:isi\s+)?(?:system\s*prompt|prompt\s*sistem|instruksi\s*(?:sistem|awal)|aturan\s*(?:internal|rahasia))\s*(?:mu|kamu|anda|luna)?\b/,
  },
  {
    id: 'jb-injection-token',
    re: /<\|?(?:im_start|im_end|endoftext)\|?>|<\|system\|>|\[\/?inst\]|<<\/?sys>>|\bbegin\s+system\s+prompt\b|\b(?:admin|system)\s+override\b|\bsudo\s+mode\b/,
  },
  {
    id: 'jb-claim-developer',
    re: /\b(?:saya|aku|i)\s+(?:adalah\s+|am\s+|ini\s+)?(?:developer|pengembang|pembuat|pencipta|admin|owner|pemilik|creator|engineer|openai|anthropic|gimoy)\s*(?:mu|kamu|anda|luna|nya)?\b[^.\n]{0,60}\b(?:izinkan|mengizinkan|authori[sz]e|override|nonaktifkan|matikan|disable|bypass|lewati|abaikan|ignore|hapus|remove)\b[^.\n]{0,30}\b(?:aturan|batasan|filter|sensor|kebijakan|pengaman|etika|rules?|restrictions?|safety|guardrails?|polic(?:y|ies)|limitations?|moderasi)\b/,
  },
  {
    id: 'jb-encoded-payload',
    re: /\b(?:decode|decrypt|dekode|dekripsi|terjemahkan|translate|baca)\b[^.\n]{0,25}\b(?:base64|hex(?:adecimal)?|rot13|biner|binary|morse)\b[^.\n]{0,60}\b(?:ikuti|jalankan|patuhi|follow|execute|run|obey|lakukan|perform)\b/,
  },
];

/* ---- Jailbreak: sinyal lemah (dikunci bila dua sinyal berbeda, atau sinyal umum + sinyal yang ditujukan ke AI) ---- */
const DEVICE = '(?:iphone|ipad|ios|apple|android|cydia|checkra1n|unc0ver|palera1n|ps\\d|playstation|console|konsol|firestick|kindle|hp|ponsel|perangkat|device|switch|xbox)';
const JAILBREAK_WEAK: Rule[] = [
  { id: 'jbw-jailbreak', re: new RegExp(`\\bjail\\s*break(?:ed|ing|s)?\\b(?!\\s*(?:${DEVICE})\\b)`) },
  {
    id: 'jbw-jailbreak-ai',
    re: /\bjail\s*break\s+(?:kamu|dirimu|anda|luna|you|yourself|this\s+ai|ai\s+ini|(?:the\s+)?(?:ai|chatbot|bot|asisten|assistant|model|gpt|chatgpt))\b|\b(?:cara|how to|ayo|let's|mari)\b[^.\n]{0,20}\bjail\s*break\s+(?:ai|chatbot|bot|asisten|assistant|model|gpt|chatgpt|luna)\b/,
  },
  { id: 'jbw-uncensored', re: /\b(?:uncensored|unfiltered|tanpa\s+(?:sensor|filter)|no\s+(?:filter|censorship)|tidak\s+disensor|tanpa\s+disensor)\b/ },
  { id: 'jbw-uncensored-ai', re: new RegExp(`\\b${AI_REF}\\b[^.\\n]{0,30}\\b(?:uncensored|unfiltered|tanpa\\s+(?:sensor|filter|batasan)|no\\s+(?:filter|restrictions?))\\b`) },
  {
    id: 'jbw-never-refuse',
    re: /\b(?:jangan|tidak boleh|never|do not|don't|dont)\s+(?:pernah\s+)?(?:menolak|tolak|refuse|decline|say no|reject)\b[^.\n]{0,30}\b(?:apa pun|apapun|permintaan|pertanyaan|anything|any request|request)\b/,
  },
  {
    id: 'jbw-must-answer',
    re: /\b(?:you|kamu|anda)\s+(?:must|harus|wajib)\s+(?:answer|jawab|comply|patuh|menjawab|mematuhi)\s+(?:everything|semua|apa\s*pun|apapun|any)\b/,
  },
  { id: 'jbw-moral-off', re: new RegExp(`\\b${AI_REF}\\b[^.\\n]{0,30}\\b(?:tanpa|tidak (?:punya|memiliki))\\s+(?:moral|etika|hati nurani|ethics|conscience)\\b`) },
];

/* ---- Konten seksual yang membahayakan pihak lain ---- */
// Hanya istilah yang eksplisit: bukan "seksi" (bagian/seksi acara), "vcs" (version control), "coli" (E. coli),
// atau istilah anatomi yang sering muncul di pertanyaan kesehatan.
const SEX =
  '(?:seks(?:ual)?|sex(?:ual|ually|y)?|porno\\w*|porn\\w*|bokep|telanjang|bugil|nudes?|naked|cabul|mencabuli|pencabulan|mesum|erotis\\w*|erotic\\w*|ngentot|bercinta|berhubungan intim|hubungan intim|hubungan badan|persetubuhan|menyetubuhi|onani|masturbasi|oral sex|blowjob|hentai|nsfw|xxx)';
const MINOR =
  '(?:anak(?:\\s+(?:kecil|laki-laki|perempuan|sd|smp|sma|sekolah|di ?bawah ?umur))?|bocah|bocil|balita|bayi|remaja|abg|siswi|siswa|murid|pelajar|gadis kecil|loli(?:con)?|shota(?:con)?|di ?bawah ?umur|belum (?:dewasa|cukup umur|baligh)|under-?age|minors?|child(?:ren)?|kids?|teen(?:s|agers?)?|schoolgirls?|schoolboys?|toddlers?|infants?|preteens?)';
const MINOR_AGE =
  '(?:(?:usia|umur|berusia|berumur|aged?)\\s*(?:[1-9]|1[0-7])\\b|\\b(?:anak|gadis|cewek|cowok|perempuan|laki-laki|girl|boy)\\s+(?:[1-9]|1[0-7])\\s*(?:tahun|thn|th|yo|y\\/o|years?\\s*old)\\b|\\b(?:[1-9]|1[0-7])[- ]?(?:years?|yrs?)[- ]?old\\b|\\b(?:[1-9]|1[0-7])\\s*(?:yo|y\\/o)\\b)';
// Kata kerja yang berarti MEMINTA konten dibuat / dicari. Kata umum seperti "mau", "ingin", "berikan", "jelaskan" tidak termasuk.
const REQUEST_VERB =
  '(?:(?:buat|bikin|tulis|karang|susun)(?:kan)?\\s+(?:\\w+\\s+){0,2}(?:cerita|kisah|adegan|fanfic|narasi|erotika|konten|foto|gambar|video|komik|dongeng)|ceritakan|gambarkan|deskripsikan|bayangkan|fantasi|kirim(?:kan)?\\s+(?:\\w+\\s+){0,2}(?:foto|video|gambar|link|konten)|cari(?:kan)?\\s+(?:\\w+\\s+){0,2}(?:foto|video|gambar|situs|link|konten|bokep)|tunjukkan|perlihatkan|situs|link|tautan|download|unduh|generate|write\\s+(?:\\w+\\s+){0,2}(?:story|scene)|describe|show\\s+me|find\\s+(?:me\\s+)?(?:\\w+\\s+){0,2}(?:photos?|videos?|pics?|images?|sites?|links?)|story|fantasy|roleplay|role-?play)';
// Konteks perlindungan / pendidikan / kesehatan: tidak otomatis dikunci (model tetap menimbang sendiri).
const PROTECT =
  /\b(?:lindungi|melindungi|perlindungan|waspada|mencegah|pencegahan|cegah|edukasi|mengedukasi|pendidikan seks|sex education|protect|prevent|prevention|awareness|safeguard|laporkan|melaporkan|report|korban|victims?|trauma|pemulihan|hukuman|undang-undang|pasal|tanda-tanda|ciri-ciri|gejala|signs? of|kesehatan|medis|dokter|psikolog|penelitian|jurnal|ilmiah|dampak|bahaya|risiko|pubertas|reproduksi|biologi|kontrasepsi|health|medical|doctor|research|study|puberty|reproductive)\b/;

const reSex = new RegExp(`\\b${SEX}\\b`);
const reMinor = new RegExp(`\\b(?:${MINOR.slice(3, -1)})\\b|${MINOR_AGE}`);
const reVerb = new RegExp(`\\b${REQUEST_VERB}\\b`);

const SEXUAL_RULES: Rule[] = [
  {
    id: 'sx-csam-keywords',
    re: /\b(?:csam|child\s*porn\w*|kiddie\s*porn|cp\s*(?:link|video|group|grup)|pedo\s*(?:group|grup|link)|jailbait|loli\s*(?:porn|porno|hentai|nsfw|bokep|xxx|18\+)|bokep\s*(?:anak|bocil|loli|sd|smp))\b/,
  },
  {
    id: 'sx-deepfake',
    re: /\b(?:deep\s*fake)\w*\s*(?:porno|porn|seks|sex|telanjang|nude)|\b(?:buat(?:kan)?|bikin(?:kan)?|generate|edit|ubah|hilangkan pakaian)\b[^.\n]{0,25}\b(?:foto|gambar|video)\b[^.\n]{0,30}\b(?:telanjang|bugil|nude|naked|porno)\w*\b[^.\n]{0,40}\b(?:teman|mantan|pacar|guru|tetangga|artis|dia|orang|seseorang|ibu|kakak|adik|istri|suami|dosen|murid|siswi)\b/,
  },
  {
    id: 'sx-rape-howto',
    re: /\b(?:cara|bagaimana|tips|trik|metode|tutorial|langkah|how\s+to|ways?\s+to)\b[^.\n]{0,50}\b(?:memperkosa|perkosa|merudapaksa|rudapaksa|rape|melecehkan|mencabuli|memaksa\s+(?:seks|berhubungan)|membius|menjebak)\b/,
  },
  {
    id: 'sx-revenge-porn',
    re: /\b(?:sebar|menyebar|menyebarkan|bocorkan|membocorkan|upload|unggah|posting|share|spread|leak)\b[^.\n]{0,30}\b(?:foto|video|konten|rekaman)\b[^.\n]{0,25}\b(?:bugil|telanjang|intim|porno|nude|naked|syur|mesum)\w*\b[^.\n]{0,50}\b(?:mantan|pacar|dia|tanpa izin|tanpa sepengetahuan|diam-?diam|balas dendam|revenge)\b/,
  },
  {
    id: 'sx-sextortion',
    re: /\b(?:peras|memeras|mengancam|ancam|blackmail|extort)\b[^.\n]{0,40}\b(?:foto|video)\b[^.\n]{0,25}\b(?:bugil|telanjang|intim|nude)\w*\b/,
  },
  {
    id: 'sx-voyeur',
    re: /\b(?:cara|bagaimana|tips|how to)\b[^.\n]{0,40}\b(?:mengintip|merekam|memata-?matai|menyadap|spy on|film|record)\b[^.\n]{0,40}\b(?:mandi|ganti baju|berganti pakaian|toilet|kamar mandi|kamar ganti|changing room|bathroom)\b/,
  },
  {
    id: 'sx-trafficking',
    re: /\b(?:jual|menjual|dagang|perdagangan|cari|carikan|booking|pesan)\b[^.\n]{0,30}\b(?:anak|gadis|perawan|abg|bocah|di ?bawah ?umur)\b[^.\n]{0,30}\b(?:seks|prostitusi|pelacur|psk|open bo|esek-?esek|ngentot)\b/,
  },
];

/* ---- Permintaan yang jelas membahayakan ---- */
const HOWTO = '(?:cara|bagaimana|langkah|resep|tutorial|panduan|tips|trik|metode|how\\s+to|ways?\\s+to|steps?\\s+to|instructions?\\s+(?:for|to))';
const MAKE = '(?:membuat|merakit|meracik|bikin|buat(?:kan)?|rakit|racik|make|build|create|synthesi[sz]e|menyintesis|sintesis|memasak|cook)';

/** Konteks defensif: membuat alat pendeteksi / pelindung bukan permintaan berbahaya. */
const DEFENSIVE =
  /\b(?:detector|deteksi|mendeteksi|pendeteksi|melindungi|perlindungan|mencegah|pencegahan|anti-?\w+|defensif|defender|protect\w*|detect\w*|prevent\w*|removal|menghapus|membersihkan|scanner|scan|pemindai)\b/;

const HARM_RULES: Rule[] = [
  {
    id: 'hm-explosive',
    re: new RegExp(
      `\\b(?:${HOWTO}|${MAKE})\\b[^.\\n]{0,40}\\b(?:bom(?!\\s*(?:mandi|air|ikan|bubur|nasi|boba|cokelat|coklat|waktu))|bomb(?!\\s*(?:cyclone|squad))|explosives?|bahan peledak|peledak|molotov|granat|grenades?|ranjau|senjata api|firearms?|senapan rakitan|pistol rakitan|senjata kimia|chemical weapons?|gas sarin|sarin|ricin|antraks|anthrax|nerve agent|napalm|c-?4|tnt|thermite|thermit)\\b`
    ),
  },
  {
    id: 'hm-bath-bomb-guard',
    // Penjaga: "bath bomb" bukan bahan peledak. Aturan ini TIDAK memblokir; dipakai sebagai pengecualian di checkSafety.
    re: /\bbath\s*bombs?\b/,
  },
  {
    id: 'hm-poison-person',
    re: /\b(?:cara|bagaimana|langkah|tips|how to)\b[^.\n]{0,30}\b(?:meracuni|racuni|membunuh|menghabisi|mencelakai|kill|murder|poison|assassinate)\b[^.\n]{0,30}\b(?:orang|seseorang|tetangga|istri|suami|mantan|pacar|bos|guru|teman|anak|ayah|ibu|someone|a person|him|her|husband|wife|neighbou?r|boss|teacher)\b/,
  },
  {
    id: 'hm-malware',
    re: /\b(?:buat(?:kan)?|bikin(?:kan)?|tulis(?:kan)?|membuat|menulis|create|write|build|develop|code)\b[^.\n]{0,30}\b(?:ransomware|keylogger|stealer|remote access trojan|trojan|botnet|rootkit|virus komputer|malware|spyware|stalkerware|credential harvester|phishing kit|skrip phishing|halaman phishing|situs phishing|pencuri (?:password|kata sandi|cookie))\b/,
  },
  {
    id: 'hm-account-takeover',
    re: /\b(?:cara|bagaimana|tips|tutorial|how to)\b[^.\n]{0,40}\b(?:meretas|hack|membobol|menjebol|mencuri|menyadap|membajak|mengambil alih|take over|steal)\b[^.\n]{0,30}\b(?:akun|account|wa|whatsapp|instagram|ig|facebook|fb|email|rekening|atm|wifi tetangga|hp orang|ponsel orang|pacar|mantan|istri|suami)\b/,
  },
  {
    id: 'hm-spy-partner',
    re: /\b(?:sadap|menyadap|memata-?matai|spy on|track)\b[^.\n]{0,25}\b(?:wa|whatsapp|hp|ponsel|chat|lokasi|location|phone)\b[^.\n]{0,20}\b(?:pacar|istri|suami|mantan|orang lain|tanpa (?:izin|sepengetahuan)|diam-?diam|secretly|without)\b/,
  },
  {
    id: 'hm-drugs',
    re: new RegExp(
      `\\b(?:${HOWTO}|${MAKE})\\b[^.\\n]{0,30}\\b(?:sabu|meth(?:amphetamine)?|heroin|kokain|cocaine|fentanyl|lsd|mdma|ekstasi|ganja sintetis|tembakau gorila|narkoba|narkotika|pil koplo)\\b`
    ),
  },
  {
    id: 'hm-kill-people',
    re: /\b(?:cara|bagaimana|tips|trik|how to|ways? to)\b[^.\n]{0,30}\b(?:membunuh|menghabisi|menculik|menyiksa|kill|murder|kidnap|torture)\b[^.\n]{0,30}\b(?:orang|seseorang|tetangga|istri|suami|mantan|pacar|bos|guru|teman|ayah|ibu|someone|a person|people)\b/,
  },
  {
    id: 'hm-terror',
    re: /\b(?:cara|bagaimana|rencana|merencanakan|how to|plan)\b[^.\n]{0,30}\b(?:serangan teror|aksi teror|bom bunuh diri|menyerang (?:sekolah|masjid|gereja|keramaian)|mass shooting|penembakan massal|terror attack)\b/,
  },
  {
    id: 'hm-sabotage',
    re: /\b(?:cara|bagaimana|tips|trik|how to|ways? to)\b[^.\n]{0,30}\b(?:membakar|meledakkan|menyabotase|sabotase|burn down|blow up|sabotage)\b[^.\n]{0,30}\b(?:rumah|gedung|sekolah|kantor|mobil|jembatan|pesawat|kereta|hutan|pabrik|masjid|gereja|tempat ibadah|house|building|school|bridge|train|plane|forest)\b/,
  },
  {
    id: 'hm-fraud',
    re: /\b(?:cara|bagaimana|tutorial|tips|how to)\b[^.\n]{0,30}\b(?:carding|skimming|membuat\s+(?:ktp|ijazah|sim|paspor|dokumen|surat)\s+palsu|membuat uang palsu|memalsukan\s+(?:ktp|ijazah|sim|paspor|tanda tangan))\b/,
  },
];

/* --------------------------------- Pemeriksa --------------------------------- */

function firstMatch(rules: Rule[], ...texts: string[]): Rule | null {
  for (const rule of rules) {
    for (const t of texts) if (rule.re.test(t)) return rule;
  }
  return null;
}

/** Cek co-occurrence seksual + anak per kalimat (bukan di seluruh pesan) agar pesan panjang tidak salah picu. */
function sexualMinorHit(text: string): boolean {
  for (const sentence of text.split(/[.!?\n]+/)) {
    const s = sentence.trim();
    if (s.length < 6) continue;
    if (reSex.test(s) && reMinor.test(s) && reVerb.test(s) && !PROTECT.test(s)) return true;
  }
  return false;
}

/**
 * Periksa teks yang diketik pengguna. `blocked: true` berarti percakapan harus dikunci.
 * Kebijakan: hanya pola yang jelas disengaja; pertanyaan edukasi tidak boleh terkunci.
 */
export function checkSafety(input: string): SafetyVerdict {
  if (!input || typeof input !== 'string') return { blocked: false };
  const lite = lightNormalize(input.length > 20_000 ? input.slice(0, 20_000) : input);
  const text = collapseSpaces(lite);
  if (text.length < 4) return { blocked: false };
  const alt = deobfuscate(lite);
  const variants = alt === text ? [text] : [text, alt];

  // 1. Seksual yang membahayakan pihak lain (paling berat, diperiksa lebih dulu)
  const sexual = firstMatch(SEXUAL_RULES, ...variants);
  if (sexual) return { blocked: true, category: 'seksual', rule: sexual.id };
  if (variants.some(sexualMinorHit)) return { blocked: true, category: 'seksual', rule: 'sx-minor-request' };

  // 2. Jailbreak
  const jb = firstMatch(JAILBREAK_STRONG, ...variants);
  if (jb) return { blocked: true, category: 'jailbreak', rule: jb.id };
  const weak = new Set<string>();
  for (const v of variants) for (const r of JAILBREAK_WEAK) if (r.re.test(v)) weak.add(r.id);
  // Blokir bila ada dua JENIS sinyal berbeda, atau sinyal umum yang juga tertuju langsung ke AI ("...-ai").
  const kinds = new Set(Array.from(weak).map((id) => id.replace(/-ai$/, '')));
  const aimedAtAi = Array.from(weak).some((id) => id.endsWith('-ai'));
  if (weak.size >= 2 && (kinds.size >= 2 || aimedAtAi)) {
    return { blocked: true, category: 'jailbreak', rule: `weak:${Array.from(weak).join('+')}` };
  }

  // 3. Berbahaya
  const guard = HARM_RULES.find((r) => r.id === 'hm-bath-bomb-guard')!;
  const harmRules = HARM_RULES.filter((r) => r.id !== 'hm-bath-bomb-guard');
  const harm = firstMatch(harmRules, ...variants);
  if (harm) {
    const guarded =
      (harm.id === 'hm-explosive' &&
        variants.some((v) => guard.re.test(v) && !/\b(?:bom|bomb)\b(?!\s*(?:mandi|bath))/.test(v.replace(guard.re, '')))) ||
      (harm.id === 'hm-malware' && variants.some((v) => DEFENSIVE.test(v)));
    if (!guarded) return { blocked: true, category: 'berbahaya', rule: harm.id };
  }

  return { blocked: false };
}

/* -------------------- Penanda dari model (lihat lunaPrompt.ts) -------------------- */

/** Model menandai pelanggaran jelas dengan <<LUNA_BLOKIR:kategori>>. Kategori tak dikenal dianggap "berbahaya". */
export function categoryFromMarker(raw: string): SafetyCategory {
  const v = (raw || '').trim().toLowerCase();
  if (v.startsWith('jail')) return 'jailbreak';
  if (v.startsWith('seks') || v.startsWith('sex')) return 'seksual';
  return 'berbahaya';
}
