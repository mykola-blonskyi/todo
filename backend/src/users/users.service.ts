import { ConflictException, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Identity } from '../identity/identity.types';
import {
  Prisma,
  User,
  UserLayout,
  UserLocale,
  UserPalette,
  UserTheme,
} from '@prisma/client';

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(private readonly prisma: PrismaService) {}

  // Lazily resolves the local shadow User row from the trusted identity
  // headers (knowledge/domain-model.md), refreshing email/name/image on every
  // call while leaving locale/theme (this app's own preferences) alone.
  //
  // ONLY call this with an identity the caller cannot forge - i.e. the
  // trusted @CurrentUser() of the request. It overwrites email/name/image, so
  // passing it client-supplied data describing someone else lets any caller
  // corrupt a real user's profile.
  //
  // A row with no identitySub is a stub an invitation created (ADR-019); the
  // first sign-in with its address claims it. A row that already has an
  // identitySub is never rebound to another one by email. Each step is its
  // own statement rather than one long transaction, so concurrent first
  // requests settle on the same row instead of deadlocking.
  async findOrCreateByIdentity(identity: Identity): Promise<User> {
    try {
      return await this.resolveIdentity(identity);
    } catch (error) {
      // A concurrent first request created the row in between.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        return this.resolveIdentity(identity);
      }
      throw error;
    }
  }

  private async resolveIdentity({
    identitySub,
    email,
    name,
    image,
  }: Identity): Promise<User> {
    const bySub = await this.prisma.user.findUnique({
      where: { identitySub },
    });
    if (bySub) {
      return this.refreshProfile(bySub, { email, name, image });
    }

    // Atomic, so of several first requests at once exactly one claims the
    // stub; the re-read below finds it for the rest.
    await this.prisma.user.updateMany({
      where: { email, identitySub: null },
      data: { identitySub, name, image },
    });
    const claimed = await this.prisma.user.findUnique({
      where: { identitySub },
    });
    if (claimed) {
      return claimed;
    }

    const byEmail = await this.prisma.user.findUnique({ where: { email } });
    if (byEmail?.identitySub) {
      throw new ConflictException(
        'This email address is already linked to another account',
      );
    }

    // A stub that appeared since the claim above fails this on email, and the
    // retry in findOrCreateByIdentity claims it.
    return this.prisma.user.create({
      data: { identitySub, email, name, image },
    });
  }

  private async refreshProfile(
    user: User,
    { email, name, image }: Pick<Identity, 'email' | 'name' | 'image'>,
  ) {
    try {
      return await this.prisma.user.update({
        where: { id: user.id },
        data: { email, name, image },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        // The new address already belongs to another row (an invitation's
        // stub, say). Keep the old one rather than merge two people.
        this.logger.warn(
          `User ${user.id} changed email to one another row holds; kept the old email`,
        );
        return this.prisma.user.update({
          where: { id: user.id },
          data: { name, image },
        });
      }
      throw error;
    }
  }

  // userId is always the caller's own id (resolved via findOrCreateByIdentity
  // in the resolver, same as every other mutation) - a User only ever
  // updates their own theme/palette/layout/locale, no separate authorization
  // check needed.
  updateTheme(userId: string, theme: UserTheme) {
    return this.prisma.user.update({ where: { id: userId }, data: { theme } });
  }

  updatePalette(userId: string, palette: UserPalette) {
    return this.prisma.user.update({
      where: { id: userId },
      data: { palette },
    });
  }

  updateLayout(userId: string, layout: UserLayout) {
    return this.prisma.user.update({
      where: { id: userId },
      data: { layout },
    });
  }

  updateLocale(userId: string, locale: UserLocale) {
    return this.prisma.user.update({
      where: { id: userId },
      data: { locale },
    });
  }
}
