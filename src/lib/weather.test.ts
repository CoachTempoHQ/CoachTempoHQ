import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fetchApproxIpLocation,
  geocodeWeatherLocation,
  resolveWeatherTarget,
} from './weather';

describe('weather resolution, ZIP geocoding & general location fallback', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('resolves weather location in order: personal override > coach default > general location > none', () => {
    const coach = { weatherLabel: 'Indianapolis, IN', weatherLat: 39.85, weatherLon: -86.08 };
    const personal = { label: 'Boulder, CO (80302)', lat: 40.015, lon: -105.27 };
    const general = { label: 'Chicago, IL (Approx.)', lat: 41.88, lon: -87.63 };

    expect(resolveWeatherTarget(personal, coach, general)).toEqual({
      source: 'personal',
      location: personal,
    });

    expect(resolveWeatherTarget(null, coach, general)).toEqual({
      source: 'program',
      location: { label: 'Indianapolis, IN', lat: 39.85, lon: -86.08 },
    });

    expect(
      resolveWeatherTarget(null, { weatherLabel: '', weatherLat: null, weatherLon: null }, general)
    ).toEqual({
      source: 'general',
      location: general,
    });

    expect(
      resolveWeatherTarget(null, { weatherLabel: '', weatherLat: null, weatherLon: null }, null)
    ).toEqual({
      source: 'none',
      location: null,
    });
  });

  it('resolves 5-digit US ZIP codes via Zippopotam and city queries via Open-Meteo', async () => {
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('api.zippopotam.us/us/46220')) {
        return new Response(
          JSON.stringify({
            places: [
              {
                'place name': 'Indianapolis',
                'state abbreviation': 'IN',
                latitude: '39.8691',
                longitude: '-86.1419',
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.includes('geocoding-api.open-meteo.com')) {
        return new Response(
          JSON.stringify({
            results: [
              {
                name: 'Boulder',
                admin1: 'Colorado',
                latitude: 40.01499,
                longitude: -105.27055,
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    });

    globalThis.fetch = mockFetch as unknown as typeof fetch;

    const zipRes = await geocodeWeatherLocation('46220');
    expect(zipRes).toEqual({
      label: 'Indianapolis, IN (46220)',
      lat: 39.8691,
      lon: -86.1419,
    });

    const cityRes = await geocodeWeatherLocation('Boulder, CO');
    expect(cityRes).toEqual({
      label: 'Boulder, Colorado',
      lat: 40.015,
      lon: -105.2705,
    });
  });

  it('fetches coarse general location via IP fallback when requested', async () => {
    const mockFetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          city: 'Bloomington',
          region: 'Indiana',
          latitude: '39.1653',
          longitude: '-86.5264',
        }),
        { status: 200 }
      );
    });

    globalThis.fetch = mockFetch as unknown as typeof fetch;
    const approx = await fetchApproxIpLocation();
    expect(approx).toEqual({
      label: 'Bloomington, Indiana (Approx.)',
      lat: 39.17,
      lon: -86.53,
    });
  });
});
