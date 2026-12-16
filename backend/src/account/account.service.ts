import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ListShareStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CalendarSyncService } from '../google-calendar/calendar-sync.service';

// A session lives 24 hours from sign-in (frontend auth.ts maxAge), so a
// tombstone older than that can no longer stop anything. Two days of margin.
const TOMBSTONE_TTL_MS = 2 * 24 * 60 * 60 * 1000;

// Generous on purpose: Rule 30's caps allow 200 Lists of 500 Tasks each, and
// all of it goes in this one transaction.
const DELETE_TIMEOUT_MS = 60_000;

@Injectable()
export class AccountService {
  private readonly logger = new Logger(AccountService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly calendarSyncService: CalendarSyncService,
  ) {}

  // What the User is told before confirming: Lists they own that someone
  // else has accepted, and so loses with the account (Rule 31).
  ownedSharedListCount(userId: string) {
    return this.prisma.list.count({
      where: {
        ownerId: userId,
        shares: { some: { status: ListShareStatus.accepted } },
      },
    });
  }

  // business-rules.md Rule 31. One transaction, so the database keeps either
  // everything or nothing. The foreign keys to users are RESTRICT, so every
  // row naming this User goes explicitly before the users row; the Lists'
  // own cascades take everything other Users hold on them. Calendar events
  // are cleaned up afterwards, outside the request, from a copy taken here.
  async deleteAccount(userId: string): Promise<boolean> {
    const { connection, syncs } = await this.prisma.$transaction(
      async (tx) => {
        // Locked first: a concurrent write naming this User (an invitation,
        // a share) waits, then fails on the missing row, instead of failing
        // this delete.
        const [user] = await tx.$queryRaw<{ identitySub: string | null }[]>`
          SELECT "identitySub" FROM "users" WHERE id = ${userId} FOR UPDATE`;
        if (!user) {
          throw new NotFoundException('Account not found');
        }

        const syncs = await tx.calendarSync.findMany({
          where: { OR: [{ userId }, { list: { ownerId: userId } }] },
          select: { userId: true, googleEventId: true },
        });
        const connection = await tx.googleCalendarConnection.findUnique({
          where: { userId },
        });
        // Placeholders this User's invitations created (ADR-019).
        const stubs = await tx.user.findMany({
          where: {
            identitySub: null,
            OR: [
              { listShares: { some: { list: { ownerId: userId } } } },
              {
                templateCollaborations: {
                  some: { template: { ownerId: userId } },
                },
              },
            ],
          },
          select: { id: true },
        });

        if (user.identitySub) {
          const deletedAt = new Date();
          await tx.deletedAccount.upsert({
            where: { identitySub: user.identitySub },
            create: { identitySub: user.identitySub, deletedAt },
            update: { deletedAt },
          });
        }

        await tx.calendarSync.deleteMany({ where: { userId } });
        await tx.comment.deleteMany({ where: { authorId: userId } });
        await tx.listShare.deleteMany({ where: { userId } });
        await tx.templateCollaborator.deleteMany({ where: { userId } });
        await tx.listCategoryAssignment.deleteMany({ where: { userId } });
        await tx.list.deleteMany({ where: { ownerId: userId } });
        await tx.listTemplate.deleteMany({ where: { ownerId: userId } });
        await tx.category.deleteMany({ where: { ownerId: userId } });
        await tx.googleCalendarConnection.deleteMany({ where: { userId } });
        await tx.user.delete({ where: { id: userId } });
        // A placeholder exists only to carry invitations; one left with none
        // would keep an address nobody asked to keep.
        await tx.user.deleteMany({
          where: {
            id: { in: stubs.map((stub) => stub.id) },
            identitySub: null,
            listShares: { none: {} },
            templateCollaborations: { none: {} },
          },
        });

        return { connection, syncs };
      },
      { timeout: DELETE_TIMEOUT_MS },
    );

    void this.calendarSyncService
      .cleanUpDeletedAccount(userId, connection, syncs)
      .catch((error: unknown) =>
        this.logger.error(
          `Calendar cleanup for deleted user ${userId} failed`,
          error instanceof Error ? error.stack : error,
        ),
      );
    return true;
  }

  @Cron(CronExpression.EVERY_DAY_AT_4AM, { name: 'prune-deleted-accounts' })
  async pruneDeletedAccounts(now = new Date()) {
    await this.prisma.deletedAccount.deleteMany({
      where: { deletedAt: { lt: new Date(now.getTime() - TOMBSTONE_TTL_MS) } },
    });
  }
}
