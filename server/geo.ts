/*
 * Lokasi perkiraan pengguna dari alamat IP (hanya negara/kota/zona waktu; IP TIDAK disimpan atau dikirim ke AI).
 *
 * Urutan sumber:
 *  1. Header dari platform hosting (Vercel: x-vercel-ip-*, Cloudflare: cf-ip*). Tanpa pihak ketiga.
 *  2. Layanan geo-IP publik (ipwho.is, lalu ipapi.co) hanya bila header tidak ada dan IP bersifat publik.
 * Alamat lokal (localhost, jaringan rumah) tidak dicari: hasilnya kosong dan klien memakai zona waktu perangkat.
 */
import { isIP } from 'node:net';

export interface GeoInfo {
  /** Nama negara dalam bahasa Indonesia, mis. "Indonesia". */
  country?: string;
  /** Kode negara ISO 3166-1 alpha-2, mis. "ID". */
  countryCode?: string;
  region?: string;
  city?: string;
  /** Zona waktu IANA, mis. "Asia/Jakarta". */
  timeZone?: string;
  source: 'header' | 'lookup';
}

type Headers = Record<string, string | string[] | undefined>;

const CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const NEGATIVE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX = 1000;
const cache = new Map<string, { at: number; value: GeoInfo | null }>();

function first(h: Headers, name: string): string {
  const v = h[name];
  const s = Array.isArray(v) ? v[0] : v;
  return typeof s === 'string' ? s.trim() : '';
}

/** Alamat IP klien dari header proxy, lalu dari koneksi langsung. */
export function clientIp(headers: Headers, remoteAddress?: string | null): string | null {
  const candidates = [
    first(headers, 'x-vercel-forwarded-for'),
    first(headers, 'cf-connecting-ip'),
    first(headers, 'x-forwarded-for').split(',')[0],
    first(headers, 'x-real-ip'),
    remoteAddress || '',
  ];
  for (let c of candidates) {
    c = c.trim().replace(/^\[|\]$/g, '').replace(/^::ffff:/i, '');
    if (c && isIP(c)) return c;
  }
  return null;
}

/** Bukan alamat lokal/privat/khusus? Hanya IP publik yang layak dicari lokasinya. */
export function isPublicIp(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) {
    const [a, b] = ip.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    return true;
  }
  if (kind === 6) {
    const v = ip.toLowerCase();
    if (v === '::1' || v === '::') return false;
    if (/^f[cd][0-9a-f]{2}:/.test(v) || /^fe[89ab][0-9a-f]:/.test(v)) return false;
    return true;
  }
  return false;
}

const regionNames = (() => {
  try {
    return new Intl.DisplayNames(['id'], { type: 'region' });
  } catch {
    return null;
  }
})();

export function countryName(code?: string, fallback?: string): string | undefined {
  const cc = (code || '').toUpperCase();
  if (/^[A-Z]{2}$/.test(cc) && cc !== 'XX' && cc !== 'T1') {
    try {
      const name = regionNames?.of(cc);
      if (name && name !== cc) return name;
    } catch {
      // kode tidak dikenal
    }
  }
  return fallback || undefined;
}

function decode(value: string): string {
  if (!value) return '';
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '));
  } catch {
    return value;
  }
}

const clean = (s: unknown, max = 80): string | undefined => {
  if (typeof s !== 'string') return undefined;
  const v = s.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, max);
  return v || undefined;
};

/** Lokasi dari header hosting (Vercel / Cloudflare). */
export function geoFromHeaders(h: Headers): GeoInfo | null {
  const code = (first(h, 'x-vercel-ip-country') || first(h, 'cf-ipcountry')).toUpperCase();
  const city = decode(first(h, 'x-vercel-ip-city') || first(h, 'cf-ipcity'));
  const tz = first(h, 'x-vercel-ip-timezone') || first(h, 'cf-timezone');
  const region = decode(first(h, 'x-vercel-ip-country-region-name') || first(h, 'cf-region'));
  if (!/^[A-Z]{2}$/.test(code) || code === 'XX' || code === 'T1') {
    return tz || city ? { city: clean(city), timeZone: clean(tz), source: 'header' } : null;
  }
  return {
    countryCode: code,
    country: countryName(code),
    region: clean(region),
    city: clean(city),
    timeZone: clean(tz),
    source: 'header',
  };
}

async function fetchJson(url: string, timeoutMs: number): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json', 'User-Agent': 'LunaAI/1.0' } });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Cari lokasi lewat layanan geo-IP publik. Hasil disimpan sementara di memori (bukan IP-nya yang diteruskan ke pengguna). */
export async function lookupGeo(ip: string, timeoutMs = 2500): Promise<GeoInfo | null> {
  if (!isPublicIp(ip)) return null;

  const hit = cache.get(ip);
  if (hit && Date.now() - hit.at < (hit.value ? CACHE_TTL_MS : NEGATIVE_TTL_MS)) return hit.value;

  let result: GeoInfo | null = null;

  const a = await fetchJson(`https://ipwho.is/${encodeURIComponent(ip)}`, timeoutMs);
  if (a && a.success !== false && (a.country_code || a.country)) {
    result = {
      countryCode: clean(a.country_code, 2)?.toUpperCase(),
      country: countryName(a.country_code, clean(a.country)),
      region: clean(a.region),
      city: clean(a.city),
      timeZone: clean(a.timezone?.id, 60),
      source: 'lookup',
    };
  } else {
    const b = await fetchJson(`https://ipapi.co/${encodeURIComponent(ip)}/json/`, timeoutMs);
    if (b && !b.error && (b.country_code || b.country_name)) {
      result = {
        countryCode: clean(b.country_code, 2)?.toUpperCase(),
        country: countryName(b.country_code, clean(b.country_name)),
        region: clean(b.region),
        city: clean(b.city),
        timeZone: clean(b.timezone, 60),
        source: 'lookup',
      };
    }
  }

  if (cache.size >= CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(ip, { at: Date.now(), value: result });
  return result;
}

/** Lokasi perkiraan untuk satu permintaan HTTP (null bila tidak diketahui). */
export async function resolveGeo(headers: Headers, remoteAddress?: string | null): Promise<GeoInfo | null> {
  const fromHeaders = geoFromHeaders(headers);
  if (fromHeaders?.country) return fromHeaders;

  const ip = clientIp(headers, remoteAddress);
  if (ip && isPublicIp(ip)) {
    const looked = await lookupGeo(ip);
    if (looked) return { ...looked, timeZone: looked.timeZone || fromHeaders?.timeZone };
  }
  return fromHeaders;
}

/** Hanya untuk pengujian. */
export function __clearGeoCache(): void {
  cache.clear();
}
