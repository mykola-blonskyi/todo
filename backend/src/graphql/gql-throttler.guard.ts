import { ExecutionContext, Injectable } from '@nestjs/common';
import { GqlContextType, GqlExecutionContext } from '@nestjs/graphql';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import type { Identity } from '../identity/identity.types';

// Rule 30's per-User request limit. Guards run once per top-level field (no
// fieldResolverEnhancers), so each aliased top-level field costs one request.
// Registered after IdentityGuard, which has already resolved req.identity.
@Injectable()
export class GqlThrottlerGuard extends ThrottlerGuard {
  protected shouldSkip(context: ExecutionContext): Promise<boolean> {
    return Promise.resolve(context.getType<GqlContextType>() !== 'graphql');
  }

  protected getRequestResponse(context: ExecutionContext) {
    return GqlExecutionContext.create(context).getContext<{
      req: Request;
      res: Response;
    }>();
  }

  // Per User, never per IP: every call comes from the frontend's one address.
  protected getTracker(req: Request & { identity: Identity }) {
    return Promise.resolve(req.identity.identitySub);
  }

  // The default key adds the resolver's name, giving every field its own budget.
  protected generateKey(
    _context: ExecutionContext,
    tracker: string,
    name: string,
  ) {
    return `${name}-${tracker}`;
  }
}
