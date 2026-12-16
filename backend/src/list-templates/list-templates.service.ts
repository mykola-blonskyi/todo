import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  ListShareStatus,
  ListTemplateRecurrenceType,
  ListTemplateStatus,
  User,
} from '@prisma/client';
import { validateRecurrence } from './validate-recurrence';
import {
  LIMITS,
  LimitReachedException,
  lockRow,
  requireMaxLength,
} from '../limits';
import {
  INVITATION_STATUSES,
  inviteByEmail,
  requireAwaitingAnswer,
  requireNotFinal,
  toInvitation,
} from '../list-shares/invitation';
import { Invitation } from '../list-shares/invitation.model';

const TEMPLATE_SUMMARY = {
  template: { select: { id: true, title: true } },
} as const;

function toTemplateInvite(row: {
  id: string;
  status: ListShareStatus;
  addedAt: Date;
  respondedAt: Date | null;
  template: { id: string; title: string };
}) {
  return {
    id: row.id,
    status: row.status,
    invitedAt: row.addedAt,
    respondedAt: row.respondedAt,
    template: row.template,
  };
}

interface ListTemplateInput {
  title: string;
  taskTitles: string[];
  recurrenceType: ListTemplateRecurrenceType;
  weekDays?: number[];
  dayOfMonth?: number | null;
  intervalDays?: number | null;
  streakDays?: number | null;
  streakStartDate?: Date | null;
  timezone: string;
  defaultCategoryId?: string | null;
}

interface ListTemplateUpdate {
  title?: string;
  taskTitles?: string[];
  recurrenceType?: ListTemplateRecurrenceType;
  weekDays?: number[];
  dayOfMonth?: number | null;
  intervalDays?: number | null;
  streakDays?: number | null;
  streakStartDate?: Date | null;
  timezone?: string;
  defaultCategoryId?: string | null;
}

@Injectable()
export class ListTemplatesService {
  constructor(private readonly prisma: PrismaService) {}

  myListTemplates(ownerId: string) {
    return this.prisma.listTemplate.findMany({
      where: { ownerId },
      orderBy: { createdAt: 'asc' },
    });
  }

  async listTemplate(ownerId: string, id: string) {
    return this.requireOwned(ownerId, id);
  }

  async createListTemplate(ownerId: string, input: ListTemplateInput) {
    if (input.defaultCategoryId) {
      await this.requireOwnedCategory(ownerId, input.defaultCategoryId);
    }

    const recurrence = {
      recurrenceType: input.recurrenceType,
      weekDays: input.weekDays ?? [],
      dayOfMonth: input.dayOfMonth ?? null,
      intervalDays: input.intervalDays ?? null,
      streakDays: input.streakDays ?? null,
      timezone: input.timezone,
    };
    validateRecurrence(recurrence);

    const title = this.requireTitle(input.title);
    const taskTitles = this.requireTaskTitles(input.taskTitles);

    return this.prisma.$transaction(async (tx) => {
      await lockRow(tx, 'users', ownerId);
      const owned = await tx.listTemplate.count({ where: { ownerId } });
      if (owned >= LIMITS.templatesPerUser) {
        throw new LimitReachedException(
          'templatesPerUser',
          `You can own at most ${LIMITS.templatesPerUser} templates`,
        );
      }

      return tx.listTemplate.create({
        data: {
          ownerId,
          title,
          taskTitles,
          ...recurrence,
          streakStartDate: input.streakStartDate ?? null,
          defaultCategoryId: input.defaultCategoryId ?? null,
        },
      });
    });
  }

  async updateListTemplate(
    ownerId: string,
    id: string,
    updates: ListTemplateUpdate,
  ) {
    const existing = await this.requireOwned(ownerId, id);

    if (updates.defaultCategoryId) {
      await this.requireOwnedCategory(ownerId, updates.defaultCategoryId);
    }

    validateRecurrence({
      recurrenceType: updates.recurrenceType ?? existing.recurrenceType,
      weekDays: updates.weekDays ?? existing.weekDays,
      dayOfMonth:
        updates.dayOfMonth !== undefined
          ? updates.dayOfMonth
          : existing.dayOfMonth,
      intervalDays:
        updates.intervalDays !== undefined
          ? updates.intervalDays
          : existing.intervalDays,
      streakDays:
        updates.streakDays !== undefined
          ? updates.streakDays
          : existing.streakDays,
      timezone: updates.timezone ?? existing.timezone,
    });

    return this.prisma.listTemplate.update({
      where: { id },
      data: {
        ...(updates.title !== undefined && {
          title: this.requireTitle(updates.title, existing.title),
        }),
        ...(updates.taskTitles !== undefined && {
          taskTitles: this.requireTaskTitles(
            updates.taskTitles,
            existing.taskTitles,
          ),
        }),
        ...(updates.recurrenceType !== undefined && {
          recurrenceType: updates.recurrenceType,
        }),
        ...(updates.weekDays !== undefined && { weekDays: updates.weekDays }),
        ...(updates.dayOfMonth !== undefined && {
          dayOfMonth: updates.dayOfMonth,
        }),
        ...(updates.intervalDays !== undefined && {
          intervalDays: updates.intervalDays,
        }),
        ...(updates.streakDays !== undefined && {
          streakDays: updates.streakDays,
        }),
        ...(updates.streakStartDate !== undefined && {
          streakStartDate: updates.streakStartDate,
        }),
        ...(updates.timezone !== undefined && { timezone: updates.timezone }),
        ...(updates.defaultCategoryId !== undefined && {
          defaultCategoryId: updates.defaultCategoryId,
        }),
      },
    });
  }

