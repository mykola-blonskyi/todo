import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import type { User } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { LIMITS, MAX_BULK_IDS } from '../src/limits';
import { OccurrencesService } from '../src/occurrences/occurrences.service';
import { UsersService } from '../src/users/users.service';
import { testDb } from './setup/db';
import { backendSecretHeader } from './setup/backend-secret';

interface GraphQLResponse<T> {
  data: T | null;
  errors?: { message: string; extensions: Record<string, unknown> }[];
}

const OWNER = { 'x-user-id': 'hub-1', 'x-user-email': 'owner@example.com' };
const OTHER = { 'x-user-id': 'hub-2', 'x-user-email': 'other@example.com' };

const DAILY = 'recurrenceType: daily, timezone: "UTC"';

describe('Rule 30 limits and request hardening', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  async function graphql<T = Record<string, { id: string }>>(
    query: string,
    variables: Record<string, unknown> = {},
    headers: Record<string, string> = OWNER,
  ) {
    const res = await request(app.getHttpServer())
      .post('/graphql')
      .set(backendSecretHeader)
      .set(headers)
      .send({ query, variables });
    return res.body as GraphQLResponse<T>;
  }

  function seedOwner() {
    return testDb.user.create({
      data: { identitySub: 'hub-1', email: 'owner@example.com' },
    });
  }

  async function seedList(ownerId: string, tasks = 0, title = 'List') {
    const list = await testDb.list.create({ data: { ownerId, title } });
    await testDb.task.createMany({
      data: Array.from({ length: tasks }, (_, position) => ({
        listId: list.id,
        title: `Task ${position}`,
        position,
      })),
    });
    return list;
  }

  function seedTemplate(ownerId: string, taskTitles: string[] = []) {
    return testDb.listTemplate.create({
      data: {
        ownerId,
        title: 'Template',
        taskTitles,
        recurrenceType: 'daily',
        timezone: 'UTC',
      },
    });
  }

  function expectLimit(body: GraphQLResponse<unknown>, limit: string) {
    expect(body.errors).toHaveLength(1);
    expect(body.errors![0].extensions).toMatchObject({
      code: 'LIMIT_REACHED',
      limit,
    });
  }

  // At exactly the limit passes, one character over is refused.
  async function expectLengthCap(
    run: (value: string) => Promise<GraphQLResponse<unknown>>,
    limit: 'titleLength' | 'commentLength',
    char = 'a',
  ) {
    const atLimit = await run(char.repeat(LIMITS[limit]));
    expect(atLimit.errors).toBeUndefined();
    expectLimit(await run(char.repeat(LIMITS[limit] + 1)), limit);
  }

  describe('length caps', () => {
    it('List title, on create and rename', async () => {
      await expectLengthCap(
        (t) =>
          graphql(
            `
              mutation ($t: String!) {
                createList(title: $t) {
                  id
                }
              }
            `,
            { t },
          ),
        'titleLength',
      );
      const list = await seedList((await testDb.user.findFirstOrThrow()).id);
      await expectLengthCap(
        (t) =>
          graphql(
            `
              mutation ($id: ID!, $t: String!) {
                renameList(id: $id, title: $t) {
                  id
                }
              }
            `,
            {
              id: list.id,
              t,
            },
          ),
        'titleLength',
      );
    });

    it('Task title, on create and update', async () => {
      const list = await seedList((await seedOwner()).id);
      await expectLengthCap(
        (t) =>
          graphql(
            `
              mutation ($l: ID!, $t: String!) {
                createTask(listId: $l, title: $t) {
                  id
                }
              }
            `,
            { l: list.id, t },
          ),
        'titleLength',
      );
      const task = await testDb.task.findFirstOrThrow();
      await expectLengthCap(
        (t) =>
          graphql(
            `
              mutation ($id: ID!, $t: String) {
                updateTask(id: $id, title: $t) {
                  id
                }
              }
            `,
            {
              id: task.id,
              t,
            },
          ),
        'titleLength',
      );
    });

    it('ListTemplate title, on create and update', async () => {
      await expectLengthCap(
        (t) =>
          graphql(
            `mutation($t: String!) { createListTemplate(title: $t, taskTitles: [], ${DAILY}) { id } }`,
            { t },
          ),
        'titleLength',
      );
      const template = await testDb.listTemplate.findFirstOrThrow();
      await expectLengthCap(
        (t) =>
          graphql(
            `
              mutation ($id: ID!, $t: String) {
                updateListTemplate(id: $id, title: $t) {
                  id
                }
              }
            `,
            { id: template.id, t },
          ),
        'titleLength',
      );
    });

    it('checklist entry, on create and update', async () => {
      await expectLengthCap(
        (t) =>
          graphql(
            `mutation($t: String!) { createListTemplate(title: "T", taskTitles: ["ok", $t], ${DAILY}) { id } }`,
            { t },
          ),
        'titleLength',
      );
      const template = await testDb.listTemplate.findFirstOrThrow();
      await expectLengthCap(
        (t) =>
          graphql(
            `
              mutation ($id: ID!, $t: String!) {
                updateListTemplate(id: $id, taskTitles: [$t]) {
                  id
                }
              }
            `,
            { id: template.id, t },
          ),
        'titleLength',
        'b',
      );
    });

    it('Category name, on create and rename', async () => {
      await expectLengthCap(
        (n) =>
          graphql(
            `
              mutation ($n: String!) {
                createCategory(name: $n) {
                  id
                }
              }
            `,
            { n },
          ),
        'titleLength',
      );
      const created = await graphql<{ createCategory: { id: string } }>(`
        mutation {
          createCategory(name: "short") {
            id
          }
        }
      `);
      await expectLengthCap(
        (n) =>
          graphql(
            `
              mutation ($id: ID!, $n: String!) {
                renameCategory(id: $id, name: $n) {
                  id
                }
              }
            `,
            {
              id: created.data!.createCategory.id,
              n,
            },
          ),
        'titleLength',
        'b',
      );
    });

    it('Comment body', async () => {
      const list = await seedList((await seedOwner()).id);
      await expectLengthCap(
        (b) =>
          graphql(
            `
              mutation ($l: ID!, $b: String!) {
                addComment(listId: $l, body: $b) {
                  id
                }
              }
            `,
            {
              l: list.id,
              b,
            },
          ),
        'commentLength',
      );
    });
  });

  describe('count caps', () => {
    const createTask = (listId: string) =>
      graphql(
        `
          mutation ($l: ID!) {
            createTask(listId: $l, title: "New") {
              id
            }
          }
        `,
        {
          l: listId,
        },
      );

    it('tasksPerList', async () => {
      const list = await seedList(
        (await seedOwner()).id,
        LIMITS.tasksPerList - 1,
      );

      expect((await createTask(list.id)).errors).toBeUndefined();
      expectLimit(await createTask(list.id), 'tasksPerList');
    });

    it('listsPerUser, archived Lists not counted', async () => {
      const owner = await seedOwner();
      await testDb.list.createMany({
        data: Array.from({ length: LIMITS.listsPerUser - 1 }, (_, i) => ({
          ownerId: owner.id,
          title: `List ${i}`,
        })),
      });
      await testDb.list.createMany({
        data: Array.from({ length: 5 }, (_, i) => ({
          ownerId: owner.id,
          title: `Archived ${i}`,
          archivedAt: new Date(),
        })),
      });
      const createList = () =>
        graphql(`
          mutation {
            createList(title: "New") {
              id
            }
          }
        `);

      expect((await createList()).errors).toBeUndefined();
      expectLimit(await createList(), 'listsPerUser');
    });

    it('templatesPerUser', async () => {
      const owner = await seedOwner();
      for (let i = 0; i < LIMITS.templatesPerUser - 1; i++) {
        await seedTemplate(owner.id);
      }
      const create = () =>
        graphql(
          `mutation { createListTemplate(title: "T", taskTitles: [], ${DAILY}) { id } }`,
        );

      expect((await create()).errors).toBeUndefined();
      expectLimit(await create(), 'templatesPerUser');
    });

    it('checklistEntries, on create and update', async () => {
      const entries = (n: number) =>
        Array.from({ length: n }, (_, i) => `E${i}`);
      const create = (taskTitles: string[]) =>
        graphql<{ createListTemplate: { id: string } }>(
          `mutation($e: [String!]!) { createListTemplate(title: "T", taskTitles: $e, ${DAILY}) { id } }`,
          { e: taskTitles },
        );

      const atLimit = await create(entries(LIMITS.checklistEntries));
      expect(atLimit.errors).toBeUndefined();
      expectLimit(
        await create(entries(LIMITS.checklistEntries + 1)),
        'checklistEntries',
      );

      const update = await graphql(
        `
          mutation ($id: ID!, $e: [String!]) {
            updateListTemplate(id: $id, taskTitles: $e) {
              id
            }
          }
        `,
        {
          id: atLimit.data!.createListTemplate.id,
          e: entries(LIMITS.checklistEntries + 1),
        },
      );
      expectLimit(update, 'checklistEntries');
    });

    it('parallel creates at the boundary end exactly at the cap', async () => {
      const list = await seedList(
        (await seedOwner()).id,
        LIMITS.tasksPerList - 2,
      );

      const results = await Promise.all(
        Array.from({ length: 5 }, () => createTask(list.id)),
      );

      expect(results.filter((r) => !r.errors)).toHaveLength(2);
      for (const refused of results.filter((r) => r.errors)) {
        expectLimit(refused, 'tasksPerList');
      }
      const tasks = await testDb.task.findMany({ where: { listId: list.id } });
      expect(tasks).toHaveLength(LIMITS.tasksPerList);
      expect(new Set(tasks.map((t) => t.position)).size).toBe(
        LIMITS.tasksPerList,
      );
    });
  });

  describe('content already over a limit', () => {
    it('stays readable, deletable and can shrink', async () => {
      const owner = await seedOwner();
      const longTitle = 'L'.repeat(250);
      const list = await seedList(owner.id, LIMITS.tasksPerList + 1, longTitle);

      const read = await graphql<{
        list: { title: string; tasks: { id: string }[] };
      }>(
        `
          query ($id: ID!) {
            list(id: $id) {
              title
              tasks {
                id
              }
            }
          }
        `,
        { id: list.id },
      );
      expect(read.data!.list.title).toBe(longTitle);
      expect(read.data!.list.tasks).toHaveLength(LIMITS.tasksPerList + 1);

      const deleted = await graphql(
        `
          mutation ($id: ID!) {
            deleteTask(id: $id)
          }
        `,
        {
          id: read.data!.list.tasks[0].id,
        },
      );
      expect(deleted.errors).toBeUndefined();
      // Still at the cap after one delete: nothing new fits.
      expectLimit(
        await graphql(
          `
            mutation ($l: ID!) {
              createTask(listId: $l, title: "New") {
                id
              }
            }
          `,
          {
            l: list.id,
          },
        ),
        'tasksPerList',
      );

      const dueDate = await graphql(
        `
          mutation ($id: ID!) {
            updateListDueDate(id: $id, dueDate: "2026-03-10") {
              id
            }
          }
        `,
        { id: list.id },
      );
      expect(dueDate.errors).toBeUndefined();
      const renamed = await graphql(
        `
          mutation ($id: ID!) {
            renameList(id: $id, title: "Short") {
              id
            }
          }
        `,
        { id: list.id },
      );
      expect(renamed.errors).toBeUndefined();
    });

    it('a Task or ListTemplate keeps its over-limit title through other edits', async () => {
      const owner = await seedOwner();
      const longTitle = 'L'.repeat(250);
      const list = await seedList(owner.id);
      const task = await testDb.task.create({
        data: { listId: list.id, title: longTitle },
      });
      const template = await testDb.listTemplate.update({
        where: { id: (await seedTemplate(owner.id)).id },
        data: { title: longTitle },
      });

      const taskEdit = await graphql(
        `
          mutation ($id: ID!, $t: String) {
            updateTask(id: $id, title: $t, dueDate: "2026-03-10") {
              id
            }
          }
        `,
        { id: task.id, t: longTitle },
      );
      expect(taskEdit.errors).toBeUndefined();
      const templateEdit = await graphql(
        `
          mutation ($id: ID!, $t: String) {
            updateListTemplate(id: $id, title: $t, taskTitles: ["A"]) {
              id
            }
          }
        `,
        { id: template.id, t: longTitle },
      );
      expect(templateEdit.errors).toBeUndefined();
      expectLimit(
        await graphql(
          `
            mutation ($id: ID!, $t: String) {
              updateTask(id: $id, title: $t) {
                id
              }
            }
          `,
          { id: task.id, t: `${longTitle}!` },
        ),
        'titleLength',
      );
    });

    it('a template over the checklist limits can be saved as is and shrunk', async () => {
      const owner = await seedOwner();
      const longEntry = 'E'.repeat(250);
      const entries = [
        longEntry,
        ...Array.from({ length: LIMITS.checklistEntries }, (_, i) => `E${i}`),
      ];
      const template = await seedTemplate(owner.id, entries);
      const update = (e: string[]) =>
        graphql(
          `
            mutation ($id: ID!, $e: [String!]) {
              updateListTemplate(id: $id, taskTitles: $e) {
                id
              }
            }
          `,
          { id: template.id, e },
        );

      expect((await update([...entries].reverse())).errors).toBeUndefined();
      expectLimit(
        await update([...entries.slice(1), 'N'.repeat(201)]),
        'titleLength',
      );
      expect(
        (await update(entries.slice(0, LIMITS.checklistEntries))).errors,
      ).toBeUndefined();
      expectLimit(await update(entries), 'checklistEntries');
    });
  });

  it('the spawn cron skips an owner at the List limit and still spawns for others', async () => {
    const full = await seedOwner();
    const other = await testDb.user.create({
      data: { identitySub: 'hub-2', email: 'other@example.com' },
    });
    await testDb.list.createMany({
      data: Array.from({ length: LIMITS.listsPerUser }, (_, i) => ({
        ownerId: full.id,
        title: `List ${i}`,
      })),
    });
    await testDb.list.createMany({
      data: Array.from({ length: LIMITS.listsPerUser }, (_, i) => ({
        ownerId: other.id,
        title: `Archived ${i}`,
        archivedAt: new Date(),
      })),
    });
    const skipped = await seedTemplate(full.id, ['Vacuum']);
    const spawning = await seedTemplate(other.id, ['Vacuum']);

    const spawned = await app
      .get(OccurrencesService)
      .spawnAllDueOccurrences(new Date('2026-03-10T09:00:00.000Z'));

    expect(spawned.map((l) => l.templateId)).toEqual([spawning.id]);
    expect(await testDb.list.count({ where: { ownerId: full.id } })).toBe(
      LIMITS.listsPerUser,
    );
    const untouched = await testDb.listTemplate.findUniqueOrThrow({
      where: { id: skipped.id },
    });
    expect(untouched.lastSpawnedAt).toBeNull();
  });

  describe('requests per minute', () => {
    it('counts every aliased top-level field and throttles per User', async () => {
      // No database: the test is about the guard, and 301 parallel upserts
      // of one row would only test Postgres.
      jest
        .spyOn(app.get(UsersService), 'findOrCreateByIdentity')
        .mockResolvedValue({ id: 'user' } as User);
      const fields = Array.from(
        { length: LIMITS.requestsPerMinute + 1 },
        (_, i) => `a${i}: me { id }`,
      ).join(' ');

      const burst = await graphql(`{ ${fields} }`);
      // `me` is non-null, so one refused field nulls data: one error means
      // the other 300 ran.
      expectLimit(burst, 'requestsPerMinute');

      expectLimit(
        await graphql(`
          {
            me {
              id
            }
          }
        `),
        'requestsPerMinute',
      );
      expect(
        (
          await graphql(
            `
              {
                me {
                  id
                }
              }
            `,
            {},
            OTHER,
          )
        ).errors,
      ).toBeUndefined();
    });
  });

  describe('one request cannot multiply work', () => {
    it('refuses a batched array body', async () => {
      const res = await request(app.getHttpServer())
        .post('/graphql')
        .set(backendSecretHeader)
        .set(OWNER)
        .send([{ query: '{ me { id } }' }, { query: '{ me { id } }' }]);

      expect(res.status).toBe(400);
      expect(Array.isArray(res.body)).toBe(false);
    });

    it('fails validation for an operation over the field cap', async () => {
      // 501 aliases of two fields each: 1002 fields.
      const fields = Array.from(
        { length: 501 },
        (_, i) => `a${i}: me { id }`,
      ).join(' ');

      const body = await graphql(`{ ${fields} }`);

      expect(body.data).toBeUndefined();
      expect(body.errors![0].extensions.code).toBe('GRAPHQL_VALIDATION_FAILED');
      expect(body.errors![0].message).toContain('more than 1000 fields');
    });

    it(`refuses a bulk delete of more than ${MAX_BULK_IDS} ids`, async () => {
      const ids = Array.from({ length: MAX_BULK_IDS + 1 }, (_, i) => `id-${i}`);

      const body = await graphql(
        `
          mutation ($ids: [ID!]!) {
            deleteLists(ids: $ids) {
              deletedIds
            }
          }
        `,
        { ids },
      );

      expect(body.errors![0].message).toContain(`At most ${MAX_BULK_IDS} ids`);
    });
  });

  describe('backend secret', () => {
    const post = () => request(app.getHttpServer()).post('/graphql').set(OWNER);
    const refusal = {
      errors: [
        {
          message: 'Missing backend secret',
          extensions: { code: 'UNAUTHENTICATED' },
        },
      ],
    };

    it('answers 401 without it, before Apollo parses anything', async () => {
      const res = await post().send({ query: '{ not valid graphql' });

      expect(res.status).toBe(401);
      expect(res.body).toEqual(refusal);
    });

    it('answers 401 to a wrong one', async () => {
      const res = await post()
        .set('x-backend-secret', 'wrong-secret')
        .send({ query: '{ me { id } }' });

      expect(res.status).toBe(401);
      expect(res.body).toEqual(refusal);
    });

    it('covers every path Apollo serves under /graphql', async () => {
      const res = await request(app.getHttpServer())
        .post('/graphql/x')
        .set(OWNER)
        .send({ query: '{ me { id } }' });

      expect(res.status).toBe(401);
      expect(res.body).toEqual(refusal);
    });

    it('leaves /health open for the container healthcheck', async () => {
      await request(app.getHttpServer()).get('/health').expect(200);
    });
  });
});
