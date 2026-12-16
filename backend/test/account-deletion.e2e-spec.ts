import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { AccountService } from '../src/account/account.service';
import { GoogleCalendarApiClient } from '../src/google-calendar/google-calendar-api.client';
import { encryptToken } from '../src/google-calendar/token-encryption';
import { testDb } from './setup/db';
import { backendSecretHeader } from './setup/backend-secret';

interface GraphQLResponse<T> {
  data: T | null;
  errors?: { message: string; extensions: { code: string } }[];
}

const HOUR_MS = 60 * 60 * 1000;

function session(sub: string, email: string, signedInAt = Date.now()) {
  return {
    'x-user-id': sub,
    'x-user-email': email,
    'x-user-signed-in-at': String(signedInAt),
  };
}

const alice = session('alice-sub', 'alice@example.com', Date.now() - HOUR_MS);
const bob = session('bob-sub', 'bob@example.com');

async function until(check: () => boolean) {
  for (let i = 0; i < 100 && !check(); i++) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  expect(check()).toBe(true);
}

function connection(prefix: string) {
  return {
    accessToken: encryptToken(`${prefix}-access`),
    refreshToken: encryptToken(`${prefix}-refresh`),
    expiresAt: new Date(Date.now() + HOUR_MS),
    scope: 'https://www.googleapis.com/auth/calendar.events.owned',
  };
}

// Alice holds a row of every kind, on her own things and on Bob's; Bob holds
// rows on hers and has things of his own that must survive her.
async function seed() {
  const a = await testDb.user.create({
    data: { identitySub: 'alice-sub', email: 'alice@example.com' },
  });
  const b = await testDb.user.create({
    data: { identitySub: 'bob-sub', email: 'bob@example.com' },
  });
  const stub = await testDb.user.create({
    data: { email: 'carol@example.com' },
  });

  const aliceCategory = await testDb.category.create({
    data: { ownerId: a.id, name: 'Home' },
  });
  const bobCategory = await testDb.category.create({
    data: { ownerId: b.id, name: 'Work' },
  });
  const aliceTemplate = await testDb.listTemplate.create({
    data: {
      ownerId: a.id,
      title: 'Weekly',
      recurrenceType: 'daily',
      timezone: 'UTC',
      defaultCategoryId: aliceCategory.id,
      templateCollaborators: {
        create: [
          { userId: b.id, invitedEmail: b.email, status: 'accepted' },
          { userId: stub.id, invitedEmail: stub.email },
        ],
      },
    },
  });
  const bobTemplate = await testDb.listTemplate.create({
    data: {
      ownerId: b.id,
      title: 'Standup',
      recurrenceType: 'daily',
      timezone: 'UTC',
      templateCollaborators: {
        create: { userId: a.id, invitedEmail: a.email, status: 'accepted' },
      },
    },
  });

  const shared = await testDb.list.create({
    data: {
      ownerId: a.id,
      title: 'Shared with Bob',
      templateId: aliceTemplate.id,
      shares: {
        create: { userId: b.id, invitedEmail: b.email, status: 'accepted' },
      },
      tasks: { create: { title: 'Milk' } },
    },
    include: { tasks: true },
  });
  await testDb.list.create({
    data: {
      ownerId: a.id,
      title: 'Invited Carol',
      shares: { create: { userId: stub.id, invitedEmail: stub.email } },
    },
  });
  const bobs = await testDb.list.create({
    data: {
      ownerId: b.id,
      title: 'Bob own',
      shares: {
        create: { userId: a.id, invitedEmail: a.email, status: 'accepted' },
      },
      tasks: { create: { title: 'Eggs' } },
    },
    include: { tasks: true },
  });

  await testDb.comment.createMany({
    data: [
      { authorId: a.id, listId: shared.id, body: 'mine' },
      { authorId: b.id, taskId: shared.tasks[0].id, body: 'bob on alice' },
      { authorId: a.id, listId: bobs.id, body: 'alice on bob' },
      { authorId: a.id, taskId: bobs.tasks[0].id, body: 'alice on task' },
      { authorId: b.id, listId: bobs.id, body: 'bob own' },
    ],
  });
  await testDb.listCategoryAssignment.createMany({
    data: [
      { userId: a.id, listId: shared.id, categoryId: aliceCategory.id },
      { userId: a.id, listId: bobs.id, categoryId: aliceCategory.id },
      { userId: b.id, listId: shared.id, categoryId: bobCategory.id },
      { userId: b.id, listId: bobs.id, categoryId: bobCategory.id },
    ],
  });
  await testDb.googleCalendarConnection.create({
    data: { userId: a.id, ...connection('alice') },
  });
  await testDb.googleCalendarConnection.create({
    data: { userId: b.id, ...connection('bob') },
  });
  await testDb.calendarSync.createMany({
    data: [
      { userId: a.id, listId: shared.id, googleEventId: 'a-on-shared' },
      { userId: b.id, listId: shared.id, googleEventId: 'b-on-shared' },
      { userId: a.id, listId: bobs.id, googleEventId: 'a-on-bobs' },
      { userId: b.id, listId: bobs.id, googleEventId: 'b-on-bobs' },
    ].map((sync) => ({ ...sync, googleCalendarId: 'primary' })),
  });
  await testDb.invitationSend.create({ data: { senderId: a.id } });

  return { a, b, bobs, bobTemplate, bobCategory };
}

