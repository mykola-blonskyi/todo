import { SetMetadata } from '@nestjs/common';

// The shared demo account (business-rules.md Rule 32). login only issues UUID
// subs and `.invalid` is no real address (RFC 2606), so neither can collide
// with a real account. frontend/src/shared/lib/demo.ts holds the same pair.
export const DEMO_IDENTITY_SUB = 'todolist-demo';
export const DEMO_EMAIL = 'demo@todolist.invalid';

// Off unless set: a deploy that forgets the variable has no demo.
export function demoEnabled() {
  return process.env.DEMO_ENABLED === 'true';
}

export const NOT_FOR_DEMO = 'notForDemo';

// IdentityGuard answers FORBIDDEN to the demo account on these operations.
export const NotForDemo = () => SetMetadata(NOT_FOR_DEMO, true);
