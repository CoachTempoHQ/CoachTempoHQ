import type { WeatherForecastDay } from '../types/domain';

const WEATHER_TTL_MS = 60 * 60 * 1000;
const LEGACY_CACHE_KEY = 'cdh_weather_indy_v1';

interface CachedWeather {
  fetchedAt: number;
  days: Record<string, WeatherForecastDay>;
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

function getWeatherCacheKey(programId: string, lat: number, lon: number): string {
  return `cdh_weather_v2:${programId}:${lat.toFixed(2)},${lon.toFixed(2)}`;
}

export function loadCachedWeather(
  programId = 'cathedral',
  lat: number | null | undefined = 39.8528,
  lon: number | null | undefined = -86.0853
): Record<string, WeatherForecastDay> {
  if (typeof localStorage === 'undefined' || lat == null || lon == null) return {};
  try {
    const raw =
      localStorage.getItem(getWeatherCacheKey(programId, lat, lon)) ??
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
  if (lat == null || lon == null || !Number.isFinite(lat) || !Number.isFinite(lon)) {
    return {};
  }

  const cacheKey = getWeatherCacheKey(programId, lat, lon);
  const existing = loadCachedWeather(programId, lat, lon);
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

  if (typeof fetch === 'undefined' || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return existing;
  }

  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(
      String(lat)
    )}&longitude=${encodeURIComponent(
      String(lon)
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

export async function geocodeWeatherLocation(query: string): Promise<{
  label: string;
  lat: number;
  lon: number;
} | null> {
  const q = query.trim();
  if (!q || typeof fetch === 'undefined') return null;

  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
      q
    )}&count=1&language=en&format=json`;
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
    if (
      !first ||
      typeof first.latitude !== 'number' ||
      typeof first.longitude !== 'number'
    ) {
      return null;
    }
    const labelParts = [first.name, first.admin1 || first.country_code].filter(Boolean);
    return {
      label: labelParts.join(', ') || q,
      lat: Math.round(first.latitude * 10000) / 10000,
      lon: Math.round(first.longitude * 10000) / 10000,
    };
  } catch {
    return null;
  }
}
