import { describe, expect, it, vi } from 'vitest';
import { GraphQLRequestError, graphqlFetch } from '@shared/lib/graphql-client';
import { sendInvitation } from '@/features/list-sharing/invite';

vi.mock('@shared/lib/graphql-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@shared/lib/graphql-client')>()),
  graphqlFetch: vi.fn(),
}));

function rejectWith(code?: string) {
  vi.mocked(graphqlFetch).mockRejectedValueOnce(
    new GraphQLRequestError([{ message: 'nope', extensions: { code } }]),
  );
}

describe('sendInvitation', () => {
  it('reports a sent invitation', async () => {
    vi.mocked(graphqlFetch).mockResolvedValueOnce({});
    expect(await sendInvitation('mutation', {})).toBe('sent');
  });

  it.each([
    ['BAD_REQUEST', 'invalid'],
    ['CONFLICT', 'declined'],
    ['TOO_MANY_REQUESTS', 'limit'],
    ['INTERNAL_SERVER_ERROR', 'error'],
    [undefined, 'error'],
  ])('turns %s into %s instead of throwing', async (code, outcome) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    rejectWith(code);
    expect(await sendInvitation('mutation', {})).toBe(outcome);
  });

  it('turns a network failure into a generic error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(graphqlFetch).mockRejectedValueOnce(
      new TypeError('fetch failed'),
    );
    expect(await sendInvitation('mutation', {})).toBe('error');
  });
});
