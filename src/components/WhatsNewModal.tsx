import { Sparkles, X } from 'lucide-react';
import type { ReleaseEntry } from '../types/domain';
import { PLATFORM_NAME } from '../lib/platform';

interface WhatsNewModalProps {
  release: ReleaseEntry | null;
  onClose: () => void;
}

export function WhatsNewModal({ release, onClose }: WhatsNewModalProps) {
  if (!release) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-[var(--brand-primary)] text-[var(--brand-on-primary)] px-5 py-4 border-b-2 border-[var(--brand-accent)] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-[var(--brand-accent)]" />
            <div>
              <span className="text-[11px] uppercase tracking-wider text-[var(--brand-accent)] font-semibold">
                {PLATFORM_NAME} &bull; What&apos;s New &bull; v{release.version}
              </span>
              <h3 className="text-base font-bold">{release.title}</h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close release notes"
            className="p-1.5 rounded-lg hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-3">
          <p className="text-xs text-[var(--text-muted)]">Released {release.date}</p>
          <ul className="space-y-2 text-sm text-[var(--text-primary)]">
            {release.highlights.map((bullet, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-[var(--brand-accent)] shrink-0" />
                <span>{bullet}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="px-5 pb-5">
          <button
            type="button"
            onClick={onClose}
            className="w-full py-2.5 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] font-semibold text-sm"
          >
            Got It
          </button>
        </div>
      </div>
    </div>
  );
}
