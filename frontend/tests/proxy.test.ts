import { describe, expect, it, vi, beforeEach } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import { getToken } from 'next-auth/jwt';
import { LOCALE_COOKIE, locales } from '@shared/lib/i18n/config';

const intlMiddlewareMock = vi.fn<(request: NextRequest) => NextResponse>(() =>
  NextResponse.next(),
);

vi.mock('next-intl/middleware', () => ({
  default: () => intlMiddlewareMock,
}));

vi.mock('next-auth/jwt', () => ({
  getToken: vi.fn(),
}));

vi.mock('@shared/lib/graphql-client', () => ({
  graphqlFetch: vi.fn(),
}));

process.env.APP_URL = 'http://localhost:3000';
process.env.AUTH_SECRET = 'test-secret';

const { default: proxy } = await import('@/proxy');

const getTokenMock = vi.mocked(getToken);
const { graphqlFetch } = await import('@shared/lib/graphql-client');
const graphqlFetchMock = vi.mocked(graphqlFetch);

describe('proxy middleware', () => {
  beforeEach(() => {
    intlMiddlewareMock.mockClear();
    getTokenMock.mockReset();
    graphqlFetchMock.mockReset();
  });

  // Ordering regression (TODO-48): rebuilding a response after next-intl ran
  // dropped the locale header it sets internally, so every non-default-locale
  // URL rendered in English.
  it('passes the request to next-intl without stamping identity headers on it', async () => {
    getTokenMock.mockResolvedValue({
      userId: 'login-user-1',
      email: 'user@example.com',
    });

    await proxy(new NextRequest('http://localhost:3000/uk'));

    expect(intlMiddlewareMock).toHaveBeenCalledTimes(1);
    const forwardedRequest = intlMiddlewareMock.mock.calls[0][0];
    expect(forwardedRequest.headers.get('x-user-id')).toBeNull();
    expect(forwardedRequest.headers.get('x-user-email')).toBeNull();
  });

  it('redirects a sessionless request to login even when it carries identity headers', async () => {
    getTokenMock.mockResolvedValue(null);
    const request = new NextRequest('http://localhost:3000/en/settings', {
      headers: {
        'x-user-id': 'attacker-made-up',
        'x-user-email': 'victim@example.com',
      },
    });

    const response = await proxy(request);

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toContain('/en/login');
    expect(intlMiddlewareMock).not.toHaveBeenCalled();
  });

  it('gates a page path containing a dot', async () => {
    getTokenMock.mockResolvedValue(null);

    const response = await proxy(
      new NextRequest('http://localhost:3000/en/lists/foo.bar'),
    );

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toContain('/en/login');
  });

  it('ignores a NEXT_LOCALE cookie that is not a real locale', async () => {
    getTokenMock.mockResolvedValue(null);
    const request = new NextRequest('http://localhost:3000/settings');
    request.cookies.set(LOCALE_COOKIE, '/evil.com');

    const response = await proxy(request);

    const location = new URL(response.headers.get('location')!);
    expect(location.host).toBe('localhost:3000');
    expect(location.pathname).toBe('/en/login');
  });

  it('skips a static file path that carries no locale prefix', async () => {
    getTokenMock.mockResolvedValue(null);

    const response = await proxy(
      new NextRequest('http://localhost:3000/sw.js'),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('location')).toBeNull();
    expect(intlMiddlewareMock).not.toHaveBeenCalled();
  });

  it('injects the stored locale cookie for a signed-in user with no prefix and no cookie', async () => {
    getTokenMock.mockResolvedValue({
      userId: 'login-user-1',
      email: 'user@example.com',
    });
    graphqlFetchMock.mockResolvedValue({ me: { locale: 'uk' } });
    const request = new NextRequest('http://localhost:3000/lists/42');

    await proxy(request);

    const forwardedRequest = intlMiddlewareMock.mock.calls[0][0];
    expect(forwardedRequest.cookies.get(LOCALE_COOKIE)?.value).toBe('uk');
  });

  it('does not fetch the stored locale when the path already carries a locale prefix', async () => {
    getTokenMock.mockResolvedValue({
      userId: 'login-user-1',
      email: 'user@example.com',
    });
    const request = new NextRequest('http://localhost:3000/es/lists/42');

    await proxy(request);

    expect(graphqlFetchMock).not.toHaveBeenCalled();
  });

  it('does not fetch the stored locale when a NEXT_LOCALE cookie is already present', async () => {
    getTokenMock.mockResolvedValue({
      userId: 'login-user-1',
      email: 'user@example.com',
    });
    const request = new NextRequest('http://localhost:3000/lists/42', {
      headers: { cookie: 'NEXT_LOCALE=es' },
    });

    await proxy(request);

    expect(graphqlFetchMock).not.toHaveBeenCalled();
  });

  it('still hands off to next-intl when the locale fetch rejects', async () => {
    getTokenMock.mockResolvedValue({
      userId: 'login-user-1',
      email: 'user@example.com',
    });
    graphqlFetchMock.mockRejectedValue(new Error('backend unreachable'));
    const request = new NextRequest('http://localhost:3000/lists/42');

    await proxy(request);

    expect(intlMiddlewareMock).toHaveBeenCalledTimes(1);
  });

  it('ignores an unrecognised locale value from the backend', async () => {
    getTokenMock.mockResolvedValue({
      userId: 'login-user-1',
      email: 'user@example.com',
    });
    graphqlFetchMock.mockResolvedValue({ me: { locale: 'xx-not-a-locale' } });
    const request = new NextRequest('http://localhost:3000/lists/42');

    await proxy(request);

    const forwardedRequest = intlMiddlewareMock.mock.calls[0][0];
    expect(forwardedRequest.cookies.has(LOCALE_COOKIE)).toBe(false);
  });

  it('redirects to the sign-in page, preserving the exact deep path as callbackUrl, when there is no valid token', async () => {
    getTokenMock.mockResolvedValue(null);
    const request = new NextRequest('http://localhost:3000/uk/lists/42', {
      headers: { cookie: 'NEXT_LOCALE=uk' },
    });

    const response = await proxy(request);

    expect(response?.status).toBe(307);
    const location = new URL(response!.headers.get('location')!);
    expect(location.pathname).toBe('/uk/login');
    expect(location.searchParams.get('callbackUrl')).toBe(
      'http://localhost:3000/uk/lists/42',
    );
    expect(intlMiddlewareMock).not.toHaveBeenCalled();
  });

  // On a genuinely first visit there is no NEXT_LOCALE cookie yet, so deriving
  // the redirect locale from the cookie alone sent /uk/... to /en/login.
  it('takes the redirect locale from the path when no NEXT_LOCALE cookie is set', async () => {
    getTokenMock.mockResolvedValue(null);
    const request = new NextRequest('http://localhost:3000/uk/lists/42');

    const response = await proxy(request);

    const location = new URL(response!.headers.get('location')!);
    expect(location.pathname).toBe('/uk/login');
    expect(location.searchParams.get('callbackUrl')).toBe(
      'http://localhost:3000/uk/lists/42',
    );
  });

  it('falls back to the NEXT_LOCALE cookie when the path carries no locale', async () => {
    getTokenMock.mockResolvedValue(null);
    const request = new NextRequest('http://localhost:3000/lists/42', {
      headers: { cookie: 'NEXT_LOCALE=es' },
    });

    const response = await proxy(request);

    expect(new URL(response!.headers.get('location')!).pathname).toBe(
      '/es/login',
    );
  });

  it('never gates the sign-in page itself, to avoid a redirect loop', async () => {
    getTokenMock.mockResolvedValue(null);
    const request = new NextRequest('http://localhost:3000/uk/login');

    await proxy(request);

    expect(intlMiddlewareMock).toHaveBeenCalledTimes(1);
  });

  // Google's OAuth verification needs the home page and the Privacy Policy
  // to load logged out (ADR-019); Terms rides along.
  it.each([
    '/',
    '/en',
    '/uk/',
    ...locales.flatMap((locale) => [`/${locale}/privacy`, `/${locale}/terms`]),
    '/privacy',
    '/terms',
  ])('lets a signed-out visitor load %s', async (path) => {
    getTokenMock.mockResolvedValue(null);

    const response = await proxy(
      new NextRequest(`http://localhost:3000${path}`),
    );

    expect(response.headers.get('location')).toBeNull();
    expect(intlMiddlewareMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    '/en/lists',
    '/en/settings',
    '/en/templates',
    '/en/categories',
    '/en/terms/extra',
    '/en/privacy.json',
    '/en/home',
    '/settings',
  ])('still gates %s', async (path) => {
    getTokenMock.mockResolvedValue(null);

    const response = await proxy(
      new NextRequest(`http://localhost:3000${path}`),
    );

    expect(response.status).toBe(307);
    expect(new URL(response.headers.get('location')!).pathname).toMatch(
      /^\/[a-z]{2}\/login$/,
    );
    expect(intlMiddlewareMock).not.toHaveBeenCalled();
  });

  it('sends a signed-out deep link to sign-in with its exact callbackUrl', async () => {
    getTokenMock.mockResolvedValue(null);

    const response = await proxy(
      new NextRequest('http://0.0.0.0:3000/uk/lists/42?from=mail'),
    );

    const location = new URL(response.headers.get('location')!);
    expect(location.origin + location.pathname).toBe(
      'http://localhost:3000/uk/login',
    );
    expect(location.searchParams.get('callbackUrl')).toBe(
      'http://localhost:3000/uk/lists/42?from=mail',
    );
  });

  it('hands a signed-in visitor at the home page to the app, not to sign-in', async () => {
    getTokenMock.mockResolvedValue({
      userId: 'login-user-1',
      email: 'user@example.com',
    });

    const response = await proxy(new NextRequest('http://localhost:3000/en'));

    expect(response.headers.get('location')).toBeNull();
    expect(intlMiddlewareMock).toHaveBeenCalledTimes(1);
  });
});
