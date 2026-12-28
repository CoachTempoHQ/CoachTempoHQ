import { Capacitor } from '@capacitor/core';
import { getSupabaseClient } from './supabase';

export const NATIVE_OAUTH_CALLBACK_URL = 'com.tempohq.app://auth-callback';

export function isNativePlatform(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function getNativePlatform(): 'ios' | 'android' | 'web' {
  try {
    const p = Capacitor.getPlatform();
    if (p === 'ios' || p === 'android') return p;
    return 'web';
  } catch {
    return 'web';
  }
}

export function isIosNative(): boolean {
  return isNativePlatform() && getNativePlatform() === 'ios';
}

export function getOAuthRedirectUrl(
  native = isNativePlatform(),
  loc?: { origin: string; pathname: string }
): string {
  if (native) return NATIVE_OAUTH_CALLBACK_URL;
  const resolved =
    loc ??
    (typeof window !== 'undefined'
      ? window.location
      : { origin: 'https://app.tempohq.run', pathname: '/' });
  return `${resolved.origin}${resolved.pathname}`;
}

export function getGoogleOAuthRedirectUrl(
  native = isNativePlatform(),
  loc?: { origin: string; pathname: string }
): string {
  return getOAuthRedirectUrl(native, loc);
}

export async function openExternalAuthUrl(url: string): Promise<void> {
  if (!isNativePlatform()) {
    window.location.assign(url);
    return;
  }
  const { Browser } = await import('@capacitor/browser');
  await Browser.open({ url, presentationStyle: 'popover' });
}

export async function closeExternalAuthBrowser(): Promise<void> {
  if (!isNativePlatform()) return;
  try {
    const { Browser } = await import('@capacitor/browser');
    await Browser.close();
  } catch {
    // Browser overlay already dismissed
  }
}

export function registerNativeDeepLinkHandler(onUrl: (url: string) => void): () => void {
  if (!isNativePlatform()) return () => {};
  let removed = false;
  let handlePromise: Promise<{ remove: () => Promise<void> }> | null = null;

  import('@capacitor/app')
    .then(({ App }) => {
      if (removed) return;
      handlePromise = App.addListener('appUrlOpen', (event) => {
        if (event?.url) onUrl(event.url);
      });
    })
    .catch(() => {});

  return () => {
    removed = true;
    handlePromise?.then((h) => h.remove()).catch(() => {});
  };
}

export async function handleNativeOAuthCallbackUrl(incomingUrl: string): Promise<boolean> {
  let parsed: URL;
  try {
    parsed = new URL(incomingUrl);
  } catch {
    return false;
  }

  const state = parsed.searchParams.get('state');
  if (state?.startsWith('tempohq_garmin:')) {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('tempohq:garmin-oauth', {
          detail: {
            code: parsed.searchParams.get('code'),
            state,
            error: parsed.searchParams.get('error'),
          },
        })
      );
    }
    void closeExternalAuthBrowser();
    return true;
  }

  const sb = getSupabaseClient();
  if (!sb) return false;

  const code = parsed.searchParams.get('code');
  if (code) {
    await sb.auth.exchangeCodeForSession(code);
    void closeExternalAuthBrowser();
    return true;
  }

  if (parsed.hash) {
    const hashParams = new URLSearchParams(parsed.hash.replace(/^#/, ''));
    const accessToken = hashParams.get('access_token');
    const refreshToken = hashParams.get('refresh_token');
    if (accessToken && refreshToken) {
      await sb.auth.setSession({
        access_token: accessToken,
        refresh_token: refreshToken,
      });
      void closeExternalAuthBrowser();
      return true;
    }
  }

  return false;
}
