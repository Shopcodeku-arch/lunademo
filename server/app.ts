import express from 'express';
import dotenv from 'dotenv';
import crypto from 'node:crypto';
import { db } from './db.js';
import { Readable } from 'node:stream';
import {
  normalizeMessages,
  requestOverchat,
  collectOverchatText,
  hasImages,
  stripImages,
  PayloadTooLargeError,
} from './overchat.js';
import { resolveTikTok, parseSafeMediaUrl, safeFileName } from './tiktok.js';
import { buildRealtimeContext } from './realtime.js';
import { getEarthSnapshot } from './earth.js';
import { KomikError, listKomik, getKomik, getChapterPages, parseSafeKomikImageUrl } from './komik.js';
import { COVER_SOURCES, resolveCover } from './covers.js';
import { resolveGeo, clientIp } from './geo.js';
import { checkSafety, typedTextOf } from '../src/shared/safety.js';

dotenv.config();

/** Pesan lanjutan internal (klien meminta Luna menyambung jawaban) diawali kalimat ini; bukan permintaan pengguna. */
const CONTINUATION_PREFIX = 'Jawabanmu di atas terpotong';

function messageText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((p: any) => (p && p.type === 'text' && typeof p.text === 'string' ? p.text : ''))
      .filter(Boolean)
      .join('\n');
  }
  return '';
}

/** Teks permintaan pengguna terakhir yang NYATA (melewati pesan penyambung internal). */
function lastUserRequestText(messages: Array<{ role: string; content: unknown }>): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role !== 'user') continue;
    const text = messageText(m.content);
    if (text.startsWith(CONTINUATION_PREFIX)) continue;
    return typedTextOf(text);
  }
  return '';
}

/**
 * Hosting serverless menghentikan fungsi setelah batas waktu (vercel.json: maxDuration). Sebelum itu terjadi, aliran
 * diakhiri dengan rapi (finish_reason "length") supaya klien menyambung jawabannya, bukan terputus mendadak.
 * Di server biasa (tanpa batas waktu) pemutus ini nonaktif.
 */
function streamSoftLimitMs(): number {
  const fromEnv = Number(process.env.LUNA_STREAM_SOFT_LIMIT_MS);
  if (Number.isFinite(fromEnv) && fromEnv >= 0 && process.env.LUNA_STREAM_SOFT_LIMIT_MS !== undefined) return fromEnv;
  return process.env.VERCEL ? 52_000 : 0;
}

/* ------------------------------ Pengaman Server ------------------------------ */

const SESSION_COOKIE = 'luna_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SESSION_SECRET = process.env.SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

const EXTRA_ALLOWED_ORIGINS = new Set(
  (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean)
);

function isAllowedOrigin(origin: string, reqHost?: string): boolean {
  let u: URL;
  try {
    u = new URL(origin);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
  const cleanOrigin = `${u.protocol}//${u.host}`;
  if (EXTRA_ALLOWED_ORIGINS.has(cleanOrigin)) return true;
  if (reqHost && u.host.toLowerCase() === reqHost.toLowerCase()) return true;
  const h = u.hostname.toLowerCase();
  if (h === 'localhost' || h === '127.0.0.1') return true;
  if (u.protocol === 'https:' && (h === 'luna.gimoystudio.my.id' || h.endsWith('.gimoystudio.my.id') || h.endsWith('.vercel.app'))) {
    return true;
  }
  return false;
}

function signSessionToken(username: string): string {
  const payload = Buffer.from(JSON.stringify({ u: username, exp: Date.now() + SESSION_TTL_MS })).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  if (!payload || !sig) return null;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest();
  let actual: Buffer;
  try {
    actual = Buffer.from(sig, 'base64url');
  } catch {
    return null;
  }
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8'));
    if (typeof parsed?.u !== 'string' || !parsed.u || typeof parsed?.exp !== 'number' || parsed.exp <= Date.now()) {
      return null;
    }
    return parsed.u;
  } catch {
    return null;
  }
}

function parseCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

function getLegacySessionUser(req: express.Request): string | null {
  const auth = req.headers.authorization;
  const bearer = auth && /^Bearer\s+(.+)$/i.exec(auth)?.[1];
  const token = bearer || parseCookie(req.headers.cookie, SESSION_COOKIE);
  if (!token) return null;
  return verifySessionToken(token);
}

