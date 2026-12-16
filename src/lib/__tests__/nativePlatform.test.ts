import { describe, expect, it } from 'vitest';
import {
  getGoogleOAuthRedirectUrl,
  handleNativeOAuthCallbackUrl,
  NATIVE_OAUTH_CALLBACK_URL,
} from '../nativePlatform';

describe('nativePlatform', () => {
  it('routes native OAuth callbacks to custom URL scheme and web callbacks to origin + pathname', () => {
    expect(getGoogleOAuthRedirectUrl(true)).toBe(NATIVE_OAUTH_CALLBACK_URL);
    expect(NATIVE_OAUTH_CALLBACK_URL).toBe('com.tempohq.app://auth-callback');
    expect(
      getGoogleOAuthRedirectUrl(false, {
        origin: 'https://tempohq.foundrylift.com',
        pathname: '/',
      })
    ).toBe('https://tempohq.foundrylift.com/');
  });

  it('safely ignores malformed callback URLs', async () => {
    await expect(handleNativeOAuthCallbackUrl('not-a-valid-url')).resolves.toBe(false);
  });
});