  async pauseListTemplate(ownerId: string, id: string) {
    await this.requireOwned(ownerId, id);
    return this.prisma.listTemplate.update({
      where: { id },
      data: { status: ListTemplateStatus.paused },
    });
  }

  async resumeListTemplate(ownerId: string, id: string) {
    await this.requireOwned(ownerId, id);
    return this.prisma.listTemplate.update({
      where: { id },
      data: { status: ListTemplateStatus.active },
    });
  }

  async deleteListTemplate(ownerId: string, id: string) {
    await this.requireOwned(ownerId, id);
    await this.prisma.listTemplate.delete({ where: { id } });
    return true;
  }

  // For the templateCollaboratorsByTemplateId DataLoader
  // (src/graphql/loaders.ts) - one query for every ListTemplate in a
  // fan-out, grouped back into a Map.
  async templateCollaboratorsByTemplateIds(templateIds: string[]) {
    const rows = await this.prisma.templateCollaborator.findMany({
      where: {
        templateId: { in: templateIds },
        status: ListShareStatus.accepted,
      },
      include: { user: true },
    });

    const byTemplateId = new Map<string, (typeof rows)[number]['user'][]>();
    for (const row of rows) {
      const existing = byTemplateId.get(row.templateId);
      if (existing) {
        existing.push(row.user);
      } else {
        byTemplateId.set(row.templateId, [row.user]);
      }
    }
    return byTemplateId;
  }

  // For the invitationsByTemplateId DataLoader - what the Owner sees of
  // everyone who has not accepted (Rule 4).
  async invitationsByTemplateIds(templateIds: string[]) {
    const rows = await this.prisma.templateCollaborator.findMany({
      where: {
        templateId: { in: templateIds },
        status: { in: INVITATION_STATUSES },
      },
      include: { user: { select: { email: true } } },
      orderBy: { addedAt: 'asc' },
    });

    const byTemplateId = new Map<string, Invitation[]>();
    for (const row of rows) {
      const existing = byTemplateId.get(row.templateId);
      if (existing) {
        existing.push(toInvitation(row));
      } else {
        byTemplateId.set(row.templateId, [toInvitation(row)]);
      }
    }
    return byTemplateId;
  }

  async invite(owner: User, templateId: string, email: string) {
    await this.requireOwned(owner.id, templateId);

    return inviteByEmail(this.prisma, owner, email, {
      find: (userId) =>
        this.prisma.templateCollaborator.findUnique({
          where: { templateId_userId: { templateId, userId } },
        }),
      create: (tx, userId) =>
        tx.templateCollaborator.create({ data: { templateId, userId } }),
    });
  }

  async pendingTemplateInvites(userId: string) {
    const rows = await this.prisma.templateCollaborator.findMany({
      where: { userId, status: ListShareStatus.pending },
      include: TEMPLATE_SUMMARY,
    });
    return rows.map(toTemplateInvite);
  }

  async answerTemplateInvite(
    userId: string,
    inviteId: string,
    status: typeof ListShareStatus.accepted | typeof ListShareStatus.declined,
  ) {
    const row = await this.prisma.templateCollaborator.findUnique({
      where: { id: inviteId },
    });
    if (row?.userId !== userId) {
      throw new NotFoundException('Invite not found');
    }
    requireAwaitingAnswer(row.status);

    return toTemplateInvite(
      await this.prisma.templateCollaborator.update({
        where: { id: inviteId },
        data: { status, respondedAt: new Date() },
        include: TEMPLATE_SUMMARY,
      }),
    );
  }

  async removeTemplateCollaborator(
    ownerId: string,
    templateId: string,
    targetUserId: string,
  ) {
    await this.requireOwned(ownerId, templateId);

    const row = await this.prisma.templateCollaborator.findUnique({
      where: { templateId_userId: { templateId, userId: targetUserId } },
    });
    if (!row) {
      throw new NotFoundException('Template collaborator not found');
    }
    requireNotFinal(row.status);

    await this.prisma.templateCollaborator.delete({
      where: { templateId_userId: { templateId, userId: targetUserId } },
    });
    return true;
  }

  private requireTitle(
    title: string | null | undefined,
    current?: string,
  ): string {
    const trimmed = title?.trim();
    if (!trimmed) {
      throw new BadRequestException('ListTemplate title must not be empty');
    }
    return requireMaxLength(
      trimmed,
      'titleLength',
      'ListTemplate title',
      current,
    );
  }

  // Content already over a limit stays editable down (Rule 30): an existing
  // template may keep its length and its unchanged entries, only new entries
  // are held to the limits.
  private requireTaskTitles(taskTitles: string[], existing: string[] = []) {
    if (
      taskTitles.length > Math.max(LIMITS.checklistEntries, existing.length)
    ) {
      throw new LimitReachedException(
        'checklistEntries',
        `A template can hold at most ${LIMITS.checklistEntries} checklist entries`,
      );
    }
    const kept = new Set(existing);
    for (const entry of taskTitles) {
      if (!kept.has(entry)) {
        requireMaxLength(entry, 'titleLength', 'Checklist entry');
      }
    }
    return taskTitles;
  }

  private async requireOwned(ownerId: string, id: string) {
    const template = await this.prisma.listTemplate.findUnique({
      where: { id },
    });
    if (!template || template.ownerId !== ownerId) {
      throw new NotFoundException('ListTemplate not found');
    }
    return template;
  }

  private async requireOwnedCategory(ownerId: string, id: string) {
    const category = await this.prisma.category.findUnique({
      where: { id },
    });
    if (!category || category.ownerId !== ownerId) {
      throw new NotFoundException('Category not found');
    }
    return category;
  }
}