function effectiveHost(req: express.Request): string | undefined {
  const fwd = req.headers['x-forwarded-host'];
  const raw = Array.isArray(fwd) ? fwd[0] : fwd;
  if (typeof raw === 'string' && raw.trim()) {
    return raw.split(',')[0].trim();
  }
  return req.headers.host;
}

function requireLegacySession(req: express.Request, res: express.Response, next: express.NextFunction) {
  const auth = req.headers.authorization;
  const usingBearer = Boolean(auth && /^Bearer\s+.+$/i.test(auth));
  const isMutation = !['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase());
  if (isMutation && !usingBearer) {
    const origin = req.headers.origin;
    const hasCustomHeader = typeof req.headers['x-requested-with'] === 'string' && req.headers['x-requested-with'].length > 0;
    if (origin && !isAllowedOrigin(origin, effectiveHost(req))) {
      return res.status(403).json({ error: 'Asal permintaan tidak diizinkan.' });
    }
    if (!origin && !hasCustomHeader && parseCookie(req.headers.cookie, SESSION_COOKIE)) {
      return res.status(403).json({ error: 'Permintaan tidak dapat diverifikasi asalnya.' });
    }
  }
  const user = getLegacySessionUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Sesi tidak valid. Silakan masuk terlebih dahulu.' });
  }
  (req as express.Request & { sessionUser?: string }).sessionUser = user;
  next();
}

function sessionUserOf(req: express.Request): string {
  return (req as express.Request & { sessionUser?: string }).sessionUser || '';
}

function setSessionCookie(req: express.Request, res: express.Response, token: string) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https' || process.env.NODE_ENV === 'production';
  const attrs = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'HttpOnly',
    isHttps ? 'SameSite=None' : 'SameSite=Lax',
    'Path=/',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ];
  if (isHttps) {
    attrs.push('Secure', 'Partitioned');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function createRateLimiter(max: number, windowMs: number) {
  const buckets = new Map<string, number[]>();
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const key = clientIp(req.headers, req.socket?.remoteAddress) || 'unknown';
    const now = Date.now();
    const list = (buckets.get(key) || []).filter((ts) => now - ts < windowMs);
    if (list.length >= max) {
      res.setHeader('Retry-After', String(Math.ceil(windowMs / 1000)));
      return res.status(429).json({ error: 'Terlalu banyak permintaan. Tunggu sebentar lalu coba lagi.' });
    }
    list.push(now);
    buckets.set(key, list);
    if (buckets.size > 5000) {
      for (const [k, v] of buckets) {
        if (v.every((ts) => now - ts >= windowMs)) buckets.delete(k);
      }
    }
    next();
  };
}

/** Ikuti redirect secara manual sambil memvalidasi ulang setiap URL tujuan. */
async function fetchWithSafeRedirects(
  initial: URL,
  validate: (raw: string) => URL | null,
  init: RequestInit,
  maxHops = 4
): Promise<Response> {
  let current = initial;
  for (let hop = 0; hop <= maxHops; hop++) {
    const res = await fetch(current, { ...init, redirect: 'manual' });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      try {
        await res.body?.cancel();
      } catch {
        // diabaikan
      }
      if (!loc || hop === maxHops) throw new Error('Terlalu banyak pengalihan URL');
      let resolved: string;
      try {
        resolved = new URL(loc, current).toString();
      } catch {
        throw new Error('Tujuan pengalihan URL tidak valid');
      }
      const next = validate(resolved);
      if (!next) throw new Error('Tujuan pengalihan URL ditolak');
      current = next;
      continue;
    }
    return res;
  }
  throw new Error('Pengalihan URL melebihi batas');
}

const aiRateLimit = createRateLimiter(60, 60_000);
const loginRateLimit = createRateLimiter(10, 15 * 60_000);
const tiktokRateLimit = createRateLimiter(20, 60_000);
const realtimeRateLimit = createRateLimiter(30, 60_000);

const app = express();
app.disable('x-powered-by');

// Basic security headers on all responses
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Enable JSON parsing (capped safely above max image + doc attachment size)
app.use(express.json({ limit: '15mb' }));

