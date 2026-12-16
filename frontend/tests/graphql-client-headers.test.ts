import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/headers', () => ({
  headers: () => Promise.resolve(new Headers()),
}));

const getServerIdentity = vi.fn();
vi.mock('@shared/lib/server-identity', () => ({
  getServerIdentity: () => getServerIdentity() as unknown,
}));

const fetchMock = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  process.env.BACKEND_URL = 'http://backend.test/graphql';
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockResolvedValue(
    new Response(JSON.stringify({ data: { ok: true } })),
  );
});

function sentHeaders() {
  return (fetchMock.mock.calls[0][1] as RequestInit).headers as Record<
    string,
    string
  >;
}

describe('graphqlFetch identity headers', () => {
  it('percent-encodes the name, which a header value cannot carry raw', async () => {
    getServerIdentity.mockResolvedValue({
      userId: 'sub-1',
      email: 'owner@example.com',
      name: 'Микола Блонський',
      image: 'https://example.test/a b.png',
    });
    const { graphqlFetch } = await import('@shared/lib/graphql-client');

    await graphqlFetch('query { me { id } }');

    const headers = sentHeaders();
    expect(headers['x-user-name']).toBe(encodeURIComponent('Микола Блонський'));
    expect(headers['x-user-image']).toBe(
      encodeURIComponent('https://example.test/a b.png'),
    );
  });

  it('sends a real request with those headers, rather than throwing on them', async () => {
    getServerIdentity.mockResolvedValue({
      userId: 'sub-1',
      email: 'owner@example.com',
      name: 'Микола',
    });
    const { graphqlFetch } = await import('@shared/lib/graphql-client');

    await expect(graphqlFetch('query { me { id } }')).resolves.toEqual({
      ok: true,
    });
    expect(() => new Headers(sentHeaders())).not.toThrow();
  });

  it('omits them when the session carries neither', async () => {
    getServerIdentity.mockResolvedValue({
      userId: 'sub-1',
      email: 'owner@example.com',
    });
    const { graphqlFetch } = await import('@shared/lib/graphql-client');

    await graphqlFetch('query { me { id } }');

    expect(sentHeaders()['x-user-name']).toBeUndefined();
    expect(sentHeaders()['x-user-image']).toBeUndefined();
  });
});

describe('graphqlFetch sign-in time', () => {
  it('sends the session sign-in time as a decimal string', async () => {
    getServerIdentity.mockResolvedValue({
      userId: 'sub-1',
      email: 'owner@example.com',
      signedInAt: 1_700_000_000_000,
    });
    const { graphqlFetch } = await import('@shared/lib/graphql-client');

    await graphqlFetch('query { me { id } }');

    expect(sentHeaders()['x-user-signed-in-at']).toBe('1700000000000');
  });

  it('omits it for a session from before the marker existed', async () => {
    getServerIdentity.mockResolvedValue({
      userId: 'sub-1',
      email: 'owner@example.com',
    });
    const { graphqlFetch } = await import('@shared/lib/graphql-client');

    await graphqlFetch('query { me { id } }');

    expect(sentHeaders()['x-user-signed-in-at']).toBeUndefined();
  });
});

describe('graphqlFetch backend secret', () => {
  beforeEach(() => {
    getServerIdentity.mockResolvedValue({
      userId: 'sub-1',
      email: 'owner@example.com',
    });
  });

  it('sends BACKEND_SECRET on every call', async () => {
    vi.stubEnv('BACKEND_SECRET', 'shared-secret');
    const { graphqlFetch } = await import('@shared/lib/graphql-client');

    await graphqlFetch('query { me { id } }');

    expect(sentHeaders()['x-backend-secret']).toBe('shared-secret');
  });

  it('sends no secret when none is configured, so the backend refuses', async () => {
    vi.stubEnv('BACKEND_SECRET', '');
    const { graphqlFetch } = await import('@shared/lib/graphql-client');

    await graphqlFetch('query { me { id } }');

    expect(sentHeaders()['x-backend-secret']).toBeUndefined();
  });
});
