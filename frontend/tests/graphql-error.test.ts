import { describe, expect, it } from 'vitest';
import {
  GraphQLRequestError,
  isMissing,
  limitReached,
} from '@shared/lib/graphql-client';

function error(code?: string) {
  return new GraphQLRequestError([{ message: 'nope', extensions: { code } }]);
}

describe('isMissing', () => {
  it.each(['NOT_FOUND', 'FORBIDDEN'])('is true for %s', (code) => {
    expect(isMissing(error(code))).toBe(true);
  });

  it.each(['INTERNAL_SERVER_ERROR', 'UNAUTHENTICATED', 'CONFLICT', undefined])(
    'is false for %s',
    (code) => {
      expect(isMissing(error(code))).toBe(false);
    },
  );

  it('is false for a network failure, which is not a GraphQL error at all', () => {
    expect(isMissing(new TypeError('fetch failed'))).toBe(false);
  });
});

describe('limitReached', () => {
  function refusal(code: string, limit?: string) {
    return new GraphQLRequestError([
      { message: 'nope', extensions: { code, limit } },
    ]);
  }

  it('names the limit the backend refused the write for', () => {
    expect(limitReached(refusal('LIMIT_REACHED', 'listsPerUser'))).toBe(
      'listsPerUser',
    );
  });

  it('is null for a limit this app does not know', () => {
    expect(limitReached(refusal('LIMIT_REACHED', 'toString'))).toBeNull();
    expect(limitReached(refusal('LIMIT_REACHED'))).toBeNull();
  });

  it('is null for any other error', () => {
    expect(limitReached(refusal('FORBIDDEN', 'listsPerUser'))).toBeNull();
    expect(limitReached(new TypeError('fetch failed'))).toBeNull();
  });
});