async function counts() {
  return {
    users: await testDb.user.count(),
    lists: await testDb.list.count(),
    tasks: await testDb.task.count(),
    shares: await testDb.listShare.count(),
    comments: await testDb.comment.count(),
    syncs: await testDb.calendarSync.count(),
    connections: await testDb.googleCalendarConnection.count(),
    templates: await testDb.listTemplate.count(),
    collaborators: await testDb.templateCollaborator.count(),
    categories: await testDb.category.count(),
    assignments: await testDb.listCategoryAssignment.count(),
    sends: await testDb.invitationSend.count(),
    tombstones: await testDb.deletedAccount.count(),
  };
}

describe('Account deletion (GraphQL)', () => {
  let app: INestApplication<App>;
  let deleteEvent: jest.Mock;
  let revoke: jest.SpyInstance;

  beforeEach(async () => {
    deleteEvent = jest.fn().mockResolvedValue(undefined);
    // Only the token revocation reaches `fetch` here.
    revoke = jest
      .spyOn(global, 'fetch')
      .mockImplementation(() => Promise.resolve(new Response('{}')));

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(GoogleCalendarApiClient)
      .useValue({ upsertEvent: jest.fn(), deleteEvent })
      .compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
    jest.restoreAllMocks();
  });

  async function graphql<T>(query: string, headers: Record<string, string>) {
    const res = await request(app.getHttpServer())
      .post('/graphql')
      .set(backendSecretHeader)
      .set(headers)
      .send({ query });
    return res.body as GraphQLResponse<T>;
  }

  const deleteAccount = (headers: Record<string, string>) =>
    graphql<{ deleteAccount: boolean }>(
      `
        mutation {
          deleteAccount
        }
      `,
      headers,
    );

  it('counts the Lists other people will lose: owned, with an accepted share', async () => {
    await seed();

    const body = await graphql<{ me: { ownedSharedListCount: number } }>(
      `
        query {
          me {
            ownedSharedListCount
          }
        }
      `,
      alice,
    );

    // Not the List whose only invitation is still pending.
    expect(body.data?.me.ownedSharedListCount).toBe(1);
  });

  it('removes every row of the account and leaves other Users their own data', async () => {
    const { a, b, bobs, bobTemplate, bobCategory } = await seed();

    const body = await deleteAccount(alice);

    expect(body.errors).toBeUndefined();
    expect(body.data?.deleteAccount).toBe(true);
    expect(await counts()).toEqual({
      users: 1, // Bob; Carol's placeholder held only Alice's invitations
      lists: 1,
      tasks: 1,
      shares: 0,
      comments: 1,
      syncs: 1,
      connections: 1,
      templates: 1,
      collaborators: 0,
      categories: 1,
      assignments: 1,
      sends: 0,
      tombstones: 1,
    });
    expect(await testDb.user.findUnique({ where: { id: a.id } })).toBeNull();
    expect(
      await testDb.list.findUniqueOrThrow({
        where: { id: bobs.id },
        include: { tasks: true, comments: true, calendarSyncs: true },
      }),
    ).toMatchObject({
      ownerId: b.id,
      tasks: [{ title: 'Eggs' }],
      comments: [{ authorId: b.id, body: 'bob own' }],
      calendarSyncs: [{ userId: b.id, googleEventId: 'b-on-bobs' }],
    });
    expect(
      await testDb.listTemplate.findUnique({ where: { id: bobTemplate.id } }),
    ).not.toBeNull();
    expect(
      await testDb.category.findUnique({ where: { id: bobCategory.id } }),
    ).not.toBeNull();
  });

  it('deletes the events of the Lists that go and the User own, then revokes the grant', async () => {
    await seed();

    await deleteAccount(alice);
    await until(() => revoke.mock.calls.length === 1);

    expect(deleteEvent.mock.calls.sort()).toEqual(
      [
        ['alice-access', 'a-on-shared'],
        ['alice-access', 'a-on-bobs'],
        ['bob-access', 'b-on-shared'],
      ].sort(),
    );
    const [url, init] = revoke.mock.calls[0] as [
      string,
      { body: URLSearchParams },
    ];
    expect(url).toBe('https://oauth2.googleapis.com/revoke');
    expect(init.body.get('token')).toBe('alice-refresh');
  });

  it('is not blocked when Google fails', async () => {
    await seed();
    deleteEvent.mockRejectedValue(new Error('Google is down'));
    revoke.mockRejectedValue(new Error('Google is down'));

    const body = await deleteAccount(alice);

    expect(body.data?.deleteAccount).toBe(true);
    expect(
      await testDb.user.findUnique({ where: { identitySub: 'alice-sub' } }),
    ).toBeNull();
    await until(() => revoke.mock.calls.length === 1);
    expect(deleteEvent).toHaveBeenCalledTimes(3);
  });

  it('leaves everything when a statement in the middle fails', async () => {
    await seed();
    const before = await counts();
    await testDb.$executeRawUnsafe(`
      CREATE FUNCTION refuse() RETURNS trigger AS $$
      BEGIN RAISE EXCEPTION 'refused'; END $$ LANGUAGE plpgsql`);
    await testDb.$executeRawUnsafe(
      `CREATE TRIGGER refuse BEFORE DELETE ON categories FOR EACH ROW EXECUTE FUNCTION refuse()`,
    );

    try {
      const body = await deleteAccount(alice);
      expect(body.data).toBeNull();
    } finally {
      await testDb.$executeRawUnsafe(`DROP TRIGGER refuse ON categories`);
      await testDb.$executeRawUnsafe(`DROP FUNCTION refuse`);
    }

    expect(await counts()).toEqual(before);
    expect(deleteEvent).not.toHaveBeenCalled();
    expect(revoke).not.toHaveBeenCalled();
  });

  it('refuses a session from before the deletion, and a new sign-in starts empty', async () => {
    await seed();
    await deleteAccount(alice);

    const legacy = { ...alice, 'x-user-signed-in-at': '' };
    for (const old of [alice, legacy]) {
      const body = await graphql(
        `
          query {
            me {
              id
            }
          }
        `,
        old,
      );
      expect(body.errors?.[0].extensions.code).toBe('ACCOUNT_DELETED');
    }
    expect(
      await testDb.user.findUnique({ where: { identitySub: 'alice-sub' } }),
    ).toBeNull();

    const fresh = session('alice-sub', 'alice@example.com');
    const body = await graphql<{
      me: { email: string };
      myLists: unknown[];
      myCategories: unknown[];
      myListTemplates: unknown[];
      pendingInvites: unknown[];
    }>(
      `
        query {
          me {
            email
          }
          myLists {
            id
          }
          myCategories {
            id
          }
          myListTemplates {
            id
          }
          pendingInvites {
            id
          }
        }
      `,
      fresh,
    );
    expect(body.data).toEqual({
      me: { email: 'alice@example.com' },
      myLists: [],
      myCategories: [],
      myListTemplates: [],
      pendingInvites: [],
    });
  });

  it('treats the deleted address like any unregistered one', async () => {
    const { bobs } = await seed();
    await deleteAccount(alice);

    const invited = await graphql<{
      inviteToList: { email: string; status: string };
    }>(
      `mutation { inviteToList(listId: "${bobs.id}", email: "alice@example.com") { email status } }`,
      bob,
    );
    expect(invited.data?.inviteToList).toEqual({
      email: 'alice@example.com',
      status: 'pending',
    });
    expect(
      await testDb.user.findUniqueOrThrow({
        where: { email: 'alice@example.com' },
      }),
    ).toMatchObject({ identitySub: null });

    const body = await graphql<{ pendingInvites: unknown[] }>(
      `
        query {
          pendingInvites {
            id
          }
        }
      `,
      session('alice-sub', 'alice@example.com'),
    );
    expect(body.data?.pendingInvites).toHaveLength(1);
  });

  it('prunes tombstones once no session from before them can be valid', async () => {
    await testDb.deletedAccount.createMany({
      data: [
        { identitySub: 'old', deletedAt: new Date(Date.now() - 49 * HOUR_MS) },
        { identitySub: 'recent', deletedAt: new Date() },
      ],
    });

    await app.get(AccountService).pruneDeletedAccounts();

    expect(await testDb.deletedAccount.findMany()).toEqual([
      expect.objectContaining({ identitySub: 'recent' }),
    ]);
  });
});
