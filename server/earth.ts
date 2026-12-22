/*
 * Data Bumi Real-Time untuk Lumi AI.
 * Semua sumber gratis, publik, dan tanpa API key:
 *  - Gempa bumi global (M4.5+ 24 jam): USGS Earthquake Hazards Program
 *  - Kejadian alam aktif (gunung berapi, badai, kebakaran, banjir): NASA EONET v3
 *  - Posisi langsung ISS (International Space Station): api.wheretheiss.at
 *  - Kualitas udara & cuaca lokal: Open-Meteo Air Quality & Forecast API
 */

const UA = 'LumiAI/1.0 (+https://luna.gimoystudio.my.id)';
const TIMEOUT_MS = 5500;
const CACHE_TTL_MS = 60_000;

export interface QuakeItem {
  id: string;
  magnitude: number;
  place: string;
  depthKm: number;
  time: number;
  lat: number;
  lon: number;
  tsunami: boolean;
  url?: string;
}

export interface NaturalEvent {
  id: string;
  title: string;
  category: string;
  date: string;
  lat?: number;
  lon?: number;
  url?: string;
}

export interface IssPosition {
  latitude: number;
  longitude: number;
  altitudeKm: number;
  velocityKmh: number;
  visibility: string;
  timestamp: number;
}

export interface LocalAtmosphere {
  location: string;
  lat: number;
  lon: number;
  temperatureC?: number;
  humidity?: number;
  windKmh?: number;
  weatherCode?: number;
  usAqi?: number;
  pm25?: number;
  pm10?: number;
  ozone?: number;
}

export interface EarthSnapshot {
  fetchedAt: string;
  earthquakes: QuakeItem[];
  events: NaturalEvent[];
  iss: IssPosition | null;
  atmosphere: LocalAtmosphere | null;
  sources: string[];
}

const CAT_ID: Record<string, string> = {
  wildfires: 'Kebakaran hutan',
  severeStorms: 'Badai besar',
  volcanoes: 'Gunung berapi',
  floods: 'Banjir',
  drought: 'Kekeringan',
  dustHaze: 'Debu & kabut',
  landslides: 'Tanah longsor',
  seaLakeIce: 'Es laut/danau',
  snow: 'Salju ekstrem',
  tempExtremes: 'Suhu ekstrem',
  earthquakes: 'Gempa bumi',
  manmade: 'Insiden besar',
};

async function fetchJson<T = any>(url: string, timeoutMs = TIMEOUT_MS): Promise<T> {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

function safeHttpsUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || /[\u0000-\u001f\u007f\s]/.test(trimmed)) return undefined;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password ? parsed.toString() : undefined;
  } catch {
    return undefined;
  }
}

export async function fetchEarthquakes(limit = 8): Promise<QuakeItem[]> {
  const data = await fetchJson('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.geojson');
  const features: any[] = Array.isArray(data?.features) ? data.features : [];
  return features
    .filter((f) => f && f.properties && typeof f.properties.mag === 'number')
    .slice(0, limit)
    .map((f) => ({
      id: String(f.id || Math.random()),
      magnitude: Number(Number(f.properties.mag).toFixed(1)),
      place: String(f.properties.place || 'Lokasi tidak diketahui'),
      depthKm: Number(Number(f.geometry?.coordinates?.[2] ?? 0).toFixed(1)),
      time: Number(f.properties.time || Date.now()),
      lat: Number(Number(f.geometry?.coordinates?.[1] ?? 0).toFixed(3)),
      lon: Number(Number(f.geometry?.coordinates?.[0] ?? 0).toFixed(3)),
      tsunami: Boolean(f.properties.tsunami),
      url: safeHttpsUrl(f.properties.url),
    }));
}

export async function fetchNaturalEvents(limit = 8): Promise<NaturalEvent[]> {
  const data = await fetchJson(`https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=${Math.min(12, Math.max(1, limit))}`);
  const events: any[] = Array.isArray(data?.events) ? data.events : [];
  return events.slice(0, limit).map((e) => {
    const catId = String(e.categories?.[0]?.id || '');
    const catTitle = CAT_ID[catId] || String(e.categories?.[0]?.title || 'Alam');
    const latestGeo = Array.isArray(e.geometry) ? e.geometry[e.geometry.length - 1] : null;
    const coords = Array.isArray(latestGeo?.coordinates) ? latestGeo.coordinates : null;
    const lon = coords && typeof coords[0] === 'number' ? Number(coords[0].toFixed(2)) : undefined;
    const lat = coords && typeof coords[1] === 'number' ? Number(coords[1].toFixed(2)) : undefined;
    const srcUrl = e.sources?.[0]?.url;
    return {
      id: String(e.id || e.title),
      title: String(e.title || 'Kejadian alam'),
      category: catTitle,
      date: typeof latestGeo?.date === 'string' ? latestGeo.date : '',
      lat,
      lon,
      url: safeHttpsUrl(srcUrl),
    };
  });
}

