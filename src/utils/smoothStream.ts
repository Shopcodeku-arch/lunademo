/**
 * Menghaluskan teks streaming: potongan dari jaringan datang bergelombang, jadi teks ditampilkan dengan laju
 * yang menyesuaikan jumlah teks yang menunggu (cepat bila tertinggal, pelan bila sudah dekat).
 * Pembaruan ke React dibatasi ±30 kali per detik supaya halaman tetap ringan.
 */
export interface SmoothStream {
  /** Tambahkan potongan teks yang baru diterima. */
  push(chunk: string): void;
  /** Seluruh teks yang sudah diterima (bukan hanya yang sudah tampil). */
  readonly received: string;
  /** Tandai aliran selesai lalu tunggu sampai seluruh teks tampil. */
  finish(): Promise<void>;
  /** Tampilkan semua teks seketika dan hentikan animasi. */
  flushNow(): void;
}

const MIN_EMIT_INTERVAL_MS = 18;
const MAX_WAIT_MS = 6000;

export function createSmoothStream(onUpdate: (shown: string) => void): SmoothStream {
  let target = '';
  let shownLength = 0;
  let raf: number | null = null;
  let lastTick = 0;
  let lastEmit = 0;
  let done = false;
  let stopped = false;
  let waiters: Array<() => void> = [];
  let waitTimer: ReturnType<typeof setTimeout> | null = null;

  const onVisibility = () => {
    if (done && !stopped && typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      flushNow();
    }
  };

  const emit = () => {
    lastEmit = performance.now();
    onUpdate(target.slice(0, shownLength));
  };

  const stop = () => {
    stopped = true;
    if (raf !== null) cancelAnimationFrame(raf);
    raf = null;
    if (waitTimer !== null) {
      clearTimeout(waitTimer);
      waitTimer = null;
    }
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility);
    const pending = waiters;
    waiters = [];
    pending.forEach((resolve) => resolve());
  };

  const flushNow = () => {
    if (stopped) return;
    shownLength = target.length;
    emit();
    stop();
  };

  const schedule = () => {
    if (raf === null && !stopped) raf = requestAnimationFrame(tick);
  };

  function tick(now: number) {
    raf = null;
    if (stopped) return;
    const dt = lastTick ? Math.min(now - lastTick, 80) : 16;
    lastTick = now;

    const backlog = target.length - shownLength;
    if (backlog > 0) {
      // Laju adaptif bergaya ChatGPT: mengalir alami saat teks sedikit, cepat mengejar saat blok besar tiba
      const charsPerSecond =
        backlog > 180 ? Math.min(7200, backlog * 8.5) : backlog > 40 ? backlog * 5.8 : Math.max(75, backlog * 4.5);
      let next = Math.min(target.length, shownLength + Math.max(1, Math.round((charsPerSecond * dt) / 1000)));
      // Saat ritme pelan, usahakan berhenti di spasi/tanda baca agar kata muncul utuh lebih nyaman dibaca
      if (backlog <= 48 && next < target.length) {
        const ws = target.slice(shownLength, Math.min(target.length, next + 6)).search(/[\s.,;:!?\n]/);
        if (ws >= 0 && shownLength + ws + 1 <= target.length) next = shownLength + ws + 1;
      }
      shownLength = next;
      if (now - lastEmit >= MIN_EMIT_INTERVAL_MS || shownLength === target.length) emit();
    }

    if (shownLength < target.length) {
      schedule();
    } else if (done) {
      stop();
    } else {
      lastTick = 0; // menganggur sampai ada potongan baru
    }
  }

  return {
    push(chunk) {
      if (stopped || !chunk) return;
      target += chunk;
      schedule();
    },
    get received() {
      return target;
    },
    finish() {
      if (stopped) return Promise.resolve();
      done = true;
      if (shownLength >= target.length) {
        emit();
        stop();
        return Promise.resolve();
      }
      // Tab di latar belakang tidak menjalankan animasi: tampilkan langsung, jangan menunggu
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        flushNow();
        return Promise.resolve();
      }
      return new Promise<void>((resolve) => {
        waiters.push(resolve);
        if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility);
        schedule();
        // Pengaman: jangan menunggu lebih dari beberapa detik
        if (waitTimer === null) waitTimer = setTimeout(flushNow, MAX_WAIT_MS);
      });
    },
    flushNow,
  };
}
