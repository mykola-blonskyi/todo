import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { testDb } from './setup/db';
import { backendSecretHeader } from './setup/backend-secret';

interface GraphQLResponse<T> {
  data: T | null;
  errors?: { extensions: { code: string } }[];
}

describe('ListTemplate (GraphQL)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  function asUser(identitySub: string, email: string) {
    return { 'x-user-id': identitySub, 'x-user-email': email };
  }

  async function graphql<T>(query: string, headers: Record<string, string>) {
    const res = await request(app.getHttpServer())
      .post('/graphql')
      .set(backendSecretHeader)
      .set(headers)
      .send({ query });
    return res.body as GraphQLResponse<T>;
  }

  async function createListTemplate(
    headers: Record<string, string>,
    title: string,
  ) {
    const body = await graphql<{ createListTemplate: { id: string } }>(
      `mutation { createListTemplate(title: "${title}", taskTitles: ["Vacuum", "Dishes"], recurrenceType: weekly, weekDays: [1, 3, 5], timezone: "Europe/Kyiv") { id } }`,
      headers,
    );
    return body.data!.createListTemplate.id;
  }

  async function createCategory(headers: Record<string, string>, name: string) {
    const body = await graphql<{ createCategory: { id: string } }>(
      `mutation { createCategory(name: "${name}") { id } }`,
      headers,
    );
    return body.data!.createCategory.id;
  }

  it('creates a ListTemplate with the given fields', async () => {
    const owner = asUser('hub-1', 'owner@example.com');

    const body = await graphql<{
      createListTemplate: {
        title: string;
        taskTitles: string[];
        recurrenceType: string;
        weekDays: number[];
        status: string;
        timezone: string;
      };
    }>(
      `
        mutation {
          createListTemplate(
            title: "Weekly Cleaning"
            taskTitles: ["Vacuum", "Dishes"]
            recurrenceType: weekly
            weekDays: [1, 3, 5]
            timezone: "Europe/Kyiv"
          ) {
            title
            taskTitles
            recurrenceType
            weekDays
            status
            timezone
          }
        }
      `,
      owner,
    );

    expect(body.errors).toBeUndefined();
    expect(body.data?.createListTemplate).toEqual({
      title: 'Weekly Cleaning',
      taskTitles: ['Vacuum', 'Dishes'],
      recurrenceType: 'weekly',
      weekDays: [1, 3, 5],
      status: 'active',
      timezone: 'Europe/Kyiv',
    });
  });

  it('rejects an empty or blank title', async () => {
    const owner = asUser('hub-1', 'owner@example.com');

    const body = await graphql<{ createListTemplate: unknown }>(
      `
        mutation {
          createListTemplate(
            title: "   "
            taskTitles: []
            recurrenceType: daily
            timezone: "UTC"
          ) {
            id
          }
        }
      `,
      owner,
    );

    expect(body.data).toBeNull();
    expect(body.errors?.[0]).toBeDefined();
  });

  it("myListTemplates returns only the caller's own templates", async () => {
    const owner = asUser('hub-1', 'owner@example.com');
    const other = asUser('hub-2', 'other@example.com');
    await createListTemplate(owner, 'Mine');
    await createListTemplate(other, 'Theirs');

    const body = await graphql<{ myListTemplates: { title: string }[] }>(
      `
        query {
          myListTemplates {
            title
          }
        }
      `,
      owner,
    );

    expect(body.data?.myListTemplates).toEqual([{ title: 'Mine' }]);
  });

  it('listTemplate returns a single template for its owner', async () => {
    const owner = asUser('hub-1', 'owner@example.com');
    const id = await createListTemplate(owner, 'Weekly Cleaning');

    const body = await graphql<{ listTemplate: { id: string; title: string } }>(
      `query { listTemplate(id: "${id}") { id title } }`,
      owner,
    );

    expect(body.errors).toBeUndefined();
    expect(body.data?.listTemplate).toEqual({ id, title: 'Weekly Cleaning' });
  });

  it('denies listTemplate for a non-owner', async () => {
    const owner = asUser('hub-1', 'owner@example.com');
    const other = asUser('hub-2', 'other@example.com');
    const id = await createListTemplate(owner, 'Weekly Cleaning');

    const body = await graphql<{ listTemplate: unknown }>(
      `query { listTemplate(id: "${id}") { id } }`,
      other,
    );

    expect(body.data).toBeNull();
    expect(body.errors?.[0]).toBeDefined();
  });

  it('updates only the provided fields, leaving the rest untouched', async () => {
    const owner = asUser('hub-1', 'owner@example.com');
    const id = await createListTemplate(owner, 'Weekly Cleaning');

    const body = await graphql<{
      updateListTemplate: { title: string; taskTitles: string[] };
    }>(
      `mutation { updateListTemplate(id: "${id}", title: "Weekly Deep Clean") { title taskTitles } }`,
      owner,
    );

    expect(body.data?.updateListTemplate).toEqual({
      title: 'Weekly Deep Clean',
      taskTitles: ['Vacuum', 'Dishes'],
    });
  });

  it('denies updateListTemplate for a non-owner', async () => {
    const owner = asUser('hub-1', 'owner@example.com');
    const id = await createListTemplate(owner, 'Weekly Cleaning');

    const body = await graphql<{ updateListTemplate: unknown }>(
      `mutation { updateListTemplate(id: "${id}", title: "Hijacked") { title } }`,
      asUser('hub-2', 'other@example.com'),
    );

    expect(body.data).toBeNull();
    expect(body.errors?.[0]).toBeDefined();
  });

  describe('defaultCategoryId', () => {
    it('sets a default category on create', async () => {
      const owner = asUser('hub-1', 'owner@example.com');
      const categoryId = await createCategory(owner, 'Home');

      const body = await graphql<{
        createListTemplate: { defaultCategoryId: string | null };
      }>(
        `mutation { createListTemplate(title: "Weekly Cleaning", taskTitles: [], recurrenceType: daily, timezone: "UTC", defaultCategoryId: "${categoryId}") { defaultCategoryId } }`,
        owner,
      );

      expect(body.errors).toBeUndefined();
      expect(body.data?.createListTemplate.defaultCategoryId).toBe(categoryId);
    });

    it('sets and clears a default category via updateListTemplate', async () => {
      const owner = asUser('hub-1', 'owner@example.com');
      const categoryId = await createCategory(owner, 'Home');
      const id = await createListTemplate(owner, 'Weekly Cleaning');

      const setBody = await graphql<{
        updateListTemplate: { defaultCategoryId: string | null };
      }>(
        `mutation { updateListTemplate(id: "${id}", defaultCategoryId: "${categoryId}") { defaultCategoryId } }`,
        owner,
      );
      expect(setBody.errors).toBeUndefined();
      expect(setBody.data?.updateListTemplate.defaultCategoryId).toBe(
        categoryId,
      );

      const clearBody = await graphql<{
        updateListTemplate: { defaultCategoryId: string | null };
      }>(
        `mutation { updateListTemplate(id: "${id}", defaultCategoryId: null) { defaultCategoryId } }`,
        owner,
      );
      expect(clearBody.errors).toBeUndefined();
      expect(clearBody.data?.updateListTemplate.defaultCategoryId).toBeNull();
    });

    it("rejects a defaultCategoryId that isn't owned by the caller, on create", async () => {
      const owner = asUser('hub-1', 'owner@example.com');
      const other = asUser('hub-2', 'other@example.com');
      const otherCategoryId = await createCategory(other, 'Their Category');

      const body = await graphql<{ createListTemplate: unknown }>(
        `mutation { createListTemplate(title: "Weekly Cleaning", taskTitles: [], recurrenceType: daily, timezone: "UTC", defaultCategoryId: "${otherCategoryId}") { id } }`,
        owner,
      );

      expect(body.data).toBeNull();
      expect(body.errors?.[0]).toBeDefined();
    });

    it("rejects a defaultCategoryId that isn't owned by the caller, on update", async () => {
      const owner = asUser('hub-1', 'owner@example.com');
      const other = asUser('hub-2', 'other@example.com');
      const id = await createListTemplate(owner, 'Weekly Cleaning');
      const otherCategoryId = await createCategory(other, 'Their Category');

      const body = await graphql<{ updateListTemplate: unknown }>(
        `mutation { updateListTemplate(id: "${id}", defaultCategoryId: "${otherCategoryId}") { id } }`,
        owner,
      );

      expect(body.data).toBeNull();
      expect(body.errors?.[0]).toBeDefined();
    });

    it('is cleared, not blocked, when the referenced Category is later deleted', async () => {
      const owner = asUser('hub-1', 'owner@example.com');
      const categoryId = await createCategory(owner, 'Home');
      const id = await createListTemplate(owner, 'Weekly Cleaning');
      await graphql(
        `mutation { updateListTemplate(id: "${id}", defaultCategoryId: "${categoryId}") { id } }`,
        owner,
      );

      const deleteBody = await graphql<{ deleteCategory: boolean }>(
        `mutation { deleteCategory(id: "${categoryId}") }`,
        owner,
      );
      expect(deleteBody.errors).toBeUndefined();

      const template = await testDb.listTemplate.findUniqueOrThrow({
        where: { id },
      });
      expect(template.defaultCategoryId).toBeNull();
    });
  });

  it('pauses and resumes a ListTemplate for its owner', async () => {
    const owner = asUser('hub-1', 'owner@example.com');
    const id = await createListTemplate(owner, 'Weekly Cleaning');

    const paused = await graphql<{ pauseListTemplate: { status: string } }>(
      `mutation { pauseListTemplate(id: "${id}") { status } }`,
      owner,
    );
    expect(paused.data?.pauseListTemplate.status).toBe('paused');

    const resumed = await graphql<{ resumeListTemplate: { status: string } }>(
      `mutation { resumeListTemplate(id: "${id}") { status } }`,
      owner,
    );
    expect(resumed.data?.resumeListTemplate.status).toBe('active');
  });

  it('denies pauseListTemplate and resumeListTemplate for a non-owner', async () => {
    const owner = asUser('hub-1', 'owner@example.com');
    const id = await createListTemplate(owner, 'Weekly Cleaning');
    const other = asUser('hub-2', 'other@example.com');

    const pauseBody = await graphql<{ pauseListTemplate: unknown }>(
      `mutation { pauseListTemplate(id: "${id}") { status } }`,
      other,
    );
    expect(pauseBody.data).toBeNull();
    expect(pauseBody.errors?.[0]).toBeDefined();

    const resumeBody = await graphql<{ resumeListTemplate: unknown }>(
      `mutation { resumeListTemplate(id: "${id}") { status } }`,
      other,
    );
    expect(resumeBody.data).toBeNull();
    expect(resumeBody.errors?.[0]).toBeDefined();
  });

  it('deletes a ListTemplate for its owner', async () => {
    const owner = asUser('hub-1', 'owner@example.com');
    const id = await createListTemplate(owner, 'Weekly Cleaning');

    const deleteBody = await graphql<{ deleteListTemplate: boolean }>(
      `mutation { deleteListTemplate(id: "${id}") }`,
      owner,
    );
    expect(deleteBody.data?.deleteListTemplate).toBe(true);

    const listBody = await graphql<{ myListTemplates: unknown[] }>(
      `
        query {
          myListTemplates {
            id
          }
        }
      `,
      owner,
    );
    expect(listBody.data?.myListTemplates).toEqual([]);
  });

  it('denies deleteListTemplate for a non-owner', async () => {
    const owner = asUser('hub-1', 'owner@example.com');
    const id = await createListTemplate(owner, 'Weekly Cleaning');

    const body = await graphql<{ deleteListTemplate: unknown }>(
      `mutation { deleteListTemplate(id: "${id}") }`,
      asUser('hub-2', 'other@example.com'),
    );

    expect(body.data).toBeNull();
    expect(body.errors?.[0]).toBeDefined();
  });

  it('deleting a ListTemplate clears templateId on Lists it spawned, rather than cascading', async () => {
    const owner = asUser('hub-1', 'owner@example.com');
    const id = await createListTemplate(owner, 'Weekly Cleaning');

    // No spawning logic exists yet (that's a later ticket) - simulate a
    // spawned List directly to exercise the onDelete: SetNull FK from #39.
    const ownerRecord = await testDb.user.findUniqueOrThrow({
      where: { identitySub: 'hub-1' },
    });
    const spawnedList = await testDb.list.create({
      data: {
        title: 'Spawned occurrence',
        ownerId: ownerRecord.id,
        templateId: id,
      },
    });

    const deleteBody = await graphql<{ deleteListTemplate: boolean }>(
      `mutation { deleteListTemplate(id: "${id}") }`,
      owner,
    );
    expect(deleteBody.data?.deleteListTemplate).toBe(true);

    const survivedList = await testDb.list.findUniqueOrThrow({
      where: { id: spawnedList.id },
    });
    expect(survivedList.templateId).toBeNull();
  });

  describe('template invitations (Rule 14)', () => {
    const collaborator = asUser('hub-2', 'collab@example.com');

    async function invite(
      owner: Record<string, string>,
      templateId: string,
      email: string,
    ) {
      return graphql<{
        inviteToTemplate: { userId: string; email: string; status: string };
      }>(
        `mutation { inviteToTemplate(templateId: "${templateId}", email: "${email}") { userId email status } }`,
        owner,
      );
    }

    async function templateSharing(
      owner: Record<string, string>,
      templateId: string,
    ) {
      const body = await graphql<{
        listTemplate: {
          collaborators: { id: string; name: string | null }[];
          invitations: { userId: string; email: string; status: string }[];
        };
      }>(
        `query { listTemplate(id: "${templateId}") { collaborators { id name } invitations { userId email status } } }`,
        owner,
      );
      return body.data!.listTemplate;
    }

    async function pendingTemplateInvites(headers: Record<string, string>) {
      const body = await graphql<{
        pendingTemplateInvites: {
          id: string;
          status: string;
          template: { id: string; title: string };
        }[];
      }>(
        `
          query {
            pendingTemplateInvites {
              id
              status
              template {
                id
                title
              }
            }
          }
        `,
        headers,
      );
      return body.data!.pendingTemplateInvites;
    }

    it('lists the invitee as a pending invitation until they accept, then as a collaborator', async () => {
      const owner = asUser('hub-1', 'owner@example.com');
      const id = await createListTemplate(owner, 'Weekly Cleaning');

      const invited = await invite(owner, id, 'collab@example.com');
      expect(invited.errors).toBeUndefined();
      const userId = invited.data!.inviteToTemplate.userId;
      expect(await templateSharing(owner, id)).toEqual({
        collaborators: [],
        invitations: [
          { userId, email: 'collab@example.com', status: 'pending' },
        ],
      });

      const [pending] = await pendingTemplateInvites(
        asUser('hub-2', 'collab@example.com'),
      );
      expect(pending).toMatchObject({
        status: 'pending',
        template: { id, title: 'Weekly Cleaning' },
      });

      const accepted = await graphql<{
        acceptTemplateInvite: { status: string; respondedAt: string | null };
      }>(
        `mutation { acceptTemplateInvite(inviteId: "${pending.id}") { status respondedAt } }`,
        { ...collaborator, 'x-user-name': 'Collab' },
      );
      expect(accepted.data!.acceptTemplateInvite.status).toBe('accepted');
      expect(accepted.data!.acceptTemplateInvite.respondedAt).not.toBeNull();
      expect(await pendingTemplateInvites(collaborator)).toEqual([]);
      expect(await templateSharing(owner, id)).toEqual({
        collaborators: [{ id: userId, name: 'Collab' }],
        invitations: [],
      });

      const removed = await graphql<{ removeTemplateCollaborator: boolean }>(
        `mutation { removeTemplateCollaborator(templateId: "${id}", targetUserId: "${userId}") }`,
        owner,
      );
      expect(removed.data!.removeTemplateCollaborator).toBe(true);
      expect(await templateSharing(owner, id)).toEqual({
        collaborators: [],
        invitations: [],
      });
    });

    it('lets only the invitee answer, and only once', async () => {
      const owner = asUser('hub-1', 'owner@example.com');
      const id = await createListTemplate(owner, 'Weekly Cleaning');
      await invite(owner, id, 'collab@example.com');
      const [pending] = await pendingTemplateInvites(collaborator);

      for (const headers of [owner, asUser('hub-3', 'other@example.com')]) {
        const body = await graphql(
          `mutation { acceptTemplateInvite(inviteId: "${pending.id}") { id } }`,
          headers,
        );
        expect(body.errors?.[0].extensions.code).toBe('NOT_FOUND');
      }

      await graphql(
        `mutation { declineTemplateInvite(inviteId: "${pending.id}") { id } }`,
        collaborator,
      );
      const again = await graphql(
        `mutation { acceptTemplateInvite(inviteId: "${pending.id}") { id } }`,
        collaborator,
      );
      expect(again.errors?.[0].extensions.code).toBe('CONFLICT');
    });

    it('denies inviteToTemplate and removeTemplateCollaborator for a non-owner', async () => {
      const owner = asUser('hub-1', 'owner@example.com');
      const other = asUser('hub-3', 'other@example.com');
      const id = await createListTemplate(owner, 'Weekly Cleaning');
      const invited = await invite(owner, id, 'collab@example.com');

      const inviteBody = await invite(other, id, 'x@example.com');
      expect(inviteBody.data).toBeNull();
      expect(inviteBody.errors?.[0].extensions.code).toBe('NOT_FOUND');

      const removeBody = await graphql<{ removeTemplateCollaborator: unknown }>(
        `mutation { removeTemplateCollaborator(templateId: "${id}", targetUserId: "${invited.data!.inviteToTemplate.userId}") }`,
        other,
      );
      expect(removeBody.data).toBeNull();
      expect(removeBody.errors?.[0].extensions.code).toBe('NOT_FOUND');
    });

    it('denies removing a collaborator who was never added', async () => {
      const owner = asUser('hub-1', 'owner@example.com');
      const id = await createListTemplate(owner, 'Weekly Cleaning');

      const body = await graphql<{ removeTemplateCollaborator: unknown }>(
        `mutation { removeTemplateCollaborator(templateId: "${id}", targetUserId: "00000000-0000-0000-0000-000000000000") }`,
        owner,
      );

      expect(body.data).toBeNull();
      expect(body.errors?.[0]).toBeDefined();
    });
  });

  describe('recurrence validation', () => {
    async function create(owner: Record<string, string>, args: string) {
      return graphql<{ createListTemplate: { id: string } | null }>(
        `mutation { createListTemplate(title: "T", taskTitles: ["Vacuum"], ${args}) { id } }`,
        owner,
      );
    }

    it('rejects a timezone that is not a real IANA zone', async () => {
      const owner = asUser('hub-1', 'owner@example.com');

      const body = await create(
        owner,
        'recurrenceType: daily, timezone: "Mars/Olympus"',
      );

      expect(body.data).toBeNull();
      expect(body.errors?.[0]).toBeDefined();
      expect(await testDb.listTemplate.count()).toBe(0);
    });

    it.each([
      ['weekly with no weekDays', 'recurrenceType: weekly, weekDays: []'],
      ['a weekDay outside 0..6', 'recurrenceType: weekly, weekDays: [7]'],
      ['a repeated weekDay', 'recurrenceType: weekly, weekDays: [1, 1]'],
      ['monthly with no dayOfMonth', 'recurrenceType: monthly'],
      ['dayOfMonth of 0', 'recurrenceType: monthly, dayOfMonth: 0'],
      ['dayOfMonth past 31', 'recurrenceType: monthly, dayOfMonth: 32'],
      ['everyNDays with no intervalDays', 'recurrenceType: everyNDays'],
      [
        'a non-positive intervalDays',
        'recurrenceType: everyNDays, intervalDays: -1',
      ],
      ['a non-positive streakDays', 'recurrenceType: daily, streakDays: 0'],
    ])('rejects %s', async (_name, args) => {
      const owner = asUser('hub-1', 'owner@example.com');

      const body = await create(owner, `${args}, timezone: "UTC"`);

      expect(body.data).toBeNull();
      expect(body.errors?.[0]).toBeDefined();
      expect(await testDb.listTemplate.count()).toBe(0);
    });

    it('rejects an update that leaves the row in a state it would reject on create', async () => {
      const owner = asUser('hub-1', 'owner@example.com');
      const id = await createListTemplate(owner, 'Weekly');

      const body = await graphql<{ updateListTemplate: unknown }>(
        `mutation { updateListTemplate(id: "${id}", recurrenceType: monthly) { id } }`,
        owner,
      );

      expect(body.data).toBeNull();
      expect(body.errors?.[0]).toBeDefined();
      const row = await testDb.listTemplate.findUniqueOrThrow({
        where: { id },
      });
      expect(row.recurrenceType).toBe('weekly');
    });

    it('accepts an update that supplies the fields the new recurrenceType needs', async () => {
      const owner = asUser('hub-1', 'owner@example.com');
      const id = await createListTemplate(owner, 'Weekly');

      const body = await graphql<{
        updateListTemplate: { recurrenceType: string; dayOfMonth: number };
      }>(
        `mutation { updateListTemplate(id: "${id}", recurrenceType: monthly, dayOfMonth: 15) { recurrenceType dayOfMonth } }`,
        owner,
      );

      expect(body.errors).toBeUndefined();
      expect(body.data?.updateListTemplate.recurrenceType).toBe('monthly');
      expect(body.data?.updateListTemplate.dayOfMonth).toBe(15);
    });
  });
});
