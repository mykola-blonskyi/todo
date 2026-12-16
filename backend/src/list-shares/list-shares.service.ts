import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ListsService } from '../lists/lists.service';
import { ListShareStatus, User } from '@prisma/client';
import { CalendarSyncService } from '../google-calendar/calendar-sync.service';
import {
  inviteByEmail,
  requireAwaitingAnswer,
  requireNotFinal,
} from './invitation';

@Injectable()
export class ListSharesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly listsService: ListsService,
    private readonly calendarSyncService: CalendarSyncService,
  ) {}

  async invite(owner: User, listId: string, email: string) {
    await this.listsService.requireOwned(owner.id, listId);

    return inviteByEmail(this.prisma, owner, email, {
      find: (userId) =>
        this.prisma.listShare.findUnique({
          where: { listId_userId: { listId, userId } },
        }),
      create: (tx, userId, invitedEmail) =>
        tx.listShare.create({ data: { listId, userId, invitedEmail } }),
    });
  }

  async pendingInvites(userId: string) {
    return this.prisma.listShare.findMany({
      where: { userId, status: ListShareStatus.pending },
    });
  }

  async acceptInvite(userId: string, shareId: string) {
    await this.requirePendingInvite(userId, shareId);

    return this.prisma.listShare.update({
      where: { id: shareId },
      data: { status: ListShareStatus.accepted, respondedAt: new Date() },
    });
  }

  async declineInvite(userId: string, shareId: string) {
    await this.requirePendingInvite(userId, shareId);

    return this.prisma.listShare.update({
      where: { id: shareId },
      data: { status: ListShareStatus.declined, respondedAt: new Date() },
    });
  }

  async removeCollaborator(
    ownerId: string,
    listId: string,
    targetUserId: string,
  ) {
    await this.listsService.requireOwned(ownerId, listId);

    const listShare = await this.prisma.listShare.findUnique({
      where: {
        listId_userId: {
          listId,
          userId: targetUserId,
        },
      },
    });

    if (!listShare) {
      throw new NotFoundException('Collaborator not found');
    }
    requireNotFinal(listShare.status);

    await this.prisma.listShare.delete({
      where: { listId_userId: { userId: targetUserId, listId } },
    });
    // Best-effort, after the share is gone - other users' synced events are
    // untouched (business-rules.md Rule 10).
    await this.calendarSyncService.deleteCalendarEventForUser(
      targetUserId,
      listId,
    );

    return true;
  }

  async leaveList(userId: string, listId: string) {
    const listShare = await this.prisma.listShare.findUnique({
      where: {
        listId_userId: {
          listId,
          userId,
        },
      },
    });

    // Only a Collaborator leaves; a pending invitee declines, and a declined
    // row stays on record (Rule 4).
    if (listShare?.status !== ListShareStatus.accepted) {
      throw new NotFoundException('Not a collaborator on this list');
    }

    await this.prisma.listShare.delete({
      where: {
        listId_userId: {
          userId,
          listId,
        },
      },
    });
    await this.calendarSyncService.deleteCalendarEventForUser(userId, listId);

    return true;
  }

  private async requirePendingInvite(userId: string, shareId: string) {
    const listShare = await this.prisma.listShare.findUnique({
      where: { id: shareId },
    });

    if (listShare?.userId !== userId) {
      throw new NotFoundException('Invite not found');
    }
    requireAwaitingAnswer(listShare.status);
  }
}
