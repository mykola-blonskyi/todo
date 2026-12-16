import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  List,
  ListShareStatus,
  ListTemplate,
  ListTemplateStatus,
  TemplateCollaborator,
} from '@prisma/client';
import { isDue } from './recurrence';
import { LIMITS, lockRow } from '../limits';

type TemplateWithCollaborators = ListTemplate & {
  templateCollaborators: TemplateCollaborator[];
};

// Only someone who accepted the template invitation is shared with; pending
// and declined get nothing (business-rules.md Rule 14).
const ACCEPTED_COLLABORATORS = {
  templateCollaborators: { where: { status: ListShareStatus.accepted } },
} as const;

@Injectable()
export class OccurrencesService {
  private readonly logger = new Logger(OccurrencesService.name);

  constructor(private readonly prisma: PrismaService) {}

  // Cron-facing entry point (TODO-28) - no owner to authorize against, since
  // this runs as the system itself on a schedule, not on behalf of a caller.
  // Only fetches active templates; spawnForTemplate's own status check is
  // still the source of truth for "paused templates spawn nothing" (Rule 18),
  // this is just an optimization to avoid loading paused templates at all.
  async spawnAllDueOccurrences(now: Date) {
    const templates = await this.prisma.listTemplate.findMany({
      where: { status: ListTemplateStatus.active },
      include: ACCEPTED_COLLABORATORS,
    });

    const spawned: List[] = [];
    for (const template of templates) {
      try {
        const list = await this.spawnForTemplate(template, now);
        if (list) {
          spawned.push(list);
        }
      } catch (error) {
        this.logger.error(
          `Spawning Occurrence for ListTemplate ${template.id} failed`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }
    return spawned;
  }

  // Rule 13/14: spawns an independent List (with fresh Tasks and accepted
  // ListShares for the template's TemplateCollaborators) if the template is
  // active and its recurrence rule is due at `now`. `now` is an explicit
  // parameter, not read from the system clock here, so the cron entry point
  // above (and tests) can drive it directly without faking system time.
  private async spawnForTemplate(
    template: TemplateWithCollaborators,
    now: Date,
  ) {
    if (template.status !== ListTemplateStatus.active) {
      return null;
    }

    if (!isDue(template, now)) {
      return null;
    }

    return this.prisma.$transaction(async (tx) => {
      // Rule 30: an owner at the List limit gets nothing until there is room;
      // returning null leaves lastSpawnedAt alone and the other templates run.
      await lockRow(tx, 'users', template.ownerId);
      const owned = await tx.list.count({
        where: { ownerId: template.ownerId, archivedAt: null },
      });
      if (owned >= LIMITS.listsPerUser) {
        this.logger.warn(
          `Skipping ListTemplate ${template.id}: owner is at the List limit`,
        );
        return null;
      }

      const list = await tx.list.create({
        data: {
          ownerId: template.ownerId,
          title: template.title,
          templateId: template.id,
        },
      });

      if (template.taskTitles.length > 0) {
        await tx.task.createMany({
          data: template.taskTitles.map((title, position) => ({
            listId: list.id,
            title,
            done: false,
            dueDate: null,
            position,
          })),
        });
      }

      if (template.templateCollaborators.length > 0) {
        await tx.listShare.createMany({
          data: template.templateCollaborators.map((collaborator) => ({
            listId: list.id,
            userId: collaborator.userId,
            invitedEmail: collaborator.invitedEmail,
            status: ListShareStatus.accepted,
            respondedAt: now,
          })),
        });
      }

      // Auto-categorizes the spawned List for the template's own owner only
      // - never for TemplateCollaborators, who categorize independently for
      // themselves (business-rules.md Rule 24).
      if (template.defaultCategoryId) {
        await tx.listCategoryAssignment.create({
          data: {
            userId: template.ownerId,
            listId: list.id,
            categoryId: template.defaultCategoryId,
          },
        });
      }

      await tx.listTemplate.update({
        where: { id: template.id },
        data: { lastSpawnedAt: now },
      });

      return list;
    });
  }
}
