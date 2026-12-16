import { validateEnv } from './env';

const valid = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  GOOGLE_CLIENT_ID: 'client-id',
  GOOGLE_CLIENT_SECRET: 'client-secret',
  TOKEN_ENCRYPTION_KEY: 'y6pTgWQY7Sl4qAIAYKKubuJjYOXMxr0yfPWWBHNCsRQ=',
  BACKEND_SECRET: 'e2e-dummy-backend-secret-not-a-real-one-0001',
};

describe('validateEnv', () => {
  it('accepts a complete environment', () => {
    expect(() => validateEnv(valid)).not.toThrow();
  });

  it.each(Object.keys(valid))('rejects a missing %s', (key) => {
    const rest: Record<string, unknown> = { ...valid };
    delete rest[key];

    expect(() => validateEnv(rest)).toThrow(key);
  });

  it('rejects an encryption key that decodes to the wrong length', () => {
    expect(() =>
      validateEnv({
        ...valid,
        TOKEN_ENCRYPTION_KEY: 'dGVzdC1rZXktMzItYnl0ZXMtbG9uZy1mb3ItYWVzMjU2',
      }),
    ).toThrow('32 bytes');
  });

  it('rejects a BACKEND_SECRET shorter than 32 characters', () => {
    expect(() =>
      validateEnv({ ...valid, BACKEND_SECRET: 'too-short' }),
    ).toThrow('BACKEND_SECRET');
  });

  // Sharing no longer asks the hub anything (ADR-019).
  it('does not require HUB_URL or PROJECT_SLUG', () => {
    expect(valid).not.toHaveProperty('HUB_URL');
    expect(valid).not.toHaveProperty('PROJECT_SLUG');
    expect(() => validateEnv(valid)).not.toThrow();
  });

  it('accepts GOOGLE_CALENDAR_VERIFIED as true or false', () => {
    expect(() =>
      validateEnv({ ...valid, GOOGLE_CALENDAR_VERIFIED: 'true' }),
    ).not.toThrow();
    expect(() =>
      validateEnv({ ...valid, GOOGLE_CALENDAR_VERIFIED: 'false' }),
    ).not.toThrow();
  });

  it('rejects a GOOGLE_CALENDAR_VERIFIED that is not true or false', () => {
    expect(() =>
      validateEnv({ ...valid, GOOGLE_CALENDAR_VERIFIED: 'yes' }),
    ).toThrow('GOOGLE_CALENDAR_VERIFIED');
  });

  it('leaves variables it does not own alone', () => {
    const result = validateEnv({ ...valid, UNRELATED: 'kept' });

    expect(result.UNRELATED).toBe('kept');
  });
});
