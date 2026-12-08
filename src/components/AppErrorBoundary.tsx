import { Component, type ErrorInfo, type ReactNode } from 'react';

interface AppErrorBoundaryProps {
  children: ReactNode;
}

interface AppErrorBoundaryState {
  error: Error | null;
}

/** Top-level error boundary preventing unexpected runtime exceptions from blanking the screen. */
export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Unhandled app render error:', error, info.componentStack);
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleClearCacheAndReload = async () => {
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
      if ('caches' in window) {
        const keys = await window.caches.keys();
        await Promise.all(keys.map((k) => window.caches.delete(k)));
      }
    } catch {
      // Fall through to reload even if cache cleanup is unavailable.
    }
    window.location.reload();
  };

  render() {
    if (this.state.error) {
      return (
        <div className="min-h-screen flex items-center justify-center p-4 bg-[var(--bg-canvas)] text-[var(--text-primary)]">
          <div className="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6 shadow-xl space-y-4">
            <h1 className="text-base font-extrabold text-[var(--rose)]">
              Something went wrong loading the app
            </h1>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              A new update or unexpected state prevented this screen from rendering cleanly.
            </p>
            <p className="text-xs font-mono bg-[var(--rose-soft)] text-[var(--rose)] p-3 rounded-xl break-words">
              {this.state.error.message || 'Unknown render error'}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={this.handleReload}
                className="flex-1 py-2.5 px-4 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-sm font-semibold"
              >
                Reload App
              </button>
              <button
                type="button"
                onClick={() => void this.handleClearCacheAndReload()}
                className="py-2.5 px-4 rounded-xl border border-[var(--border-subtle)] text-sm font-semibold text-[var(--text-secondary)]"
              >
                Clear Cache &amp; Reload
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
