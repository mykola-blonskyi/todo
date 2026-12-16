import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GraphQLRequestError } from '@shared/lib/graphql-client';

vi.mock('@shared/lib/identity', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@shared/lib/identity')>()),
  getIdentity: vi.fn(),
}));

vi.mock('@shared/lib/graphql-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@shared/lib/graphql-client')>()),
  graphqlFetch: vi.fn(),
}));

vi.mock('@features/auth/lib/end-session', () => ({
  endSession: vi.fn(() => {
    throw new Error('NEXT_REDIRECT');
  }),
}));

process.env.APP_URL = 'https://todo.blonskyi.dev';

const { getIdentity } = await import('@shared/lib/identity');
const { graphqlFetch } = await import('@shared/lib/graphql-client');
const { endSession } = await import('@features/auth/lib/end-session');
const { GET } = await import('@/app/api/account-deleted/route');

function request(query = '') {
  return new NextRequest(
    `https://todo.blonskyi.dev/api/account-deleted${query}`,
  );
}

describe('GET /api/account-deleted', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getIdentity).mockResolvedValue({
      userId: 'login-user-1',
      email: 'a@example.com',
      signedInAt: 1,
    });
  });

  it('ends the session only when the backend itself answers ACCOUNT_DELETED', async () => {
    vi.mocked(graphqlFetch).mockRejectedValue(
      new GraphQLRequestError([
        { message: 'gone', extensions: { code: 'ACCOUNT_DELETED' } },
      ]),
    );

    await expect(GET(request('?locale=uk'))).rejects.toThrow('NEXT_REDIRECT');

    expect(endSession).toHaveBeenCalledWith(
      'https://todo.blonskyi.dev/uk?accountDeleted=1',
    );
  });

  it('signs no one out when the account still exists', async () => {
    vi.mocked(graphqlFetch).mockResolvedValue({ me: { id: 'u1' } });

    const response = await GET(request('?locale=uk'));

    expect(endSession).not.toHaveBeenCalled();
    expect(response.headers.get('location')).toBe(
      'https://todo.blonskyi.dev/uk',
    );
  });

  it('signs no one out on any other failure', async () => {
    vi.mocked(graphqlFetch).mockRejectedValue(new TypeError('fetch failed'));

    await GET(request());

    expect(endSession).not.toHaveBeenCalled();
  });

  it('ignores a locale that is not one of ours', async () => {
    vi.mocked(graphqlFetch).mockResolvedValue({ me: { id: 'u1' } });

    const response = await GET(request('?locale=%2Fevil.com'));

    expect(response.headers.get('location')).toBe(
      'https://todo.blonskyi.dev/en',
    );
  });
});
