import type { Request, Response } from 'express';
import { requireBackendSecret } from './backend-secret.middleware';

const SECRET = 'e2e-dummy-backend-secret-not-a-real-one-0001';

function run(header: string | undefined) {
  const req = {
    headers: header === undefined ? {} : { 'x-backend-secret': header },
  } as unknown as Request;
  const res = { status: jest.fn(), json: jest.fn() };
  res.status.mockReturnValue(res);
  const next = jest.fn();
  requireBackendSecret(req, res as unknown as Response, next);
  return { res, next };
}

describe('requireBackendSecret', () => {
  const original = process.env.BACKEND_SECRET;
  afterEach(() => {
    process.env.BACKEND_SECRET = original;
  });

  it('lets the right secret through', () => {
    process.env.BACKEND_SECRET = SECRET;
    const { res, next } = run(SECRET);
    expect(next).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
  });

  it.each([
    ['missing', undefined],
    ['wrong', 'not-the-secret'],
    ['empty', ''],
  ])('answers 401 to a %s secret', (_case, header) => {
    process.env.BACKEND_SECRET = SECRET;
    const { res, next } = run(header);
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({
      errors: [
        {
          message: 'Missing backend secret',
          extensions: { code: 'UNAUTHENTICATED' },
        },
      ],
    });
  });

  it.each([undefined, ''])(
    'fails closed when the backend has no secret (%p), whatever the header',
    (unset) => {
      if (unset === undefined) delete process.env.BACKEND_SECRET;
      else process.env.BACKEND_SECRET = unset;
      expect(run('').next).not.toHaveBeenCalled();
      expect(run(SECRET).next).not.toHaveBeenCalled();
    },
  );
});