// Scoped CORS middleware (allows same-host, local dev, production & Vercel previews)
app.use((req, res, next) => {
  const origin = req.headers.origin;
  const host = effectiveHost(req);
  if (origin && isAllowedOrigin(origin, host)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
    res.setHeader('Access-Control-Expose-Headers', 'X-Luna-Vision');
  }
  if (req.method === 'OPTIONS') {
    if (origin && !isAllowedOrigin(origin, host)) {
      return res.status(403).end();
    }
    return res.status(204).end();
  }
  next();
});

// --- Health Check ---
app.get(['/api/health', '/health'], (_req, res) => {
  res.json({
    status: 'ok',
    timestamp: Date.now(),
    engine: 'Lumi AI Engine (Gimoy Studio)',
    databaseReady: true,
  });
});

// --- Lumi AI -> Overchat (streaming SSE diteruskan apa adanya ke klien) ---
app.post(['/api/ai/chat', '/ai/chat'], aiRateLimit, async (req, res) => {
  const controller = new AbortController();
  // Pengguna menutup tab / menekan stop -> hentikan permintaan ke Overchat juga
  res.on('close', () => {
    if (!res.writableEnded) controller.abort();
  });

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const messages = normalizeMessages(body.messages);
    if (messages.length === 0) {
      return res.status(400).json({ error: 'Array messages diperlukan' });
    }
    const wantStream = body.stream !== false;
    const aiOptions: { temperature?: number; maxTokens?: number } = {
      temperature: typeof body.temperature === 'number' ? body.temperature : undefined,
      maxTokens: typeof body.maxTokens === 'number' ? body.maxTokens : undefined,
    };

    // Lapis pengaman kebijakan di server (klien juga memeriksa, dan model punya penanda sendiri)
    const verdict = checkSafety(lastUserRequestText(messages));
    if (verdict.blocked && verdict.category) {
      return res.status(403).json({
        error: 'Permintaan ini melanggar kebijakan Lumi sehingga percakapan dikunci.',
        code: 'luna_policy',
        category: verdict.category,
      });
    }

    let sent = messages;
    let visionFallback = false;
    // Tanpa max_tokens: jawaban tidak dipotong oleh batas buatan kita
    let upstream = await requestOverchat(sent, controller.signal, aiOptions);

    // Cadangan: bila server AI menolak permintaan tanpa max_tokens, ulangi dengan batas yang besar
    if (!upstream.ok && upstream.status === 400 && aiOptions.maxTokens === undefined) {
      const peek = await upstream.clone().text().catch(() => '');
      if (/max[_ ]?tokens/i.test(peek)) {
        aiOptions.maxTokens = 32_000;
        upstream = await requestOverchat(sent, controller.signal, aiOptions);
      }
    }

    // Overchat menolak format gambar (400/413/415/422): ulangi tanpa gambar, dan beri tahu klien.
    if (!upstream.ok && hasImages(sent) && [400, 413, 415, 422].includes(upstream.status)) {
      console.warn(`Overchat menolak pesan bergambar (HTTP ${upstream.status}); mengulang tanpa gambar.`);
      sent = stripImages(sent);
      visionFallback = true;
      upstream = await requestOverchat(sent, controller.signal, aiOptions);
    }

    // Gangguan sementara / batas permintaan: tunggu sebentar lalu coba sekali lagi
    if (!upstream.ok && [429, 500, 502, 503, 504].includes(upstream.status)) {
      await new Promise((r) => setTimeout(r, 900));
      if (!controller.signal.aborted) upstream = await requestOverchat(sent, controller.signal, aiOptions);
    }

    if (!upstream.ok) {
      const detail = await upstream.text().catch(() => '');
      console.warn(`Overchat AI error HTTP ${upstream.status}:`, detail.slice(0, 300));
      return res.status(upstream.status).json({ error: `Overchat AI membalas HTTP ${upstream.status}` });
    }

    if (visionFallback) res.setHeader('X-Luna-Vision', 'unsupported');

    if (!wantStream) {
      const text = await collectOverchatText(upstream);
      return res.json({ status: 'success', result: { message: { content: text } } });
    }

    if (!upstream.body) {
      return res.status(502).json({ error: 'Overchat AI tidak mengirim data' });
    }

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    const reader = upstream.body.getReader();
    const softLimit = streamSoftLimitMs();
    let softCut = false;
    const softTimer =
      softLimit > 0
        ? setTimeout(() => {
            softCut = true;
            controller.abort();
          }, softLimit)
        : null;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        res.write(value);
      }
    } catch (err) {
      if (!softCut) throw err;
    } finally {
      if (softTimer) clearTimeout(softTimer);
    }
    if (softCut && !res.writableEnded) {
      // akhiri rapi: klien melihat finish_reason "length" dan menyambung jawabannya
      res.write('\n\n');
      res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'length' }] })}\n\n`);
      res.write('data: [DONE]\n\n');
    }
    res.end();
  } catch (err: any) {
    if (controller.signal.aborted) return;
    if (err instanceof PayloadTooLargeError) {
      return res.status(413).json({ error: err.message });
    }
    console.error('Overchat AI error:', err);
    if (!res.headersSent) {
      res.status(502).json({ error: err?.message || 'Gagal memproses permintaan AI' });
    } else {
      res.end();
    }
  }
});

// --- Auth Endpoints (legacy server-side JSON store — strictly protected by signed session cookies) ---
app.post(['/api/auth/login', '/auth/login'], loginRateLimit, (req, res) => {
  try {
    const { username, email, displayName, pin } = req.body || {};
    const candidate = String(username || email || '').trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '');
    if (!candidate) {
      return res.status(400).json({ error: 'Username wajib diisi' });
    }

    if (candidate === 'guest_user') {
      return res.status(400).json({ error: 'Akun uji coba telah dinonaktifkan. Silakan masuk dengan Google.' });
    }

    const pinStr = typeof pin === 'string' ? pin.trim() : '';
    const existing = db.getUser(candidate);

    if (existing) {
      if (!db.userHasPin(existing)) {
        return res.status(403).json({
          error: 'Akun ini tidak memiliki PIN server. Silakan masuk menggunakan akun Google Anda.',
        });
      }
      if (!pinStr) {
        return res.status(401).json({ error: 'Akun ini dilindungi PIN. Masukkan PIN Anda.' });
      }
      if (!db.verifyUserPin(existing, pinStr)) {
        return res.status(401).json({ error: 'PIN tidak sesuai' });
      }
      const user = db.touchUser(candidate, typeof displayName === 'string' ? displayName.slice(0, 80) : undefined) || existing;
      const token = signSessionToken(user.username);
      setSessionCookie(req, res, token);
      return res.json({ success: true, user: db.toPublicUser(user) });
    }

    if (pinStr.length < 4) {
      return res.status(400).json({ error: 'PIN minimal 4 karakter wajib diisi untuk akun baru.' });
    }

    const created = db.createUser(
      candidate,
      typeof displayName === 'string' ? displayName.slice(0, 80) : undefined,
      pinStr,
      typeof email === 'string' ? email : undefined
    );
    const token = signSessionToken(created.username);
    setSessionCookie(req, res, token);
    res.json({ success: true, user: db.toPublicUser(created) });
  } catch (err: any) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Gagal melakukan login' });
  }
});

app.get(['/api/auth/me', '/auth/me'], requireLegacySession, (req, res) => {
  try {
    const username = sessionUserOf(req);
    const user = db.getUser(username);
    if (!user) {
      return res.status(404).json({ error: 'User tidak ditemukan' });
    }
    res.json({ success: true, user: db.toPublicUser(user) });
  } catch (err) {
    console.error('Get user error:', err);
    res.status(500).json({ error: 'Gagal mengambil data user' });
  }
});

app.put(['/api/auth/profile', '/auth/profile'], requireLegacySession, (req, res) => {
  try {
    const username = sessionUserOf(req);
    const { displayName, avatarColor, systemPrompt } = req.body || {};
    const updates: Partial<{ displayName: string; avatarColor: string; systemPrompt: string }> = {};
    if (typeof displayName === 'string' && displayName.trim()) updates.displayName = displayName.trim().slice(0, 80);
    if (typeof avatarColor === 'string' && /^#[0-9a-f]{3,8}$/i.test(avatarColor.trim())) {
      updates.avatarColor = avatarColor.trim();
    }
    if (typeof systemPrompt === 'string') updates.systemPrompt = systemPrompt.slice(0, 4000);

    const updated = db.updateUser(username, updates);
    if (!updated) {
      return res.status(404).json({ error: 'User tidak ditemukan' });
    }
    res.json({ success: true, user: db.toPublicUser(updated) });
  } catch (err) {
    console.error('Update profile error:', err);
    res.status(500).json({ error: 'Gagal memperbarui profil' });
  }
});

// --- Chat History Endpoints (legacy server-side JSON store — scoped to authenticated session) ---
app.get(['/api/chats', '/chats'], requireLegacySession, (req, res) => {
  try {
    const chats = db.listUserChats(sessionUserOf(req));
    res.json({ success: true, chats });
  } catch (err) {
    console.error('List chats error:', err);
    res.status(500).json({ error: 'Gagal mengambil riwayat chat' });
  }
});

app.post(['/api/chats', '/chats'], requireLegacySession, (req, res) => {
  try {
    const { title, model } = req.body || {};
    const newChat = db.createChat(
      sessionUserOf(req),
      typeof title === 'string' ? title.slice(0, 120) : undefined,
      typeof model === 'string' ? model.slice(0, 32) : undefined
    );
    res.json({ success: true, chat: newChat });
  } catch (err) {
    console.error('Create chat error:', err);
    res.status(500).json({ error: 'Gagal membuat sesi chat' });
  }
});

app.get(['/api/chats/:id', '/chats/:id'], requireLegacySession, (req, res) => {
  try {
    const chat = db.getChat(req.params.id, sessionUserOf(req));
    if (!chat) {
      return res.status(404).json({ error: 'Sesi percakapan tidak ditemukan' });
    }
    res.json({ success: true, chat });
  } catch (err) {
    console.error('Get chat error:', err);
    res.status(500).json({ error: 'Gagal memuat detail chat' });
  }
});

app.put(['/api/chats/:id', '/chats/:id'], requireLegacySession, (req, res) => {
  try {
    const { title, pinned, model } = req.body || {};
    const updated = db.updateChat(req.params.id, sessionUserOf(req), {
      title: typeof title === 'string' ? title.slice(0, 120) : undefined,
      pinned: typeof pinned === 'boolean' ? pinned : undefined,
      model: typeof model === 'string' ? model.slice(0, 32) : undefined,
    });
    if (!updated) {
      return res.status(404).json({ error: 'Sesi chat tidak ditemukan' });
    }
    res.json({ success: true, chat: updated });
  } catch (err) {
    console.error('Update chat error:', err);
    res.status(500).json({ error: 'Gagal memperbarui status chat' });
  }
});

app.delete(['/api/chats/:id', '/chats/:id'], requireLegacySession, (req, res) => {
  try {
    db.deleteChat(req.params.id, sessionUserOf(req));
    res.json({ success: true });
  } catch (err) {
    console.error('Delete chat error:', err);
    res.status(500).json({ error: 'Gagal menghapus percakapan' });
  }
});

app.delete(['/api/chats', '/chats'], requireLegacySession, (req, res) => {
  try {
    const count = db.clearUserChats(sessionUserOf(req));
    res.json({ success: true, count });
  } catch (err) {
    console.error('Clear chats error:', err);
    res.status(500).json({ error: 'Gagal menghapus riwayat chat' });
  }
});

// --- TikTok: ambil info video tanpa watermark ---
app.get(['/api/tiktok/media', '/api/tiktok-downloader'], tiktokRateLimit, async (req, res) => {
  const rawUrl = String(req.query.videoUrl || req.query.url || '').trim();
  if (!rawUrl) {
    return res.status(400).json({ error: 'URL video TikTok diperlukan' });
  }
  try {
    const data = await resolveTikTok(rawUrl);
    res.setHeader('Cache-Control', 'no-store');
    return res.json(data);
  } catch (err: any) {
    console.error('TikTok downloader error:', err?.message || err);
    return res.status(502).json({
      error: 'Gagal mengambil video TikTok. Pastikan tautan benar dan videonya bersifat publik, lalu coba lagi.',
    });
  }
});

// --- TikTok: proxy unduh / putar video (streaming + dukungan Range) ---
app.get(['/api/tiktok/download-video', '/api/download-proxy'], async (req, res) => {
  const target = parseSafeMediaUrl(String(req.query.url || '').trim());
  if (!target) return res.status(400).send('URL video tidak valid');

  const inline = req.query.inline === '1';
  const fileName = safeFileName(String(req.query.name || 'tiktok_nowm.mp4'));

  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) controller.abort();
  });

  try {
    const headers: Record<string, string> = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36',
      Referer: target.hostname.includes('tikwm') ? 'https://www.tikwm.com/' : 'https://www.tiktok.com/',
      Accept: '*/*',
    };
    const range = typeof req.headers.range === 'string' ? req.headers.range.trim() : '';
    if (/^bytes=\d*-\d*$/i.test(range)) headers.Range = range;

    const upstream = await fetchWithSafeRedirects(target, parseSafeMediaUrl, { headers, signal: controller.signal });
    if (!upstream.ok && upstream.status !== 206) {
      return res.status(upstream.status === 404 ? 404 : 502).send('Gagal mengambil file video');
    }

    const type = upstream.headers.get('content-type') || 'video/mp4';
    if (!/^(video\/|application\/octet-stream|binary\/)/i.test(type)) {
      return res.status(415).send('Tautan tersebut bukan file video');
    }

    res.status(upstream.status);
    res.setHeader('Content-Type', type.startsWith('video/') ? type : 'video/mp4');
    for (const h of ['content-length', 'content-range', 'accept-ranges']) {
      const v = upstream.headers.get(h);
      if (v) res.setHeader(h, v);
    }
    res.setHeader(
      'Content-Disposition',
      `${inline ? 'inline' : 'attachment'}; filename="${fileName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`
    );
    res.setHeader('Cache-Control', 'private, max-age=300');

    if (!upstream.body) return res.end();
    const stream = Readable.fromWeb(upstream.body as any);
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  } catch (err: any) {
    if (controller.signal.aborted) return;
    console.error('Download video proxy error:', err?.message || err);
    if (!res.headersSent) res.status(502).send('Gagal mengunduh file video');
    else res.destroy();
  }
});

