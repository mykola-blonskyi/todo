import type { JWT } from 'next-auth/jwt';
import { DEMO_IDENTITY_SUB } from '@shared/lib/demo';

declare module 'next-auth/jwt' {
  interface JWT {
    userId?: string;
    // Epoch ms of the real sign-in that issued this session. The backend
    // refuses a session older than its account's deletion (Rule 31).
    signedInAt?: number;
  }
}

// Split out from auth.ts so it's testable without triggering NextAuth()'s own
// module-scope initialization, which vitest's jsdom environment can't resolve.
// Must read `profile.sub`, never `user.id` - see auth.ts and ADR-016.
export function jwtCallback({
  token,
  profile,
  account,
}: {
  token: JWT;
  profile?: Record<string, unknown>;
  account?: { provider: string } | null;
}): JWT {
  if (account?.provider === 'demo') {
    token.userId = DEMO_IDENTITY_SUB;
  } else if (profile?.sub) {
    token.userId = profile.sub as string;
  }
  if (profile || account?.provider === 'demo') {
    token.signedInAt = Date.now();
  }
  return token;
}
