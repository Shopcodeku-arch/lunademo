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

export async function downloadFromUrl(url: string, filename: string): Promise<void> {
  if (/^(data:|blob:)/i.test(url) || isSameOrigin(url)) {
    clickAnchor(url, filename);
    return;
  }
  try {
    const res = await fetch(url, { mode: 'cors' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    clickAnchor(objectUrl, filename);
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 15_000);
  } catch {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}
