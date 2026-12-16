import { createHash, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

const digest = (value: string) => createHash('sha256').update(value).digest();

// ADR-019: the backend answers only the frontend, which sends this shared
// secret on every call. Runs before Apollo parses anything. Unset fails
// closed: no header can match an empty secret.
export function requireBackendSecret(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const expected = process.env.BACKEND_SECRET;
  const given = req.headers['x-backend-secret'];
  if (
    !!expected &&
    typeof given === 'string' &&
    timingSafeEqual(digest(given), digest(expected))
  ) {
    return next();
  }
  res.status(401).json({
    errors: [
      {
        message: 'Missing backend secret',
        extensions: { code: 'UNAUTHENTICATED' },
      },
    ],
  });
}
