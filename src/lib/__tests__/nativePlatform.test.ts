import { describe, expect, it } from 'vitest';
import {
  getGoogleOAuthRedirectUrl,
  getOAuthRedirectUrl,
  handleNativeOAuthCallbackUrl,
  isIosNative,
  NATIVE_OAUTH_CALLBACK_URL,
} from '../nativePlatform';

describe('nativePlatform', () => {
  it('routes native OAuth callbacks to custom URL scheme and web callbacks to origin + pathname', () => {
    expect(getOAuthRedirectUrl(true)).toBe(NATIVE_OAUTH_CALLBACK_URL);
    expect(getGoogleOAuthRedirectUrl(true)).toBe(NATIVE_OAUTH_CALLBACK_URL);
    expect(NATIVE_OAUTH_CALLBACK_URL).toBe('com.tempohq.app://auth-callback');
    expect(
      getOAuthRedirectUrl(false, {
        origin: 'https://tempohq.run',
        pathname: '/',
      })
    ).toBe('https://tempohq.run/');
    expect(isIosNative()).toBe(false);
  });

  it('safely ignores malformed callback URLs', async () => {
    await expect(handleNativeOAuthCallbackUrl('not-a-valid-url')).resolves.toBe(false);
  });

  it('intercepts Garmin OAuth callback URLs without invoking Supabase Auth code exchange', async () => {
    const dispatched: Array<CustomEvent<{ code: string | null; state: string | null; error: string | null }>> = [];
    const originalWindow = (globalThis as { window?: unknown }).window;
    const fakeWindow = {
      dispatchEvent: (event: CustomEvent<{ code: string | null; state: string | null; error: string | null }>) => {
        dispatched.push(event);
        return true;
      },
    };
    (globalThis as { window?: unknown }).window = fakeWindow;
    try {
      const handled = await handleNativeOAuthCallbackUrl(
        'https://coachtempohq.github.io/CoachTempoHQ/?code=abc123&state=tempohq_garmin:xyz789'
      );
      expect(handled).toBe(true);
      expect(dispatched).toHaveLength(1);
      expect(dispatched[0].type).toBe('tempohq:garmin-oauth');
      expect(dispatched[0].detail).toEqual({
        code: 'abc123',
        state: 'tempohq_garmin:xyz789',
        error: null,
      });
    } finally {
      if (originalWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = originalWindow;
      }
    }
  });
});
