import { describe, expect, it, vi } from 'vitest';
import { signOutSupabaseSession } from './supabase';

describe('signOutSupabaseSession', () => {
  it('resolves cleanly when client is null', async () => {
    await expect(signOutSupabaseSession(null)).resolves.toBeUndefined();
  });

  it('calls signOut once with no args when remote sign-out succeeds', async () => {
    const signOut = vi.fn().mockResolvedValue({ error: null });
    await signOutSupabaseSession({ auth: { signOut } } as never);
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(signOut).toHaveBeenCalledWith();
  });

  it('falls back to local scope when signOut returns an error', async () => {
    const signOut = vi
      .fn()
      .mockResolvedValueOnce({ error: new Error('network error') })
      .mockResolvedValueOnce({ error: null });

    await expect(signOutSupabaseSession({ auth: { signOut } } as never)).resolves.toBeUndefined();
    expect(signOut).toHaveBeenCalledTimes(2);
    expect(signOut).toHaveBeenNthCalledWith(1);
    expect(signOut).toHaveBeenNthCalledWith(2, { scope: 'local' });
  });

  it('falls back to local scope and swallows errors when signOut rejects', async () => {
    const signOut = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValueOnce(new Error('local storage error'));

    await expect(signOutSupabaseSession({ auth: { signOut } } as never)).resolves.toBeUndefined();
    expect(signOut).toHaveBeenCalledTimes(2);
    expect(signOut).toHaveBeenNthCalledWith(1);
    expect(signOut).toHaveBeenNthCalledWith(2, { scope: 'local' });
  });
});
