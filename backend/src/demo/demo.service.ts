import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  DEMO_EMAIL,
  DEMO_IDENTITY_SUB,
  demoEnabled,
} from '../identity/demo-identity';

const DAY_MS = 24 * 60 * 60 * 1000;
const ATTEMPTS = 3;

interface SeedList {
  title: string;
  category?: string;
  dueInDays?: number;
  comment?: string;
  templateId?: string;
  tasks: {
    title: string;
    done?: boolean;
    dueInDays?: number;
    comment?: string;
  }[];
}

// English only: the account is shared, so it cannot follow each visitor's locale.
const LISTS: SeedList[] = [
  {
    title: 'Launch checklist',
    category: 'Work',
    dueInDays: 4,
    comment: 'Screenshots are in the shared drive.',
    tasks: [
      { title: 'Write the release notes', done: true },
      { title: 'Update the screenshots', dueInDays: 1 },
      { title: 'Announce it on the blog', dueInDays: 4 },
      { title: 'Thank the beta testers' },
    ],
  },
  {
    title: 'Weekend trip',
    category: 'Personal',
    dueInDays: 6,
    tasks: [
      { title: 'Book the train', done: true },
      {
        title: 'Check the weather',
        dueInDays: 5,
        comment: 'Rain on Saturday, sun on Sunday.',
      },
      { title: 'Pack the camera' },
    ],
  },
  {
    title: 'Groceries',
    category: 'Home',
    tasks: [
      { title: 'Milk', done: true },
      { title: 'Coffee beans' },
      { title: 'Bread', done: true },
      { title: 'Tomatoes' },
    ],
  },
  {
    title: 'Books to read',
    tasks: [
      { title: 'The Pragmatic Programmer', done: true },
      { title: 'Designing Data-Intensive Applications' },
    ],
  },
];

const TEMPLATE = {
  title: 'Weekly review',
  category: 'Work',
  taskTitles: ['Clear the inbox', 'Review open lists', 'Plan next week'],
};

// Rule 32: the shared demo account goes back to this content every night.
@Injectable()
export class DemoService implements OnApplicationBootstrap {
  private readonly logger = new Logger(DemoService.name);

  constructor(private readonly prisma: PrismaService) {}

  // The first deploy with the demo on seeds it before anyone can click it.
  // A failed seed is logged, not fatal: the nightly run tries again.
  async onApplicationBootstrap() {
    if (!demoEnabled()) {
      return;
    }
    await this.resetLogged(async () => {
      const seeded = await this.prisma.user.findUnique({
        where: { identitySub: DEMO_IDENTITY_SUB },
        select: { id: true },
      });
      return !seeded;
    });
  }

  @Cron('0 3 * * *', { name: 'reset-demo', timeZone: 'UTC' })
  async resetNightly() {
    if (demoEnabled()) {
      await this.resetLogged(() => Promise.resolve(true));
    }
  }

  private async resetLogged(needed: () => Promise<boolean>) {
    try {
      if (await needed()) {
        await this.reset(new Date());
        this.logger.log('Demo account reset');
      }
    } catch (error) {
      this.logger.error(
        'Demo account reset failed',
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  // Converges to the seed from any state. The row lock makes a second reset
  // and every visitor write wait for this one, so neither fails or doubles
  // the content; a deadlock with a visitor's write is retried.
  async reset(now: Date) {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.prisma.$transaction((tx) => this.reseed(tx, now), {
          timeout: 30_000,
        });
      } catch (error) {
        if (
          attempt === ATTEMPTS ||
          !(
            error instanceof Prisma.PrismaClientKnownRequestError &&
            error.code === 'P2034'
          )
        ) {
          throw error;
        }
      }
    }
  }

  private async reseed(tx: Prisma.TransactionClient, now: Date) {
    // An invitation from before .invalid addresses were refused could have
    // left a stub with the demo's address; it must never become the demo.
    const stub = await tx.user.findFirst({
      where: { email: DEMO_EMAIL, identitySub: null },
      select: { id: true },
    });
    if (stub) {
      await tx.listShare.deleteMany({ where: { userId: stub.id } });
      await tx.templateCollaborator.deleteMany({ where: { userId: stub.id } });
      await tx.user.delete({ where: { id: stub.id } });
    }
    await tx.$executeRaw`
      INSERT INTO "users" (id, "identitySub", email, name)
      VALUES (gen_random_uuid()::text, ${DEMO_IDENTITY_SUB}, ${DEMO_EMAIL}, 'Demo')
      ON CONFLICT DO NOTHING`;
    // FOR UPDATE, not lockRow's NO KEY UPDATE: it also blocks the foreign-key
    // checks of visitors' inserts until the seed is back.
    const [{ id: ownerId }] = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM "users" WHERE "identitySub" = ${DEMO_IDENTITY_SUB} FOR UPDATE`;

    // Lists take their Tasks, comments and category assignments with them.
    await tx.list.deleteMany({ where: { ownerId } });
    await tx.listTemplate.deleteMany({ where: { ownerId } });
    await tx.category.deleteMany({ where: { ownerId } });
    await tx.user.update({
      where: { id: ownerId },
      data: {
        email: DEMO_EMAIL,
        name: 'Demo',
        image: null,
        locale: 'en',
        theme: 'light',
        palette: 'classic',
        layout: 'workspace',
      },
    });

    const today = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
    );
    const inDays = (days?: number) =>
      days === undefined ? null : new Date(today.getTime() + days * DAY_MS);

    const categoryIds = new Map<string, string>();
    for (const name of ['Work', 'Home', 'Personal']) {
      const category = await tx.category.create({ data: { ownerId, name } });
      categoryIds.set(name, category.id);
    }

    const template = await tx.listTemplate.create({
      data: {
        ownerId,
        title: TEMPLATE.title,
        taskTitles: TEMPLATE.taskTitles,
        recurrenceType: 'weekly',
        weekDays: [1],
        timezone: 'UTC',
        defaultCategoryId: categoryIds.get(TEMPLATE.category),
        // So the spawn cron adds no second Occurrence today.
        lastSpawnedAt: now,
      },
    });

    const lists: SeedList[] = [
      ...LISTS,
      {
        title: TEMPLATE.title,
        category: TEMPLATE.category,
        templateId: template.id,
        tasks: TEMPLATE.taskTitles.map((title, i) => ({
          title,
          done: i === 0,
        })),
      },
    ];
    for (const seed of lists) {
      const list = await tx.list.create({
        data: {
          ownerId,
          title: seed.title,
          dueDate: inDays(seed.dueInDays),
          templateId: seed.templateId,
        },
      });
      if (seed.category) {
        await tx.listCategoryAssignment.create({
          data: {
            userId: ownerId,
            listId: list.id,
            categoryId: categoryIds.get(seed.category)!,
          },
        });
      }
      if (seed.comment) {
        await tx.comment.create({
          data: { authorId: ownerId, listId: list.id, body: seed.comment },
        });
      }
      for (const [position, task] of seed.tasks.entries()) {
        const created = await tx.task.create({
          data: {
            listId: list.id,
            position,
            title: task.title,
            done: task.done,
            dueDate: inDays(task.dueInDays),
          },
        });
        if (task.comment) {
          await tx.comment.create({
            data: { authorId: ownerId, taskId: created.id, body: task.comment },
          });
        }
      }
    }
  }
}
