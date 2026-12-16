import type { NextRequest } from 'next/server';
import { getToken } from 'next-auth/jwt';
import {
  SESSION_COOKIE_NAME,
  SESSION_COOKIE_SECURE,
  SESSION_MAX_AGE_S,
} from '@features/auth/lib/session-cookie';
import type { Locale } from './i18n/config';
import { DEMO_IDENTITY_SUB, demoEnabled } from './demo';

export interface Identity {
  userId: string;
  email: string;
  name?: string;
  image?: string;
  signedInAt?: number;
}

const AUTH_SECRET = process.env.AUTH_SECRET!;

// "This app's own sign-in page, for this locale" - shared by proxy.ts and the
// /api/google/calendar/connect route.
export function signInUrl(locale: Locale): URL {
  return new URL(`/${locale}/login`, process.env.APP_URL!);
}

export async function identityFromRequestLike(
  req: NextRequest | { headers: Headers },
): Promise<Identity | null> {
  const token = await getToken({
    req,
    secret: AUTH_SECRET,
    cookieName: SESSION_COOKIE_NAME,
    secureCookie: SESSION_COOKIE_SECURE,
  });

  if (!token?.userId || !token.email) {
    return null;
  }
  // A demo session outlives the setting by up to a day; it ends with it.
  if (token.userId === DEMO_IDENTITY_SUB && !demoEnabled()) {
    return null;
  }
  if (
    typeof token.signedInAt === 'number' &&
    Date.now() - token.signedInAt > SESSION_MAX_AGE_S * 1000
  ) {
    return null;
  }

  return {
    userId: token.userId,
    email: token.email,
    name: typeof token.name === 'string' ? token.name : undefined,
    image: typeof token.picture === 'string' ? token.picture : undefined,
    signedInAt:
      typeof token.signedInAt === 'number' ? token.signedInAt : undefined,
  };
}

// Shared by proxy.ts (page requests) and the /api/google/calendar routes,
// which proxy() skips by path. A valid token already
// implies authorization - login only issues one to a user it does not block,
// with a `todolist` client_members grant (docs/decisions.md ADR-016, ADR-019) -
// so there's no separate allow/deny call the way resolveIdentity() used to make.
export function getIdentity(request: NextRequest): Promise<Identity | null> {
  return identityFromRequestLike(request);
}
