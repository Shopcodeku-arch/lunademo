/**
 * Unduh berkas dari sebuah URL.
 * - data: / blob: / alamat se-asal langsung diunduh lewat tautan `download`.
 * - Alamat lintas-asal (mis. Firebase Storage) diambil dulu sebagai blob supaya benar-benar tersimpan sebagai berkas;
 *   atribut `download` diabaikan browser untuk URL lintas-asal, sehingga file hanya terbuka di tab baru.
 *   Bila pengambilan gagal (mis. CORS belum diatur), URL dibuka di tab baru sebagai cadangan.
 */
function clickAnchor(href: string, filename: string): void {
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

function isSameOrigin(url: string): boolean {
  try {
    return new URL(url, window.location.href).origin === window.location.origin;
  } catch {
    return false;
  }
}

const BLOCKED_DATA_MIME_RE = /^data:(?:text\/html|application\/xhtml\+xml|image\/svg\+xml|text\/javascript|application\/javascript|text\/xml|application\/xml)\b/i;

function isSafeOpenUrl(url: string): boolean {
  try {
    const parsed = new URL(url, window.location.href);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export async function downloadFromUrl(url: string, filename: string): Promise<void> {
  const trimmed = url.trim();
  if (!trimmed || /^(javascript|vbscript):/i.test(trimmed)) return;
  if (/^data:/i.test(trimmed)) {
    if (BLOCKED_DATA_MIME_RE.test(trimmed)) return;
    clickAnchor(trimmed, filename);
    return;
  }
  if (/^blob:/i.test(trimmed) || isSameOrigin(trimmed)) {
    clickAnchor(trimmed, filename);
    return;
  }
  if (!isSafeOpenUrl(trimmed)) return;
  try {
    const res = await fetch(trimmed, { mode: 'cors' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    downloadBlob(blob, filename);
  } catch {
    window.open(trimmed, '_blank', 'noopener,noreferrer');
  }
}

export function downloadBlob(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  clickAnchor(objectUrl, filename);
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 15_000);
}
