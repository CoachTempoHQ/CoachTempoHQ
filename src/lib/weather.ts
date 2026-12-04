import type { WeatherForecastDay } from '../types/domain';

const WEATHER_CACHE_KEY = 'cdh_weather_indy_v1';
const WEATHER_TTL_MS = 60 * 60 * 1000;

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

export function loadCachedWeather(): Record<string, WeatherForecastDay> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(WEATHER_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as CachedWeather;
    return parsed?.days ?? {};
  } catch {
    return {};
  }
}

export async function fetchCathedralWeather(): Promise<Record<string, WeatherForecastDay>> {
  const existing = loadCachedWeather();
  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(WEATHER_CACHE_KEY);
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
    // Cathedral High School (Indianapolis, IN) 7-day daily forecast
    const url =
      'https://api.open-meteo.com/v1/forecast?latitude=39.8528&longitude=-86.0853&daily=temperature_2m_max,precipitation_probability_max,weather_code&temperature_unit=fahrenheit&timezone=America%2FIndiana%2FIndianapolis&forecast_days=10';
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
      localStorage.setItem(WEATHER_CACHE_KEY, JSON.stringify(payload));
    }
    return map;
  } catch {
    return existing;
  }
}
