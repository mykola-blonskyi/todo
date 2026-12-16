import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { GoogleCalendarApiClient } from '../src/google-calendar/google-calendar-api.client';
import { testDb } from './setup/db';
import { stubHubProjectMembers } from './setup/hub';
import { backendSecretHeader } from './setup/backend-secret';

interface GraphQLResponse<T> {
  data: T | null;
  errors?: { extensions: { code: string } }[];
}

const HUB_MEMBERS = [
  {
    hubUserId: 'collaborator-1',
    email: 'collaborator@example.com',
    name: 'Collaborator',
  },
  { hubUserId: 'collaborator-a', email: 'a@example.com', name: 'Collaborator' },
  { hubUserId: 'collaborator-b', email: 'b@example.com', name: 'Collaborator' },
];

// The Google OAuth token endpoint is also `fetch`, unrelated to the hub
// roster - routed through the roster's fallback so both keep working.
function mockTokenExchange(body: unknown, ok = true) {
  return stubHubProjectMembers(HUB_MEMBERS, () =>
    Promise.resolve(
      new Response(JSON.stringify(body), { status: ok ? 200 : 400 }),
    ),
  );
}

describe('Calendar sync (GraphQL)', () => {
  let app: INestApplication<App>;
  let upsertEvent: jest.Mock;
  let deleteEvent: jest.Mock;

  beforeEach(async () => {
    process.env.GOOGLE_CALENDAR_VERIFIED = 'true';
    upsertEvent = jest.fn().mockResolvedValue({
      eventId: 'event-1',
      calendarId: 'primary',
    });
    deleteEvent = jest.fn().mockResolvedValue(undefined);

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(GoogleCalendarApiClient)
      .useValue({ upsertEvent, deleteEvent })
      .compile();

    app = moduleFixture.createNestApplication();
    await app.init();
    stubHubProjectMembers(HUB_MEMBERS);
  });

  afterEach(async () => {
    delete process.env.GOOGLE_CALENDAR_VERIFIED;
    await app.close();
    jest.restoreAllMocks();
  });

  function asUser(identitySub: string, email: string) {
    return {
      'x-user-id': identitySub,
      'x-user-email': email,
      cookie: `authjs.session-token=${identitySub}-session`,
    };
  }

  async function graphql<T>(query: string, headers: Record<string, string>) {
    const res = await request(app.getHttpServer())
      .post('/graphql')
      .set(backendSecretHeader)
      .set(headers)
      .send({ query });
    return res.body as GraphQLResponse<T>;
  }

  async function createList(headers: Record<string, string>, title: string) {
    const body = await graphql<{ createList: { id: string } }>(
      `mutation { createList(title: "${title}") { id } }`,
      headers,
    );
    return body.data!.createList.id;
  }

  async function setDueDate(
    headers: Record<string, string>,
    listId: string,
    dueDate: string,
  ) {
    await graphql(
      `mutation { updateListDueDate(id: "${listId}", dueDate: "${dueDate}T00:00:00.000Z") { id } }`,
      headers,
    );
  }

  async function createTask(
    headers: Record<string, string>,
    listId: string,
    title: string,
  ) {
    const body = await graphql<{ createTask: { id: string } }>(
      `mutation { createTask(listId: "${listId}", title: "${title}") { id } }`,
      headers,
    );
    return body.data!.createTask.id;
  }

  async function connectGoogleCalendar(headers: Record<string, string>) {
    mockTokenExchange({
      access_token: 'plain-access-token',
      refresh_token: 'plain-refresh-token',
      expires_in: 3600,
      scope: 'https://www.googleapis.com/auth/calendar.events.owned',
    });
    await graphql(
      `
        mutation {
          connectGoogleCalendar(
            code: "auth-code"
            redirectUri: "https://example.com/callback"
          )
        }
      `,
      headers,
    );
    stubHubProjectMembers(HUB_MEMBERS);
  }

  async function deleteList(headers: Record<string, string>, listId: string) {
    return graphql<{ deleteList: boolean }>(
      `mutation { deleteList(id: "${listId}") }`,
      headers,
    );
  }

  async function inviteAndAccept(
    owner: Record<string, string>,
    listId: string,
    collaborator: Record<string, string>,
  ) {
    const listShare = await graphql<{ inviteToList: { id: string } }>(
      `mutation {inviteToList(listId: "${listId}", candidate: {
        hubUserId: "${collaborator['x-user-id']}",
        email: "${collaborator['x-user-email']}",
        name: "Collaborator",
        image: null
      }) {id}}`,
      owner,
    );
    await graphql(
      `mutation {acceptInvite(shareId: "${listShare.data!.inviteToList.id}") {id}}`,
      collaborator,
    );
  }

  it('rejects syncing a List with no due date', async () => {
    const owner = asUser('owner-1', 'owner@example.com');
    const listId = await createList(owner, 'Groceries');
    await connectGoogleCalendar(owner);

    const body = await graphql<{ syncListToCalendar: boolean }>(
      `mutation { syncListToCalendar(listId: "${listId}") }`,
      owner,
    );

    expect(body.data).toBeNull();
    expect(body.errors?.[0]).toBeDefined();
    expect(upsertEvent).not.toHaveBeenCalled();
  });

  it('syncs a List as a single event with a checklist of every Task', async () => {
    const owner = asUser('owner-1', 'owner@example.com');
    const listId = await createList(owner, 'Groceries');
    await setDueDate(owner, listId, '2026-09-01');
    const milkId = await createTask(owner, listId, 'Milk');
    await createTask(owner, listId, 'Eggs');
    await connectGoogleCalendar(owner);

    await graphql(`mutation { toggleTaskDone(id: "${milkId}") { id } }`, owner);

    const body = await graphql<{ syncListToCalendar: boolean }>(
      `mutation { syncListToCalendar(listId: "${listId}") }`,
      owner,
    );

    expect(body.errors).toBeUndefined();
    expect(body.data?.syncListToCalendar).toBe(true);
    expect(upsertEvent).toHaveBeenCalledTimes(1);
    expect(upsertEvent).toHaveBeenCalledWith('plain-access-token', {
      eventId: undefined,
      summary: 'Groceries',
      description: '☑ Milk\n☐ Eggs',
      dueDate: '2026-09-01',
    });

    const user = await testDb.user.findUniqueOrThrow({
      where: { identitySub: 'owner-1' },
    });
    const sync = await testDb.calendarSync.findUniqueOrThrow({
      where: { userId_listId: { userId: user.id, listId } },
    });
    expect(sync).toMatchObject({
      googleEventId: 'event-1',
      googleCalendarId: 'primary',
    });
  });

  it('re-syncing updates the same event instead of creating a duplicate', async () => {
    const owner = asUser('owner-1', 'owner@example.com');
    const listId = await createList(owner, 'Groceries');
    await setDueDate(owner, listId, '2026-09-01');
    await createTask(owner, listId, 'Milk');
    await connectGoogleCalendar(owner);

    await graphql(
      `mutation { syncListToCalendar(listId: "${listId}") }`,
      owner,
    );
    await createTask(owner, listId, 'Eggs');

    const body = await graphql<{ syncListToCalendar: boolean }>(
      `mutation { syncListToCalendar(listId: "${listId}") }`,
      owner,
    );

    expect(body.errors).toBeUndefined();
    expect(upsertEvent).toHaveBeenCalledTimes(2);
    expect(upsertEvent).toHaveBeenLastCalledWith('plain-access-token', {
      eventId: 'event-1',
      summary: 'Groceries',
      description: '☐ Milk\n☐ Eggs',
      dueDate: '2026-09-01',
    });

    const user = await testDb.user.findUniqueOrThrow({
      where: { identitySub: 'owner-1' },
    });
    const syncs = await testDb.calendarSync.findMany({
      where: { userId: user.id, listId },
    });
    expect(syncs).toHaveLength(1);
  });

  it('marking a Task done has no effect on the CalendarSync row (Rule 9 retired)', async () => {
    const owner = asUser('owner-1', 'owner@example.com');
    const listId = await createList(owner, 'Groceries');
    await setDueDate(owner, listId, '2026-09-01');
    const taskId = await createTask(owner, listId, 'Milk');
    await connectGoogleCalendar(owner);
    await graphql(
      `mutation { syncListToCalendar(listId: "${listId}") }`,
      owner,
    );

    const user = await testDb.user.findUniqueOrThrow({
      where: { identitySub: 'owner-1' },
    });
    const before = await testDb.calendarSync.findUniqueOrThrow({
      where: { userId_listId: { userId: user.id, listId } },
    });

    await graphql(`mutation { toggleTaskDone(id: "${taskId}") { id } }`, owner);

    const after = await testDb.calendarSync.findUniqueOrThrow({
      where: { userId_listId: { userId: user.id, listId } },
    });
    expect(after).toEqual(before);
    expect(upsertEvent).toHaveBeenCalledTimes(1);
  });

  it('denies syncing for a user with no access to the List', async () => {
    const owner = asUser('owner-1', 'owner@example.com');
    const listId = await createList(owner, 'Groceries');
    await setDueDate(owner, listId, '2026-09-01');
    const stranger = asUser('stranger-1', 'stranger@example.com');
    await connectGoogleCalendar(stranger);

    const body = await graphql<{ syncListToCalendar: boolean }>(
      `mutation { syncListToCalendar(listId: "${listId}") }`,
      stranger,
    );

    expect(body.data).toBeNull();
    expect(body.errors?.[0]).toBeDefined();
    expect(upsertEvent).not.toHaveBeenCalled();
  });

  it('rejects syncing when the caller has not connected Google Calendar', async () => {
    const owner = asUser('owner-1', 'owner@example.com');
    const listId = await createList(owner, 'Groceries');
    await setDueDate(owner, listId, '2026-09-01');

    const body = await graphql<{ syncListToCalendar: boolean }>(
      `mutation { syncListToCalendar(listId: "${listId}") }`,
      owner,
    );

    expect(body.data).toBeNull();
    expect(body.errors?.[0]).toBeDefined();
    expect(upsertEvent).not.toHaveBeenCalled();
  });

  it("an accepted collaborator can sync using their own connection, independently of the owner's", async () => {
    const owner = asUser('owner-1', 'owner@example.com');
    const listId = await createList(owner, 'Groceries');
    await setDueDate(owner, listId, '2026-09-01');
    await createTask(owner, listId, 'Milk');

    const collaborator = asUser('collaborator-1', 'collaborator@example.com');
    await inviteAndAccept(owner, listId, collaborator);
    await connectGoogleCalendar(collaborator);

    const body = await graphql<{ syncListToCalendar: boolean }>(
      `mutation { syncListToCalendar(listId: "${listId}") }`,
      collaborator,
    );

    expect(body.errors).toBeUndefined();
    expect(body.data?.syncListToCalendar).toBe(true);

    const ownerUser = await testDb.user.findUniqueOrThrow({
      where: { identitySub: 'owner-1' },
    });
    const ownerSync = await testDb.calendarSync.findUnique({
      where: { userId_listId: { userId: ownerUser.id, listId } },
    });
    expect(ownerSync).toBeNull();
  });

  it('refreshes an expired access token before syncing', async () => {
    const owner = asUser('owner-1', 'owner@example.com');
    const listId = await createList(owner, 'Groceries');
    await setDueDate(owner, listId, '2026-09-01');
    await createTask(owner, listId, 'Milk');
    await connectGoogleCalendar(owner);

    const user = await testDb.user.findUniqueOrThrow({
      where: { identitySub: 'owner-1' },
    });
    await testDb.googleCalendarConnection.update({
      where: { userId: user.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    mockTokenExchange({
      access_token: 'refreshed-access-token',
      expires_in: 3600,
      scope: 'https://www.googleapis.com/auth/calendar.events.owned',
    });

    const body = await graphql<{ syncListToCalendar: boolean }>(
      `mutation { syncListToCalendar(listId: "${listId}") }`,
      owner,
    );

    expect(body.errors).toBeUndefined();
    expect(upsertEvent).toHaveBeenCalledWith(
      'refreshed-access-token',
      expect.anything(),
    );
  });

  describe('cascade cleanup on List deletion', () => {
    it("deletes every user's synced Calendar event before deleting the List", async () => {
      const owner = asUser('owner-1', 'owner@example.com');
      const listId = await createList(owner, 'Groceries');
      await setDueDate(owner, listId, '2026-09-01');

      const collaborator = asUser('collaborator-1', 'collaborator@example.com');
      await inviteAndAccept(owner, listId, collaborator);

      await connectGoogleCalendar(owner);
      upsertEvent.mockResolvedValueOnce({
        eventId: 'owner-event',
        calendarId: 'primary',
      });
      await graphql(
        `mutation { syncListToCalendar(listId: "${listId}") }`,
        owner,
      );

      await connectGoogleCalendar(collaborator);
      upsertEvent.mockResolvedValueOnce({
        eventId: 'collaborator-event',
        calendarId: 'primary',
      });
      await graphql(
        `mutation { syncListToCalendar(listId: "${listId}") }`,
        collaborator,
      );

      const body = await deleteList(owner, listId);

      expect(body.errors).toBeUndefined();
      expect(body.data?.deleteList).toBe(true);
      expect(deleteEvent).toHaveBeenCalledTimes(2);
      expect(deleteEvent).toHaveBeenCalledWith(
        'plain-access-token',
        'owner-event',
      );
      expect(deleteEvent).toHaveBeenCalledWith(
        'plain-access-token',
        'collaborator-event',
      );

      const list = await testDb.list.findUnique({ where: { id: listId } });
      expect(list).toBeNull();
      const syncs = await testDb.calendarSync.findMany({ where: { listId } });
      expect(syncs).toHaveLength(0);
    });

    it('deletes the List even when the Calendar cleanup call fails', async () => {
      const owner = asUser('owner-1', 'owner@example.com');
      const listId = await createList(owner, 'Groceries');
      await setDueDate(owner, listId, '2026-09-01');
      await connectGoogleCalendar(owner);
      await graphql(
        `mutation { syncListToCalendar(listId: "${listId}") }`,
        owner,
      );

      deleteEvent.mockRejectedValueOnce(new Error('Google API down'));

      const body = await deleteList(owner, listId);

      expect(body.errors).toBeUndefined();
      expect(body.data?.deleteList).toBe(true);

      const list = await testDb.list.findUnique({ where: { id: listId } });
      expect(list).toBeNull();
    });

    it('deleting a List with no synced events at all still succeeds', async () => {
      const owner = asUser('owner-1', 'owner@example.com');
      const listId = await createList(owner, 'Groceries');

      const body = await deleteList(owner, listId);

      expect(body.errors).toBeUndefined();
      expect(body.data?.deleteList).toBe(true);
      expect(deleteEvent).not.toHaveBeenCalled();
    });

    it('runs the cleanup once per List in a bulk delete, skipping the ones that fail', async () => {
      const owner = asUser('owner-1', 'owner@example.com');
      const other = asUser('other-1', 'other@example.com');
      await connectGoogleCalendar(owner);
      await connectGoogleCalendar(other);

      const first = await createList(owner, 'Groceries');
      const second = await createList(owner, 'Chores');
      const theirs = await createList(other, 'Not yours');
      for (const [listId, headers, eventId] of [
        [first, owner, 'first-event'],
        [second, owner, 'second-event'],
        [theirs, other, 'their-event'],
      ] as const) {
        await setDueDate(headers, listId, '2026-09-01');
        upsertEvent.mockResolvedValueOnce({
          eventId,
          calendarId: 'primary',
        });
        await graphql(
          `mutation { syncListToCalendar(listId: "${listId}") }`,
          headers,
        );
      }

      const body = await graphql<{
        deleteLists: { deletedIds: string[]; failedIds: string[] };
      }>(
        `mutation { deleteLists(ids: ["${first}", "${theirs}", "${second}"]) { deletedIds failedIds } }`,
        owner,
      );

      expect(body.errors).toBeUndefined();
      expect(body.data?.deleteLists.deletedIds.sort()).toEqual(
        [first, second].sort(),
      );
      expect(body.data?.deleteLists.failedIds).toEqual([theirs]);

      expect(deleteEvent).toHaveBeenCalledTimes(2);
      expect(deleteEvent).toHaveBeenCalledWith(
        'plain-access-token',
        'first-event',
      );
      expect(deleteEvent).toHaveBeenCalledWith(
        'plain-access-token',
        'second-event',
      );
      expect(deleteEvent).not.toHaveBeenCalledWith(
        'plain-access-token',
        'their-event',
      );
    });

    it('a failed Calendar call on one List does not stop the rest of a bulk delete', async () => {
      const owner = asUser('owner-1', 'owner@example.com');
      await connectGoogleCalendar(owner);
      const first = await createList(owner, 'Groceries');
      const second = await createList(owner, 'Chores');
      for (const [listId, eventId] of [
        [first, 'first-event'],
        [second, 'second-event'],
      ] as const) {
        await setDueDate(owner, listId, '2026-09-01');
        upsertEvent.mockResolvedValueOnce({ eventId, calendarId: 'primary' });
        await graphql(
          `mutation { syncListToCalendar(listId: "${listId}") }`,
          owner,
        );
      }

      deleteEvent.mockRejectedValueOnce(new Error('Google API down'));

      const body = await graphql<{
        deleteLists: { deletedIds: string[]; failedIds: string[] };
      }>(
        `mutation { deleteLists(ids: ["${first}", "${second}"]) { deletedIds failedIds } }`,
        owner,
      );

      expect(body.data?.deleteLists.deletedIds.sort()).toEqual(
        [first, second].sort(),
      );
      expect(body.data?.deleteLists.failedIds).toEqual([]);
      expect(
        await testDb.list.findMany({ where: { id: { in: [first, second] } } }),
      ).toHaveLength(0);
    });
  });

  describe('cascade cleanup on collaborator removal/leaving', () => {
    async function meId(headers: Record<string, string>) {
      const body = await graphql<{ me: { id: string } }>(
        `
          query {
            me {
              id
            }
          }
        `,
        headers,
      );
      return body.data!.me.id;
    }

    it("removing a collaborator deletes only that collaborator's synced event", async () => {
      const owner = asUser('owner-1', 'owner@example.com');
      const listId = await createList(owner, 'Groceries');
      await setDueDate(owner, listId, '2026-09-01');

      const collaboratorA = asUser('collaborator-a', 'a@example.com');
      const collaboratorB = asUser('collaborator-b', 'b@example.com');
      await inviteAndAccept(owner, listId, collaboratorA);
      await inviteAndAccept(owner, listId, collaboratorB);

      await connectGoogleCalendar(collaboratorA);
      upsertEvent.mockResolvedValueOnce({
        eventId: 'a-event',
        calendarId: 'primary',
      });
      await graphql(
        `mutation { syncListToCalendar(listId: "${listId}") }`,
        collaboratorA,
      );

      await connectGoogleCalendar(collaboratorB);
      upsertEvent.mockResolvedValueOnce({
        eventId: 'b-event',
        calendarId: 'primary',
      });
      await graphql(
        `mutation { syncListToCalendar(listId: "${listId}") }`,
        collaboratorB,
      );

      const targetUserId = await meId(collaboratorA);
      const body = await graphql<{ removeCollaborator: boolean }>(
        `mutation { removeCollaborator(listId: "${listId}", targetUserId: "${targetUserId}") }`,
        owner,
      );

      expect(body.errors).toBeUndefined();
      expect(body.data?.removeCollaborator).toBe(true);
      expect(deleteEvent).toHaveBeenCalledTimes(1);
      expect(deleteEvent).toHaveBeenCalledWith('plain-access-token', 'a-event');

      const aUser = await testDb.user.findUniqueOrThrow({
        where: { identitySub: 'collaborator-a' },
      });
      const bUser = await testDb.user.findUniqueOrThrow({
        where: { identitySub: 'collaborator-b' },
      });
      expect(
        await testDb.calendarSync.findUnique({
          where: { userId_listId: { userId: aUser.id, listId } },
        }),
      ).toBeNull();
      expect(
        await testDb.calendarSync.findUnique({
          where: { userId_listId: { userId: bUser.id, listId } },
        }),
      ).not.toBeNull();
    });

    it("leaving a List deletes only the leaving user's synced event", async () => {
      const owner = asUser('owner-1', 'owner@example.com');
      const listId = await createList(owner, 'Groceries');
      await setDueDate(owner, listId, '2026-09-01');

      const collaborator = asUser('collaborator-1', 'collaborator@example.com');
      await inviteAndAccept(owner, listId, collaborator);

      await connectGoogleCalendar(owner);
      upsertEvent.mockResolvedValueOnce({
        eventId: 'owner-event',
        calendarId: 'primary',
      });
      await graphql(
        `mutation { syncListToCalendar(listId: "${listId}") }`,
        owner,
      );

      await connectGoogleCalendar(collaborator);
      upsertEvent.mockResolvedValueOnce({
        eventId: 'collaborator-event',
        calendarId: 'primary',
      });
      await graphql(
        `mutation { syncListToCalendar(listId: "${listId}") }`,
        collaborator,
      );

      const body = await graphql<{ leaveList: boolean }>(
        `mutation { leaveList(listId: "${listId}") }`,
        collaborator,
      );

      expect(body.errors).toBeUndefined();
      expect(body.data?.leaveList).toBe(true);
      expect(deleteEvent).toHaveBeenCalledTimes(1);
      expect(deleteEvent).toHaveBeenCalledWith(
        'plain-access-token',
        'collaborator-event',
      );

      const ownerUser = await testDb.user.findUniqueOrThrow({
        where: { identitySub: 'owner-1' },
      });
      expect(
        await testDb.calendarSync.findUnique({
          where: { userId_listId: { userId: ownerUser.id, listId } },
        }),
      ).not.toBeNull();
    });

    it('removal succeeds even when the mocked Calendar delete call fails', async () => {
      const owner = asUser('owner-1', 'owner@example.com');
      const listId = await createList(owner, 'Groceries');
      await setDueDate(owner, listId, '2026-09-01');

      const collaborator = asUser('collaborator-1', 'collaborator@example.com');
      await inviteAndAccept(owner, listId, collaborator);
      await connectGoogleCalendar(collaborator);
      await graphql(
        `mutation { syncListToCalendar(listId: "${listId}") }`,
        collaborator,
      );

      deleteEvent.mockRejectedValueOnce(new Error('Google API down'));

      const targetUserId = await meId(collaborator);
      const body = await graphql<{ removeCollaborator: boolean }>(
        `mutation { removeCollaborator(listId: "${listId}", targetUserId: "${targetUserId}") }`,
        owner,
      );

      expect(body.errors).toBeUndefined();
      expect(body.data?.removeCollaborator).toBe(true);

      const collaboratorUser = await testDb.user.findUniqueOrThrow({
        where: { identitySub: 'collaborator-1' },
      });
      expect(
        await testDb.calendarSync.findUnique({
          where: {
            userId_listId: { userId: collaboratorUser.id, listId },
          },
        }),
      ).toBeNull();
    });

    it('removing a collaborator who never synced is a no-op for Calendar cleanup', async () => {
      const owner = asUser('owner-1', 'owner@example.com');
      const listId = await createList(owner, 'Groceries');
      const collaborator = asUser('collaborator-1', 'collaborator@example.com');
      await inviteAndAccept(owner, listId, collaborator);

      const targetUserId = await meId(collaborator);
      const body = await graphql<{ removeCollaborator: boolean }>(
        `mutation { removeCollaborator(listId: "${listId}", targetUserId: "${targetUserId}") }`,
        owner,
      );

      expect(body.errors).toBeUndefined();
      expect(body.data?.removeCollaborator).toBe(true);
      expect(deleteEvent).not.toHaveBeenCalled();
    });
  });
});