// --- Perpustakaan: komik (MangaDex, hanya konten safe) ---
const komikHandler =
  (fn: (req: express.Request) => Promise<unknown>, cache = 'public, s-maxage=300, stale-while-revalidate=900') =>
  async (req: express.Request, res: express.Response) => {
    try {
      const data = await fn(req);
      res.setHeader('Cache-Control', cache);
      res.json(data);
    } catch (err: any) {
      const status = err instanceof KomikError ? err.status : 502;
      if (!(err instanceof KomikError)) console.error('Komik error:', err?.message || err);
      res.status(status).json({ error: err?.message || 'Gagal memuat data komik', broken: err instanceof KomikError ? err.broken : false });
    }
  };

app.get(['/api/library/komik/img', '/library/komik/img'], async (req, res) => {
  const target = parseSafeKomikImageUrl(String(req.query.url || '').trim());
  if (!target) return res.status(400).send('URL gambar tidak valid');

  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) controller.abort();
  });

  try {
    const upstream = await fetchWithSafeRedirects(target, parseSafeKomikImageUrl, {
      headers: {
        'User-Agent': 'LumiAI-Library/1.0 (+https://luna.gimoystudio.my.id)',
        Accept: 'image/avif,image/webp,image/*,*/*;q=0.8',
      },
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
    });
    if (!upstream.ok) return res.status(upstream.status === 404 ? 404 : 502).send('Gagal mengambil gambar');
    const type = upstream.headers.get('content-type') || 'image/jpeg';
    if (!/^image\//i.test(type) || /^image\/svg\+xml/i.test(type)) {
      return res.status(415).send('Respons bukan gambar yang didukung');
    }

    res.status(200);
    res.setHeader('Content-Type', type);
    res.setHeader('Content-Security-Policy', "default-src 'none'");
    const len = upstream.headers.get('content-length');
    if (len) res.setHeader('Content-Length', len);
    res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=86400');
    if (!upstream.body) return res.end();
    const stream = Readable.fromWeb(upstream.body as any);
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  } catch {
    if (controller.signal.aborted) return;
    if (!res.headersSent) res.status(502).send('Gagal memuat gambar komik');
    else res.destroy();
  }
});