export async function fetchIssPosition(): Promise<IssPosition> {
  const d = await fetchJson('https://api.wheretheiss.at/v1/satellites/25544');
  if (typeof d?.latitude !== 'number' || typeof d?.longitude !== 'number') {
    throw new Error('Data ISS tidak lengkap');
  }
  return {
    latitude: Number(d.latitude.toFixed(3)),
    longitude: Number(d.longitude.toFixed(3)),
    altitudeKm: Number((d.altitude ?? 0).toFixed(1)),
    velocityKmh: Number((d.velocity ?? 0).toFixed(0)),
    visibility: String(d.visibility || 'unknown'),
    timestamp: typeof d.timestamp === 'number' ? d.timestamp * 1000 : Date.now(),
  };
}

export async function fetchAtmosphere(lat = -6.2088, lon = 106.8456, label = 'Jakarta, Indonesia'): Promise<LocalAtmosphere> {
  const safeLat = Math.max(-90, Math.min(90, Number.isFinite(lat) ? lat : -6.2088));
  const safeLon = Math.max(-180, Math.min(180, Number.isFinite(lon) ? lon : 106.8456));
  const [aqRes, wxRes] = await Promise.allSettled([
    fetchJson(
      `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${safeLat}&longitude=${safeLon}&current=us_aqi,pm2_5,pm10,ozone&timezone=auto`
    ),
    fetchJson(
      `https://api.open-meteo.com/v1/forecast?latitude=${safeLat}&longitude=${safeLon}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code&timezone=auto`
    ),
  ]);
  const aq = aqRes.status === 'fulfilled' ? aqRes.value?.current : null;
  const wx = wxRes.status === 'fulfilled' ? wxRes.value?.current : null;
  if (!aq && !wx) throw new Error('Data atmosfer tidak tersedia');
  return {
    location: label,
    lat: Number(safeLat.toFixed(2)),
    lon: Number(safeLon.toFixed(2)),
    temperatureC: typeof wx?.temperature_2m === 'number' ? wx.temperature_2m : undefined,
    humidity: typeof wx?.relative_humidity_2m === 'number' ? wx.relative_humidity_2m : undefined,
    windKmh: typeof wx?.wind_speed_10m === 'number' ? wx.wind_speed_10m : undefined,
    weatherCode: typeof wx?.weather_code === 'number' ? wx.weather_code : undefined,
    usAqi: typeof aq?.us_aqi === 'number' ? aq.us_aqi : undefined,
    pm25: typeof aq?.pm2_5 === 'number' ? aq.pm2_5 : undefined,
    pm10: typeof aq?.pm10 === 'number' ? aq.pm10 : undefined,
    ozone: typeof aq?.ozone === 'number' ? aq.ozone : undefined,
  };
}

export async function geocodeCity(city: string): Promise<{ lat: number; lon: number; label: string } | null> {
  const clean = city.trim().slice(0, 60);
  if (!clean) return null;
  try {
    const geo = await fetchJson(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(clean)}&count=1&language=id&format=json`
    );
    const p = geo?.results?.[0];
    if (!p || typeof p.latitude !== 'number' || typeof p.longitude !== 'number') return null;
    const label = [p.name, p.country].filter(Boolean).join(', ');
    return { lat: p.latitude, lon: p.longitude, label: label || clean };
  } catch {
    return null;
  }
}

const snapshotCache = new Map<string, { at: number; data: EarthSnapshot }>();

export async function getEarthSnapshot(opts: { city?: string; lat?: number; lon?: number; label?: string } = {}): Promise<EarthSnapshot> {
  const cacheKey = opts.city
    ? `city:${opts.city.toLowerCase()}`
    : typeof opts.lat === 'number' && typeof opts.lon === 'number'
      ? `ll:${opts.lat.toFixed(1)},${opts.lon.toFixed(1)}`
      : 'default';

  const hit = snapshotCache.get(cacheKey);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.data;

  let targetLat = opts.lat ?? -6.2088;
  let targetLon = opts.lon ?? 106.8456;
  let targetLabel = opts.label || 'Jakarta, Indonesia';

  if (opts.city) {
    const found = await geocodeCity(opts.city);
    if (found) {
      targetLat = found.lat;
      targetLon = found.lon;
      targetLabel = found.label;
    }
  }

  const [quakes, events, iss, atmosphere] = await Promise.allSettled([
    fetchEarthquakes(8),
    fetchNaturalEvents(8),
    fetchIssPosition(),
    fetchAtmosphere(targetLat, targetLon, targetLabel),
  ]);

  const sources: string[] = [];
  if (quakes.status === 'fulfilled' && quakes.value.length) sources.push('USGS Earthquake');
  if (events.status === 'fulfilled' && events.value.length) sources.push('NASA EONET');
  if (iss.status === 'fulfilled') sources.push('WhereTheISS');
  if (atmosphere.status === 'fulfilled') sources.push('Open-Meteo');

  const data: EarthSnapshot = {
    fetchedAt: new Date().toISOString(),
    earthquakes: quakes.status === 'fulfilled' ? quakes.value : [],
    events: events.status === 'fulfilled' ? events.value : [],
    iss: iss.status === 'fulfilled' ? iss.value : null,
    atmosphere: atmosphere.status === 'fulfilled' ? atmosphere.value : null,
    sources,
  };

  if (snapshotCache.size > 100) {
    const oldest = snapshotCache.keys().next().value;
    if (oldest) snapshotCache.delete(oldest);
  }
  snapshotCache.set(cacheKey, { at: Date.now(), data });
  return data;
}
