import { validateEnv } from './env';

const valid = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  GOOGLE_CLIENT_ID: 'client-id',
  GOOGLE_CLIENT_SECRET: 'client-secret',
  TOKEN_ENCRYPTION_KEY: 'y6pTgWQY7Sl4qAIAYKKubuJjYOXMxr0yfPWWBHNCsRQ=',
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

  // Sharing no longer asks the hub anything (ADR-019).
  it('does not require HUB_URL or PROJECT_SLUG', () => {
    expect(valid).not.toHaveProperty('HUB_URL');
    expect(valid).not.toHaveProperty('PROJECT_SLUG');
    expect(() => validateEnv(valid)).not.toThrow();
  });

  it('leaves variables it does not own alone', () => {
    const result = validateEnv({ ...valid, UNRELATED: 'kept' });

    expect(result.UNRELATED).toBe('kept');
  });
});
