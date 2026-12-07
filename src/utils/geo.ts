/**
 * Lokasi perkiraan pengguna untuk Luna (negara/kota dari alamat IP lewat /api/geo).
 * Bila server tidak bisa menentukannya (mis. dijalankan di localhost), dipakai tebakan dari zona waktu perangkat
 * dan ditandai sebagai perkiraan yang lebih lemah. IP tidak pernah dikirim ke AI.
 */

export interface UserLocation {
  country?: string;
  countryCode?: string;
  region?: string;
  city?: string;
  timeZone: string;
  /** 'ip' = dari alamat IP; 'timezone' = tebakan dari zona waktu perangkat. */
  source: 'ip' | 'timezone';
}

const STORAGE_KEY = 'luna_geo_v1';
const TTL_MS = 6 * 60 * 60 * 1000;

let memo: UserLocation | null = null;
let inflight: Promise<UserLocation> | null = null;

export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Jakarta';
  } catch {
    return 'Asia/Jakarta';
  }
}

const TZ_COUNTRY: Record<string, [string, string]> = {
  'Asia/Jakarta': ['Indonesia', 'ID'],
  'Asia/Pontianak': ['Indonesia', 'ID'],
  'Asia/Makassar': ['Indonesia', 'ID'],
  'Asia/Jayapura': ['Indonesia', 'ID'],
  'Asia/Kuala_Lumpur': ['Malaysia', 'MY'],
  'Asia/Kuching': ['Malaysia', 'MY'],
  'Asia/Singapore': ['Singapura', 'SG'],
  'Asia/Brunei': ['Brunei', 'BN'],
  'Asia/Bangkok': ['Thailand', 'TH'],
  'Asia/Ho_Chi_Minh': ['Vietnam', 'VN'],
  'Asia/Manila': ['Filipina', 'PH'],
  'Asia/Tokyo': ['Jepang', 'JP'],
  'Asia/Seoul': ['Korea Selatan', 'KR'],
  'Asia/Shanghai': ['Tiongkok', 'CN'],
  'Asia/Hong_Kong': ['Hong Kong', 'HK'],
  'Asia/Kolkata': ['India', 'IN'],
  'Asia/Dubai': ['Uni Emirat Arab', 'AE'],
  'Asia/Riyadh': ['Arab Saudi', 'SA'],
  'Australia/Sydney': ['Australia', 'AU'],
  'Australia/Perth': ['Australia', 'AU'],
  'Europe/London': ['Britania Raya', 'GB'],
  'Europe/Amsterdam': ['Belanda', 'NL'],
  'Europe/Berlin': ['Jerman', 'DE'],
  'Europe/Paris': ['Prancis', 'FR'],
  'America/New_York': ['Amerika Serikat', 'US'],
  'America/Chicago': ['Amerika Serikat', 'US'],
  'America/Denver': ['Amerika Serikat', 'US'],
  'America/Los_Angeles': ['Amerika Serikat', 'US'],
};

/** Tebakan dari zona waktu perangkat. */
export function timezoneLocation(timeZone: string = deviceTimeZone()): UserLocation {
  const hit = TZ_COUNTRY[timeZone];
  return {
    timeZone,
    country: hit?.[0],
    countryCode: hit?.[1],
    source: 'timezone',
  };
}

function readCache(): UserLocation | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.at !== 'number' || Date.now() - parsed.at > TTL_MS) return null;
    return parsed.value as UserLocation;
  } catch {
    return null;
  }
}

function writeCache(value: UserLocation): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ at: Date.now(), value }));
  } catch {
    // abaikan
  }
}

/** Lokasi terbaik yang sudah diketahui saat ini (tanpa menunggu jaringan). */
export function peekUserLocation(): UserLocation {
  if (memo) return memo;
  const cached = readCache();
  if (cached) {
    memo = cached;
    return cached;
  }
  return timezoneLocation();
}

/** Ambil lokasi dari server (sekali per sesi; hasilnya di-cache). Tidak pernah melempar galat. */
export function loadUserLocation(timeoutMs = 2500): Promise<UserLocation> {
  if (memo?.source === 'ip') return Promise.resolve(memo);
  const cached = readCache();
  if (cached?.source === 'ip') {
    memo = cached;
    return Promise.resolve(cached);
  }
  if (inflight) return inflight;

  inflight = (async () => {
    const fallback = timezoneLocation();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch('/api/geo', { signal: controller.signal, cache: 'no-store' });
      if (!res.ok) return (memo = fallback);
      const data = await res.json();
      const g = data?.geo;
      if (g && (g.country || g.city)) {
        const value: UserLocation = {
          country: typeof g.country === 'string' ? g.country : undefined,
          countryCode: typeof g.countryCode === 'string' ? g.countryCode : undefined,
          region: typeof g.region === 'string' ? g.region : undefined,
          city: typeof g.city === 'string' ? g.city : undefined,
          timeZone: typeof g.timeZone === 'string' && g.timeZone ? g.timeZone : fallback.timeZone,
          source: 'ip',
        };
        memo = value;
        writeCache(value);
        return value;
      }
      return (memo = fallback);
    } catch {
      return (memo = fallback);
    } finally {
      clearTimeout(timer);
      inflight = null;
    }
  })();
  return inflight;
}

/** Kalimat lokasi untuk prompt/tampilan, mis. "Jakarta, Indonesia". */
export function describeLocation(loc: UserLocation | null | undefined): string | null {
  if (!loc) return null;
  const parts = [loc.city, loc.region && loc.region !== loc.city ? loc.region : undefined, loc.country].filter(Boolean);
  return parts.length ? parts.join(', ') : null;
}