app.get(
  ['/api/library/komik/chapter/:chapterId', '/library/komik/chapter/:chapterId'],
  komikHandler((req) => getChapterPages(String(req.params.chapterId)), 'no-store')
);
app.get(
  ['/api/library/komik/:id', '/library/komik/:id'],
  komikHandler((req) => getKomik(String(req.params.id), String(req.query.lang || 'id')))
);
app.get(
  ['/api/library/komik', '/library/komik'],
  komikHandler((req) =>
    listKomik({
      q: String(req.query.q || ''),
      sort: String(req.query.sort || 'popular'),
      lang: String(req.query.lang || 'id'),
      offset: Number(req.query.offset) || 0,
      limit: Number(req.query.limit) || 24,
    })
  )
);

// --- Sampul dongeng: gambar asli dari Wikimedia Commons (lisensi terbuka terverifikasi) ---
app.get(['/api/library/cover/:slug', '/library/cover/:slug'], async (req, res) => {
  const slug = String(req.params.slug || '');
  if (!COVER_SOURCES[slug]) return res.status(404).json({ error: 'Cerita tidak dikenal' });
  try {
    const cover = await resolveCover(slug);
    res.setHeader(
      'Cache-Control',
      cover ? 'public, s-maxage=86400, stale-while-revalidate=604800' : 'public, s-maxage=1800, stale-while-revalidate=3600'
    );
    return res.json({ slug, cover });
  } catch (err: any) {
    console.error('Cover error:', err?.message || err);
    return res.status(502).json({ error: 'Gagal memuat sampul' });
  }
});

