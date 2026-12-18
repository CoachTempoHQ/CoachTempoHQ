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
});
