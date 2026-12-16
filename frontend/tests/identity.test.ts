import { describe, expect, it, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { getToken } from 'next-auth/jwt';

vi.mock('next-auth/jwt', () => ({
  getToken: vi.fn(),
}));

process.env.AUTH_SECRET = 'test-secret';

const { getIdentity } = await import('@/shared/lib/identity');
const getTokenMock = vi.mocked(getToken);

describe('getIdentity', () => {
  beforeEach(() => {
    getTokenMock.mockReset();
  });

  it('returns the identity from a valid token', async () => {
    getTokenMock.mockResolvedValue({
      userId: 'login-user-1',
      email: 'user@example.com',
    });

    const identity = await getIdentity(
      new NextRequest('http://localhost:3000/'),
    );

    expect(identity).toEqual({
      userId: 'login-user-1',
      email: 'user@example.com',
    });
  });

  it('returns null when there is no token', async () => {
    getTokenMock.mockResolvedValue(null);

    expect(
      await getIdentity(new NextRequest('http://localhost:3000/')),
    ).toBeNull();
  });

  it('returns null when the token is missing userId or email', async () => {
    getTokenMock.mockResolvedValue({ userId: 'login-user-1' });

    expect(
      await getIdentity(new NextRequest('http://localhost:3000/')),
    ).toBeNull();
  });

  it('ends a demo session once the demo is turned off', async () => {
    getTokenMock.mockResolvedValue({
      userId: 'todolist-demo',
      email: 'demo@todolist.invalid',
    });
    const request = new NextRequest('http://localhost:3000/');

    process.env.DEMO_ENABLED = 'true';
    expect(await getIdentity(request)).toMatchObject({
      userId: 'todolist-demo',
    });
    delete process.env.DEMO_ENABLED;
    expect(await getIdentity(request)).toBeNull();
  });

  it('ends a session 24 hours after its sign-in, however often it was re-issued', async () => {
    const day = 24 * 60 * 60 * 1000;
    const request = new NextRequest('http://localhost:3000/');
    const token = { userId: 'login-user-1', email: 'user@example.com' };

    getTokenMock.mockResolvedValue({
      ...token,
      signedInAt: Date.now() - day - 1,
    });
    expect(await getIdentity(request)).toBeNull();

    getTokenMock.mockResolvedValue({
      ...token,
      signedInAt: Date.now() - day + 60_000,
    });
    expect(await getIdentity(request)).not.toBeNull();
  });
});
