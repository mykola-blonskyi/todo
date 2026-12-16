// Same pair as backend/src/identity/demo-identity.ts (business-rules.md Rule 32).
export const DEMO_IDENTITY_SUB = 'todolist-demo';
export const DEMO_EMAIL = 'demo@todolist.invalid';

// Off unless set, like the backend's own DEMO_ENABLED.
export function demoEnabled() {
  return process.env.DEMO_ENABLED === 'true';
}
