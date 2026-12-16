// The contract's dummy value; jest-setup.ts puts it in process.env so the
// backend-secret middleware lets these specs' requests through.
export const BACKEND_SECRET = 'e2e-dummy-backend-secret-not-a-real-one-0001';
export const backendSecretHeader = { 'x-backend-secret': BACKEND_SECRET };
