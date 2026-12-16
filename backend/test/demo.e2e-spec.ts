import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { DemoService } from '../src/demo/demo.service';
import { testDb } from './setup/db';
import { backendSecretHeader } from './setup/backend-secret';

interface GraphQLResponse<T> {
  data: T | null;
  errors?: { message: string; extensions: { code: string } }[];
}

const NOW = new Date('2026-07-01T12:00:00.000Z');
// The email header is ignored for the demo: the server fixes it.
const demo = { 'x-user-id': 'todolist-demo', 'x-user-email': 'any@x.test' };
const alice = { 'x-user-id': 'alice-sub', 'x-user-email': 'alice@example.com' };

describe('Demo account (Rule 32)', () => {
  let app: INestApplication<App>;
  let demoService: DemoService;

  async function boot(enabled: boolean) {
    process.env.DEMO_ENABLED = enabled ? 'true' : 'false';
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    await app.init();
    demoService = app.get(DemoService);
  }

  afterEach(async () => {
    await app.close();
    delete process.env.DEMO_ENABLED;
  });

  async function graphql<T>(
    query: string,
    headers: Record<string, string>,
    variables?: Record<string, unknown>,
  ) {
    const res = await request(app.getHttpServer())
      .post('/graphql')
      .set(backendSecretHeader)
      .set(headers)
      .send({ query, variables });
    return res.body as GraphQLResponse<T>;
  }

  function demoUser() {
    return testDb.user.findUniqueOrThrow({
      where: { identitySub: 'todolist-demo' },
    });
  }

  // Everything the demo owns, in a form two resets can be compared by.
  async function demoContent() {
    const { id } = await demoUser();
    const lists = await testDb.list.findMany({
      where: { ownerId: id },
      include: {
        tasks: { orderBy: { position: 'asc' }, include: { comments: true } },
        comments: true,
        categoryAssignments: { include: { category: true } },
      },
      orderBy: { title: 'asc' },
    });
    return {
      lists: lists.map((list) => ({
        title: list.title,
        dueDate: list.dueDate,
        fromTemplate: list.templateId !== null,
        category: list.categoryAssignments[0]?.category.name ?? null,
        comments: list.comments.map((c) => c.body),
        tasks: list.tasks.map((t) => [
          t.title,
          t.done,
          t.dueDate,
          t.comments.map((c) => c.body),
        ]),
      })),
      categories: (
        await testDb.category.findMany({ where: { ownerId: id } })
      ).map((c) => c.name),
      templates: (
        await testDb.listTemplate.findMany({ where: { ownerId: id } })
      ).map((t) => [t.title, t.recurrenceType, t.taskTitles]),
    };
  }

  describe('with the demo on', () => {
    beforeEach(() => boot(true));

    it('seeds the demo at boot when it has never been seeded', async () => {
      const content = await demoContent();
      expect(content.lists.map((l) => l.title)).toEqual([
        'Books to read',
        'Groceries',
        'Launch checklist',
        'Weekend trip',
        'Weekly review',
      ]);
      expect(content.lists.some((l) => l.fromTemplate)).toBe(true);
      expect(content.lists.flatMap((l) => l.tasks).some((t) => t[1])).toBe(
        true,
      );
      expect(content.lists.flatMap((l) => l.tasks).some((t) => !t[1])).toBe(
        true,
      );
      expect(content.categories.sort()).toEqual(['Home', 'Personal', 'Work']);
      expect(content.templates).toHaveLength(1);
      expect(content.lists.flatMap((l) => l.comments)).toHaveLength(1);
    });

    it('resets a dirty demo to its seed and leaves other Users alone', async () => {
      await demoService.reset(NOW);
      const seed = await demoContent();

      const aliceList = await graphql<{ createList: { id: string } }>(
        `
          mutation {
            createList(title: "Alice's own") {
              id
            }
          }
        `,
        alice,
      );
      const scribble = await graphql<{ createList: { id: string } }>(
        `
          mutation {
            createList(title: "Visitor scribble") {
              id
            }
          }
        `,
        demo,
      );
      await graphql(
        `
          mutation ($id: ID!) {
            createTask(listId: $id, title: "Visitor task") {
              id
            }
          }
        `,
        demo,
        { id: scribble.data!.createList.id },
      );
      await graphql(
        `
          mutation {
            createCategory(name: "Mine") {
              id
            }
          }
        `,
        demo,
      );
      await graphql(
        `
          mutation {
            updateLayout(layout: terminal) {
              id
            }
          }
        `,
        demo,
      );
      const { id: demoId } = await demoUser();
      await testDb.list.deleteMany({
        where: { ownerId: demoId, title: 'Groceries' },
      });

      await demoService.reset(NOW);

      expect(await demoContent()).toEqual(seed);
      expect((await demoUser()).layout).toBe('workspace');
      expect(await testDb.deletedAccount.count()).toBe(0);
      const openSession = await graphql<{ myLists: unknown[] }>(
        `
          {
            myLists {
              id
            }
          }
        `,
        { ...demo, 'x-user-signed-in-at': String(Date.now() - 60_000) },
      );
      expect(openSession.errors).toBeUndefined();
      expect(openSession.data!.myLists).toHaveLength(5);
      expect(
        await testDb.list.findUnique({
          where: { id: aliceList.data!.createList.id },
        }),
      ).not.toBeNull();
    });

    it('runs twice in a row and concurrently without failing or duplicating', async () => {
      await demoService.reset(NOW);
      const seed = await demoContent();

      await demoService.reset(NOW);
      expect(await demoContent()).toEqual(seed);

      await Promise.all([demoService.reset(NOW), demoService.reset(NOW)]);
      expect(await demoContent()).toEqual(seed);
    });

    it('resets while a visitor writes', async () => {
      await demoService.reset(NOW);
      const seed = await demoContent();

      const writes = Array.from({ length: 5 }, (_, i) =>
        graphql<{ createList: { id: string } }>(
          `mutation { createList(title: "During reset ${i}") { id } }`,
          demo,
        ),
      );
      const [, ...results] = await Promise.all([
        demoService.reset(NOW),
        ...writes,
      ]);
      expect(results.every((r) => !r.errors)).toBe(true);

      const after = await demoContent();
      expect(after.lists.filter((l) => !l.title.startsWith('During'))).toEqual(
        seed.lists,
      );
    });

    it.each([
      [
        'inviting to a List',
        `mutation($id: ID!) { inviteToList(listId: $id, email: "bob@example.com") { email } }`,
        'list',
      ],
      [
        'inviting to a template',
        `mutation($id: ID!) { inviteToTemplate(templateId: $id, email: "bob@example.com") { email } }`,
        'template',
      ],
      [
        'connecting Google Calendar',
        `mutation { connectGoogleCalendar(code: "c", redirectUri: "http://x.test") }`,
        null,
      ],
      ['deleting the account', `mutation { deleteAccount }`, null],
      [
        'syncing a List to Google Calendar',
        `mutation($id: ID!) { syncListToCalendar(listId: $id) }`,
        'list',
      ],
    ])('refuses %s to the demo', async (_name, mutation, target) => {
      const { id: ownerId } = await demoUser();
      const id =
        target === 'list'
          ? (await testDb.list.findFirstOrThrow({ where: { ownerId } })).id
          : target === 'template'
            ? (
                await testDb.listTemplate.findFirstOrThrow({
                  where: { ownerId },
                })
              ).id
            : undefined;

      const body = await graphql(mutation, demo, { id });

      expect(body.errors?.[0].extensions.code).toBe('FORBIDDEN');
      expect(await testDb.listShare.count()).toBe(0);
      expect(await testDb.templateCollaborator.count()).toBe(0);
      expect(await testDb.googleCalendarConnection.count()).toBe(0);
      expect(await testDb.deletedAccount.count()).toBe(0);
      expect(await testDb.list.count({ where: { ownerId } })).toBe(5);
    });

    it('tells the demo Calendar is not available', async () => {
      const body = await graphql<{ me: { googleCalendarAvailable: boolean } }>(
        `
          {
            me {
              email
              googleCalendarAvailable
            }
          }
        `,
        demo,
      );
      expect(body.data!.me).toEqual({
        email: 'demo@todolist.invalid',
        googleCalendarAvailable: false,
      });
    });

    it('answers an invitation to the demo address like any other .invalid one, and creates nothing', async () => {
      const list = await graphql<{ createList: { id: string } }>(
        `
          mutation {
            createList(title: "Shared") {
              id
            }
          }
        `,
        alice,
      );
      const invite = (email: string) =>
        graphql(
          `
            mutation ($id: ID!, $email: String!) {
              inviteToList(listId: $id, email: $email) {
                email
              }
            }
          `,
          alice,
          { id: list.data!.createList.id, email },
        );

      const toDemo = await invite('Demo@Todolist.invalid');
      const toOther = await invite('nobody@example.invalid');

      expect(toDemo.errors?.[0]).toEqual(toOther.errors?.[0]);
      expect(toDemo.errors?.[0].extensions.code).toBe('BAD_REQUEST');
      expect(await testDb.listShare.count()).toBe(0);
      expect(await testDb.user.count()).toBe(2);
    });

    it('never lets a real sign-in with the demo address reach the demo row', async () => {
      const body = await graphql(
        `
          {
            myLists {
              id
            }
          }
        `,
        {
          'x-user-id': 'real-sub',
          'x-user-email': 'demo@todolist.invalid',
        },
      );

      expect(body.errors?.[0].extensions.code).toBe('UNAUTHENTICATED');
      expect((await demoUser()).identitySub).toBe('todolist-demo');
      expect(await testDb.user.count()).toBe(1);
    });
  });

  describe('with an old invitation stub holding the demo address', () => {
    it('drops the stub and its invitation, and seeds a real demo row', async () => {
      process.env.DEMO_ENABLED = 'false';
      const owner = await testDb.user.create({
        data: { identitySub: 'owner-sub', email: 'owner@example.com' },
      });
      const list = await testDb.list.create({
        data: { ownerId: owner.id, title: 'Private' },
      });
      const stub = await testDb.user.create({
        data: { email: 'demo@todolist.invalid' },
      });
      await testDb.listShare.create({
        data: {
          listId: list.id,
          userId: stub.id,
          invitedEmail: 'demo@todolist.invalid',
        },
      });

      await boot(true);

      expect((await demoUser()).id).not.toBe(stub.id);
      expect(await testDb.listShare.count()).toBe(0);
      expect(
        await testDb.list.findUnique({ where: { id: list.id } }),
      ).not.toBeNull();
    });
  });

  describe('with the demo off', () => {
    beforeEach(() => boot(false));

    it('neither seeds nor admits the demo identity', async () => {
      const body = await graphql(
        `
          {
            myLists {
              id
            }
          }
        `,
        demo,
      );

      expect(body.errors?.[0].extensions.code).toBe('UNAUTHENTICATED');
      expect(await testDb.user.count()).toBe(0);
    });
  });
});
