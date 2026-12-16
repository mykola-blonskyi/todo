import { describe, expect, it, vi } from 'vitest';
import { jwtCallback } from '@features/auth/lib/jwt-callback';

// Regression test for a live-reproduced bug (ADR-016): without an adapter,
// Auth.js assigns `user.id` a fresh random value on every sign-in, so only
// `profile.sub` is stable. These deliberately pass no `user` at all, so they
// fail loudly if this is ever "simplified" back to reading `user.id`.
describe('jwtCallback', () => {
  it('reads the stable id from profile.sub, not from user.id', () => {
    const token = { name: 'Mykola', email: 'a@example.com' };

    const result = jwtCallback({
      token,
      profile: { sub: 'stable-login-sub', email: 'a@example.com' },
    });

    expect(result.userId).toBe('stable-login-sub');
  });

  it('leaves token.userId untouched when profile is absent (token refresh, not initial sign-in)', () => {
    const token = { userId: 'already-set', name: 'Mykola' };

    const result = jwtCallback({ token, profile: undefined });

    expect(result.userId).toBe('already-set');
  });

  it('does nothing when profile has no sub claim', () => {
    const token = { name: 'Mykola' };

    const result = jwtCallback({ token, profile: { email: 'a@example.com' } });

    expect(result.userId).toBeUndefined();
  });

  it('gives a demo sign-in the demo identity, whatever the provider returned', () => {
    const result = jwtCallback({
      token: { email: 'demo@todolist.invalid' },
      account: { provider: 'demo' },
    });

    expect(result.userId).toBe('todolist-demo');
    expect(result.signedInAt).toBeGreaterThan(0);
  });

  it('stamps signedInAt on a real sign-in', () => {
    vi.useFakeTimers({ now: 1_700_000_000_000 });

    const result = jwtCallback({
      token: {},
      profile: { sub: 'stable-login-sub' },
    });

    expect(result.signedInAt).toBe(1_700_000_000_000);
    vi.useRealTimers();
  });

  it('keeps the original signedInAt on every later call', () => {
    const token = { userId: 'already-set', signedInAt: 123 };

    const result = jwtCallback({ token, profile: undefined });

    expect(result.signedInAt).toBe(123);
  });
});