// --- Data real-time (waktu, berita, web, cuaca, kurs, kripto, bumi) ---
app.get(['/api/realtime', '/realtime'], realtimeRateLimit, async (req, res) => {
  try {
    const q = String(req.query.q || '').slice(0, 300);
    const tz = String(req.query.tz || '').slice(0, 60);
    const result = await buildRealtimeContext(q, tz);
    res.setHeader('Cache-Control', 'no-store');
    return res.json(result);
  } catch (err: any) {
    console.error('Realtime context error:', err?.message || err);
    return res.status(502).json({ error: 'Gagal mengambil data real-time' });
  }
});

// --- Data Bumi real-time (gempa USGS, peristiwa alam NASA EONET, posisi ISS, kualitas udara & cuaca) ---
app.get(['/api/earth', '/earth'], realtimeRateLimit, async (req, res) => {
  try {
    const city = String(req.query.city || '').trim().slice(0, 80);
    const latRaw = Number(req.query.lat);
    const lonRaw = Number(req.query.lon);
    const label = String(req.query.label || '').trim().slice(0, 80);
    const hasCoords = Number.isFinite(latRaw) && Number.isFinite(lonRaw) && Math.abs(latRaw) <= 90 && Math.abs(lonRaw) <= 180;
    const snapshot = await getEarthSnapshot({
      city: city || undefined,
      lat: hasCoords ? latRaw : undefined,
      lon: hasCoords ? lonRaw : undefined,
      label: label || undefined,
    });
    res.setHeader('Cache-Control', 'public, max-age=30, s-maxage=60');
    return res.json(snapshot);
  } catch (err: any) {
    console.error('Earth snapshot error:', err?.message || err);
    return res.status(502).json({ error: 'Gagal mengambil data bumi real-time' });
  }
});

