import type {
  TeamSettings,
  WeatherForecastDay,
  WeatherLocationPreference,
} from '../types/domain';

const WEATHER_TTL_MS = 60 * 60 * 1000;
const APPROX_LOC_TTL_MS = 24 * 60 * 60 * 1000;
const LEGACY_CACHE_KEY = 'cdh_weather_indy_v1';
const APPROX_LOC_CACHE_KEY = 'cdh_approx_ip_loc_v1';

export type WeatherTargetSource = 'personal' | 'program' | 'general' | 'none';

export interface ResolvedWeatherTarget {
  source: WeatherTargetSource;
  location: WeatherLocationPreference | null;
}

interface CachedWeather {
  fetchedAt: number;
  days: Record<string, WeatherForecastDay>;
}

interface CachedApproxLocation {
  fetchedAt: number;
  location: WeatherLocationPreference;
}

function wmoCodeSummary(code: number): string {
  if (code === 0) return 'Clear';
  if (code <= 3) return 'Partly Cloudy';
  if (code <= 48) return 'Fog / Mist';
  if (code <= 57) return 'Drizzle';
  if (code <= 67) return 'Rain';
  if (code <= 77) return 'Snow';
  if (code <= 82) return 'Showers';
  if (code <= 86) return 'Snow Showers';
  return 'Storms';
}

function isValidCoord(lat: unknown, lon: unknown): boolean {
  return (
    typeof lat === 'number' &&
    typeof lon === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180
  );
}

export function sanitizeWeatherLocation(
  raw: Partial<WeatherLocationPreference> | null | undefined
): WeatherLocationPreference | null {
  if (!raw || typeof raw !== 'object') return null;
  if (!isValidCoord(raw.lat, raw.lon)) return null;
  const label =
    typeof raw.label === 'string' && raw.label.trim()
      ? raw.label.trim()
      : 'Custom Location';
  return {
    label,
    lat: Math.round((raw.lat as number) * 10000) / 10000,
    lon: Math.round((raw.lon as number) * 10000) / 10000,
  };
}

export function resolveWeatherTarget(
  userOverride: WeatherLocationPreference | null | undefined,
  teamSettings: Pick<TeamSettings, 'weatherLabel' | 'weatherLat' | 'weatherLon'>,
  approxLocation: WeatherLocationPreference | null | undefined
): ResolvedWeatherTarget {
  const cleanUser = sanitizeWeatherLocation(userOverride);
  if (cleanUser) {
    return { source: 'personal', location: cleanUser };
  }

  if (isValidCoord(teamSettings.weatherLat, teamSettings.weatherLon)) {
    return {
      source: 'program',
      location: {
        label: teamSettings.weatherLabel?.trim() || 'Program Location',
        lat: Math.round((teamSettings.weatherLat as number) * 10000) / 10000,
        lon: Math.round((teamSettings.weatherLon as number) * 10000) / 10000,
      },
    };
  }

  const cleanApprox = sanitizeWeatherLocation(approxLocation);
  if (cleanApprox) {
    return { source: 'general', location: cleanApprox };
  }

  return { source: 'none', location: null };
}

function getWeatherCacheKey(programId: string, lat: number, lon: number): string {
  return `cdh_weather_v2:${programId}:${lat.toFixed(2)},${lon.toFixed(2)}`;
}

export function loadCachedWeather(
  programId = 'cathedral',
  lat: number | null | undefined = 39.8528,
  lon: number | null | undefined = -86.0853
): Record<string, WeatherForecastDay> {
  if (typeof localStorage === 'undefined' || !isValidCoord(lat, lon)) return {};
  try {
    const raw =
      localStorage.getItem(getWeatherCacheKey(programId, lat as number, lon as number)) ??
      (programId === 'cathedral' ? localStorage.getItem(LEGACY_CACHE_KEY) : null);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as CachedWeather;
    return parsed?.days ?? {};
  } catch {
    return {};
  }
}

