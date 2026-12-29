import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();

function read(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

describe('pre-launch legal, security headers, mobile polish, and store readiness', () => {
  it('configures HSTS and strict CSP on app.tempohq.run headers', () => {
    const headers = read('public/_headers');
    expect(headers).toContain('Strict-Transport-Security: max-age=31536000; includeSubDomains; preload');
    expect(headers).toContain('Content-Security-Policy:');
    for (const origin of [
      'https://*.supabase.co',
      'wss://*.supabase.co',
      'https://api.open-meteo.com',
      'https://geocoding-api.open-meteo.com',
      'https://api.zippopotam.us',
      'https://get.geojs.io',
      'https://js.stripe.com',
      'https://checkout.stripe.com',
      'https://accounts.google.com',
      'https://appleid.apple.com',
      'https://apis.garmin.com',
      'https://connect.garmin.com',
    ]) {
      expect(headers).toContain(origin);
    }
  });

  it('includes operator, 13+ eligibility, and self-service deletion across legal & support docs', () => {
    const privacy = read('public/privacy.html');
    const terms = read('public/terms.html');
    const support = read('public/support.html');
    const worker = read('site-worker/index.js');

    for (const doc of [privacy, terms, support, worker]) {
      expect(doc).toContain('Bebop Solutions LLC');
      expect(doc).toContain('support@tempohq.run');
    }

    expect(terms).toContain('13 years old');
    expect(terms).toContain('State of Indiana');
    expect(worker).toContain('13 years old');
    expect(worker).toContain('State of Indiana');

    expect(support).toContain('Delete Account');
    expect(support).toContain('https://app.tempohq.run');
    expect(worker).toContain('Delete Account');
    expect(worker).toContain('https://app.tempohq.run');

    expect(worker).toContain('Strict-Transport-Security');
    expect(worker).toContain('Content-Security-Policy');
    expect(worker).toContain('X-Frame-Options');
  });

  it('prevents iOS WKWebView form auto-zoom and horizontal overflow', () => {
    const css = read('src/index.css');
    expect(css).toContain('overflow-x: clip;');
    expect(css).toContain('font-size: max(16px, 1em);');
    expect(css).toContain('@supports (-webkit-touch-callout: none)');
  });

  it('targets com.tempohq.app in the Android Play Console workflow without Health Connect', () => {
    const workflow = read('.github/workflows/android-play-console.yml');
    const gradle = read('android/app/build.gradle');
    const manifest = read('android/app/src/main/AndroidManifest.xml');

    expect(workflow).toContain('packageName: com.tempohq.app');
    expect(workflow).toContain('tempohq-release.jks');
    expect(gradle).toContain('androidVersionCode');
    expect(gradle).toContain('androidVersionName');
    expect(manifest).not.toContain('health.READ_');
    expect(manifest).not.toContain('health.WRITE_');
  });

  it('runs iOS TestFlight builds on macos-26-intel to avoid arm64 queue exhaustion', () => {
    const iosWorkflow = read('.github/workflows/ios-testflight.yml');
    expect(iosWorkflow).toContain('runs-on: macos-26-intel');
    expect(iosWorkflow).toContain('iphoneos2[6-9]');
  });
});
