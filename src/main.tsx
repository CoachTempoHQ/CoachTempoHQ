import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import {
  handleNativeOAuthCallbackUrl,
  registerNativeDeepLinkHandler,
} from './lib/nativePlatform';
import { initPwaServiceWorker } from './lib/pwa';
import App from './App.tsx';
import './index.css';

// Recover cleanly once if a stale hashed lazy chunk fails to load right after a deploy.
window.addEventListener('vite:preloadError', (event) => {
  const key = 'cdh:preload-reloaded';
  if (!sessionStorage.getItem(key)) {
    sessionStorage.setItem(key, '1');
    event.preventDefault();
    window.location.reload();
  }
});

initPwaServiceWorker();
registerNativeDeepLinkHandler((url) => {
  void handleNativeOAuthCallbackUrl(url);
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </StrictMode>
);