export async function fetchProgramWeather(
  lat: number | null | undefined,
  lon: number | null | undefined,
  programId = 'cathedral'
): Promise<Record<string, WeatherForecastDay>> {
  if (!isValidCoord(lat, lon)) {
    return {};
  }

  const numLat = lat as number;
  const numLon = lon as number;
  const cacheKey = getWeatherCacheKey(programId, numLat, numLon);
  const existing = loadCachedWeather(programId, numLat, numLon);
  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(cacheKey);
      if (raw) {
        const parsed = JSON.parse(raw) as CachedWeather;
        if (parsed?.fetchedAt && Date.now() - parsed.fetchedAt < WEATHER_TTL_MS) {
          return parsed.days;
        }
      }
    } catch {
      // ignore cache parse errors
    }
  }

  if (typeof fetch === 'undefined' || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
    return existing;
  }

  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(
      String(numLat)
    )}&longitude=${encodeURIComponent(
      String(numLon)
    )}&daily=temperature_2m_max,precipitation_probability_max,weather_code&temperature_unit=fahrenheit&timezone=auto&forecast_days=10`;
    const res = await fetch(url);
    if (!res.ok) return existing;

    const json = (await res.json()) as {
      daily?: {
        time?: string[];
        temperature_2m_max?: number[];
        precipitation_probability_max?: number[];
        weather_code?: number[];
      };
    };

    const times = json.daily?.time ?? [];
    const temps = json.daily?.temperature_2m_max ?? [];
    const precips = json.daily?.precipitation_probability_max ?? [];
    const codes = json.daily?.weather_code ?? [];

    const map: Record<string, WeatherForecastDay> = {};
    for (let i = 0; i < times.length; i++) {
      const date = times[i];
      const tempF = Math.round(Number(temps[i] ?? 0));
      const precipProb = Math.round(Number(precips[i] ?? 0));
      const weatherCode = Number(codes[i] ?? 0);
      map[date] = {
        date,
        tempF,
        precipProb,
        weatherCode,
        summary: wmoCodeSummary(weatherCode),
      };
    }

    if (typeof localStorage !== 'undefined') {
      const payload: CachedWeather = { fetchedAt: Date.now(), days: map };
      localStorage.setItem(cacheKey, JSON.stringify(payload));
    }
    return map;
  } catch {
    return existing;
  }
}

export async function geocodeWeatherLocation(
  query: string
): Promise<WeatherLocationPreference | null> {
  const q = query.trim();
  if (!q || typeof fetch === 'undefined') return null;

  // Dedicated US 5-digit ZIP lookup first for crisp city/state resolution
  if (/^\d{5}$/.test(q)) {
    try {
      const zipRes = await fetch(`https://api.zippopotam.us/us/${q}`);
      if (zipRes.ok) {
        const zipJson = (await zipRes.json()) as {
          places?: Array<{
            'place name'?: string;
            'state abbreviation'?: string;
            latitude?: string;
            longitude?: string;
          }>;
        };
        const p = zipJson.places?.[0];
        const lat = p?.latitude != null ? Number(p.latitude) : NaN;
        const lon = p?.longitude != null ? Number(p.longitude) : NaN;
        if (isValidCoord(lat, lon)) {
          const cityState = [p?.['place name'], p?.['state abbreviation']]
            .filter(Boolean)
            .join(', ');
          return {
            label: cityState ? `${cityState} (${q})` : `ZIP ${q}`,
            lat: Math.round(lat * 10000) / 10000,
            lon: Math.round(lon * 10000) / 10000,
          };
        }
      }
    } catch {
      // fall through to Open-Meteo geocoder
    }
  }

  try {
    const isUsZip = /^\d{5}$/.test(q);
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
      q
    )}&count=1&language=en&format=json${isUsZip ? '&countryCode=US' : ''}`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const json = (await res.json()) as {
      results?: Array<{
        name?: string;
        admin1?: string;
        country_code?: string;
        latitude?: number;
        longitude?: number;
      }>;
    };
    const first = json.results?.[0];
    if (!first || !isValidCoord(first.latitude, first.longitude)) {
      return null;
    }
    const labelParts = [first.name, first.admin1 || first.country_code].filter(Boolean);
    return {
      label: labelParts.join(', ') || q,
      lat: Math.round((first.latitude as number) * 10000) / 10000,
      lon: Math.round((first.longitude as number) * 10000) / 10000,
    };
  } catch {
    return null;
  }
}

export async function fetchApproxIpLocation(): Promise<WeatherLocationPreference | null> {
  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(APPROX_LOC_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as CachedApproxLocation;
        const clean = sanitizeWeatherLocation(parsed?.location);
        if (clean && parsed?.fetchedAt && Date.now() - parsed.fetchedAt < APPROX_LOC_TTL_MS) {
          return clean;
        }
      }
    } catch {
      // ignore storage errors
    }
  }

  if (typeof fetch === 'undefined' || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
    return null;
  }

  try {
    const res = await fetch('https://get.geojs.io/v1/ip/geo.json');
    if (!res.ok) return null;
    const json = (await res.json()) as {
      city?: string;
      region?: string;
      country_code?: string;
      latitude?: string | number;
      longitude?: string | number;
    };
    const lat = json.latitude != null ? Number(json.latitude) : NaN;
    const lon = json.longitude != null ? Number(json.longitude) : NaN;
    if (!isValidCoord(lat, lon)) return null;

    const labelParts = [json.city, json.region || json.country_code].filter(Boolean);
    const location: WeatherLocationPreference = {
      label: labelParts.length > 0 ? `${labelParts.join(', ')} (Approx.)` : 'General Area',
      lat: Math.round(lat * 100) / 100,
      lon: Math.round(lon * 100) / 100,
    };
    if (typeof localStorage !== 'undefined') {
      const payload: CachedApproxLocation = { fetchedAt: Date.now(), location };
      localStorage.setItem(APPROX_LOC_CACHE_KEY, JSON.stringify(payload));
    }
    return location;
  } catch {
    return null;
  }
}

export async function detectGeneralLocation(): Promise<WeatherLocationPreference | null> {
  if (typeof navigator !== 'undefined' && 'geolocation' in navigator) {
    const geoLoc = await new Promise<WeatherLocationPreference | null>((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = Math.round(pos.coords.latitude * 100) / 100;
          const lon = Math.round(pos.coords.longitude * 100) / 100;
          if (!isValidCoord(lat, lon)) {
            resolve(null);
            return;
          }
          resolve({ label: 'Current General Area', lat, lon });
        },
        () => resolve(null),
        { enableHighAccuracy: false, timeout: 6000, maximumAge: 600000 }
      );
    });
    if (geoLoc) {
      // Enhance generic label with city/region if IP geolocation matches the same ~30km box
      const ipLoc = await fetchApproxIpLocation();
      if (
        ipLoc &&
        Math.abs(ipLoc.lat - geoLoc.lat) <= 0.35 &&
        Math.abs(ipLoc.lon - geoLoc.lon) <= 0.35
      ) {
        return {
          label: ipLoc.label.replace(/\s*\(Approx\.\)$/, ''),
          lat: geoLoc.lat,
          lon: geoLoc.lon,
        };
      }
      return geoLoc;
    }
  }

  return fetchApproxIpLocation();
}