// --- Lokasi perkiraan pengguna (negara/kota dari IP; IP tidak disimpan) ---
app.get(['/api/geo', '/geo'], async (req, res) => {
  try {
    const geo = await resolveGeo(req.headers, req.socket?.remoteAddress);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({ geo });
  } catch (err: any) {
    console.error('Geo error:', err?.message || err);
    return res.json({ geo: null });
  }
});

// --- Chat Message Storage Endpoint (legacy server-side JSON store — scoped to authenticated session) ---
app.post(['/api/chats/:id/messages', '/chats/:id/messages'], requireLegacySession, (req, res) => {
  try {
    const chatId = req.params.id;
    const { role, content, model, imageUrl, storagePath, imageName, tiktokData, fileAttachment } = req.body || {};
    if ((role !== 'user' && role !== 'assistant' && role !== 'system') || typeof content !== 'string' || !content) {
      return res.status(400).json({ error: 'Data pesan tidak lengkap' });
    }
    const added = db.addMessage(chatId, sessionUserOf(req), { role, content, model, imageUrl, storagePath, imageName, tiktokData, fileAttachment } as any);
    if (!added) {
      return res.status(404).json({ error: 'Sesi percakapan tidak ditemukan' });
    }
    res.json({ success: true, message: added });
  } catch (err: any) {
    console.error('Add message error:', err);
    res.status(500).json({ error: 'Gagal menyimpan pesan' });
  }
});

export default app;
