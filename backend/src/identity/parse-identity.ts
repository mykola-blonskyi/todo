import type { Request } from 'express';
import { Identity } from './identity.types';
import { DEMO_EMAIL, DEMO_IDENTITY_SUB, demoEnabled } from './demo-identity';

// Shared by IdentityGuard and the currentUser DataLoader (src/graphql/loaders.ts)
// - both need to parse the same trusted headers, but the loader can't depend on
// the guard having already run (see loaders.ts for why). Returns null instead of
// throwing so each caller picks its own error.
//
// The demo identity is the server's own (Rule 32): its email and name are
// fixed here, it is refused while the demo is off, and no other identity may
// carry its address.
export function parseIdentity(req: Request): Identity | null {
  const identitySub = req.headers['x-user-id'];
  const rawEmail = req.headers['x-user-email'];
  const email = typeof rawEmail === 'string' ? normalizeEmail(rawEmail) : '';

  if (typeof identitySub !== 'string' || !identitySub || !email) {
    return null;
  }
  if (identitySub === DEMO_IDENTITY_SUB) {
    return demoEnabled()
      ? { identitySub, email: DEMO_EMAIL, name: 'Demo' }
      : null;
  }
  if (email === DEMO_EMAIL) {
    return null;
  }

  return {
    identitySub,
    email,
    name: decodeHeader(req.headers['x-user-name']),
    image: decodeHeader(req.headers['x-user-image']),
    signedInAt: parseTime(req.headers['x-user-signed-in-at']),
  };
}

// Epoch milliseconds, as the frontend stamps them on its session at sign-in.
function parseTime(value: string | string[] | undefined) {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) {
    return undefined;
  }
  return new Date(Number(value));
}

// A header value may only carry latin-1, so the frontend percent-encodes these
// two - a name like "Микола" cannot be sent raw.
function decodeHeader(value: string | string[] | undefined) {
  if (typeof value !== 'string' || !value) {
    return undefined;
  }
  try {
    return decodeURIComponent(value);
  } catch {
    return undefined;
  }
}

// The one form an address is stored and compared in (the users table's CHECK
// constraint enforces it), so `Bob@Example.com` and `bob@example.com` are one
// person.
export function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}
