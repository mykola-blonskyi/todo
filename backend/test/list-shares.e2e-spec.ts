import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import request from 'supertest';
import { ListShareStatus } from '@prisma/client';
import { testDb } from './setup/db';
import { backendSecretHeader } from './setup/backend-secret';

interface GraphQLResponse<T> {
  data: T | null;
  errors?: { extensions: { code: string } }[];
}

describe('List Sharing (GraphQL)', () => {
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

  async function createList(headers: Record<string, string>, title: string) {
    const body = await graphql<{ createList: { id: string } }>(
      `mutation {createList(title: "${title}") {id}}`,
      headers,
    );

    return body.data!.createList.id;
  }

  async function getOwnerAndList() {
    const owner = asUser('owner-1', 'owner@example.com');
    const listId = await createList(owner, 'Groceries');

    return { owner, listId };
  }

  async function userIdOf(headers: Record<string, string>) {
    const user = await testDb.user.findUniqueOrThrow({
      where: { identitySub: headers['x-user-id'] },
    });
    return user.id;
  }

  // Invites by email and returns the ListShare id the invitee answers with.
  async function inviteShareId(
    owner: Record<string, string>,
    listId: string,
    email: string,
  ) {
    const body = await graphql<{ inviteToList: { userId: string } }>(
      `mutation {inviteToList(listId: "${listId}", email: "${email}") {userId}}`,
      owner,
    );
    const share = await testDb.listShare.findUniqueOrThrow({
      where: {
        listId_userId: { listId, userId: body.data!.inviteToList.userId },
      },
    });
    return share.id;
  }

  // Lists and ListTemplates share one invite path (Rules 4, 14, 30), so every
  // rule below is checked against both.
  const TARGETS = {
    List: {
      invite: 'inviteToList(listId',
      read: 'list',
      pending: 'pendingInvites',
      decline: 'declineInvite(shareId',
      remove: 'removeCollaborator(listId',
    },
    Template: {
      invite: 'inviteToTemplate(templateId',
      read: 'listTemplate',
      pending: 'pendingTemplateInvites',
      decline: 'declineTemplateInvite(inviteId',
      remove: 'removeTemplateCollaborator(templateId',
    },
  } as const;
  type Target = keyof typeof TARGETS;

  interface Invitation {
    userId: string;
    email: string;
    status: string;
  }

  async function createTarget(owner: Record<string, string>, target: Target) {
    if (target === 'List') {
      return createList(owner, 'Groceries');
    }
    const body = await graphql<{ createListTemplate: { id: string } }>(
      `
        mutation {
          createListTemplate(
            title: "Chores"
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
    return body.data!.createListTemplate.id;
  }

  async function inviteTo(
    owner: Record<string, string>,
    target: Target,
    id: string,
    email: string,
  ) {
    const body = await graphql<{ invite: Invitation }>(
      `mutation {invite: ${TARGETS[target].invite}: "${id}", email: ${JSON.stringify(email)}) {userId email status}}`,
      owner,
    );
    return {
      invitation: body.data?.invite,
      code: body.errors?.[0].extensions.code,
    };
  }

  async function invitationsOf(
    owner: Record<string, string>,
    target: Target,
    id: string,
  ) {
    const body = await graphql<{ read: { invitations: Invitation[] } }>(
      `query {read: ${TARGETS[target].read}(id: "${id}") {invitations {userId email status}}}`,
      owner,
    );
    return body.data!.read.invitations;
  }

  async function declineAll(invitee: Record<string, string>, target: Target) {
    const body = await graphql<{ pending: { id: string }[] }>(
      `query {pending: ${TARGETS[target].pending} {id}}`,
      invitee,
    );
    for (const { id } of body.data!.pending) {
      await graphql(
        `mutation {${TARGETS[target].decline}: "${id}") {id}}`,
        invitee,
      );
    }
  }

  describe('inviting by email (inviteToList / inviteToTemplate)', () => {
    it.each(Object.keys(TARGETS) as Target[])(
      'answers the same for a registered, an unregistered and a mixed-case address (%s)',
      async (target) => {
        const owner = asUser('owner-1', 'owner@example.com');
        const id = await createTarget(owner, target);
        await graphql(
          `
            query {
              me {
                id
              }
            }
          `,
          {
            ...asUser('carol-sub', 'carol@example.com'),
            'x-user-name': 'Carol',
            'x-user-image': 'https://example.test/carol.png',
          },
        );

        const results: Invitation[] = [];
        for (const email of [
          'carol@example.com',
          'dave@example.com',
          '  Bob@Example.COM ',
        ]) {
          const { invitation, code } = await inviteTo(owner, target, id, email);
          expect(code).toBeUndefined();
          results.push(invitation!);
        }

        expect(results).toEqual(
          ['carol@example.com', 'dave@example.com', 'bob@example.com'].map(
            (email, i) => ({
              userId: results[i].userId,
              email,
              status: 'pending',
            }),
          ),
        );
        expect(await invitationsOf(owner, target, id)).toEqual(results);

        const withName = await graphql(
          `query {${TARGETS[target].read}(id: "${id}") {invitations {name image}}}`,
          owner,
        );
        expect(withName.errors?.[0].extensions.code).toBe(
          'GRAPHQL_VALIDATION_FAILED',
        );
      },
    );

    it.each(Object.keys(TARGETS) as Target[])(
      'keeps showing the typed address after the invitee changes their login email (%s)',
      async (target) => {
        const owner = asUser('owner-1', 'owner@example.com');
        const id = await createTarget(owner, target);
        const me = '{ me { email } }';
        await graphql(me, asUser('carol-sub', 'carol@example.com'));
        const { invitation } = await inviteTo(
          owner,
          target,
          id,
          'Carol@example.com',
        );

        const changed = await graphql<{ me: { email: string } }>(
          me,
          asUser('carol-sub', 'carol.new@example.com'),
        );

        expect(changed.data?.me.email).toBe('carol.new@example.com');
        expect(await invitationsOf(owner, target, id)).toEqual([
          { ...invitation, email: 'carol@example.com' },
        ]);
      },
    );

    it('shows invitations to the List Owner only', async () => {
      const { owner, listId } = await getOwnerAndList();
      const collaborator = asUser('collaborator-1', 'collaborator@example.com');
      await inviteTo(owner, 'List', listId, 'collaborator@example.com');
      await inviteTo(owner, 'List', listId, 'someone@example.com');
      const pending = await graphql<{ pendingInvites: { id: string }[] }>(
        `
          query {
            pendingInvites {
              id
            }
          }
        `,
        collaborator,
      );
      await graphql(
        `mutation {acceptInvite(shareId: "${pending.data!.pendingInvites[0].id}") {id}}`,
        collaborator,
      );

      expect(await invitationsOf(owner, 'List', listId)).toHaveLength(1);
      expect(await invitationsOf(collaborator, 'List', listId)).toEqual([]);
    });

    it.each(Object.keys(TARGETS) as Target[])(
      'returns the existing pending or accepted entry on a re-invite (%s)',
      async (target) => {
        const owner = asUser('owner-1', 'owner@example.com');
        const id = await createTarget(owner, target);
        const first = await inviteTo(owner, target, id, 'a@example.com');

        const again = await inviteTo(owner, target, id, 'A@example.com');

        expect(again).toEqual(first);
        expect(await testDb.invitationSend.count()).toBe(1);
      },
    );

    it.each(Object.keys(TARGETS) as Target[])(
      'treats a decline as final: no re-invite, no removal (%s)',
      async (target) => {
        const owner = asUser('owner-1', 'owner@example.com');
        const invitee = asUser('invitee-1', 'invitee@example.com');
        const id = await createTarget(owner, target);
        const { invitation } = await inviteTo(
          owner,
          target,
          id,
          'invitee@example.com',
        );
        await declineAll(invitee, target);

        expect(
          (await inviteTo(owner, target, id, 'invitee@example.com')).code,
        ).toBe('CONFLICT');

        const removed = await graphql(
          `mutation {${TARGETS[target].remove}: "${id}", targetUserId: "${invitation!.userId}")}`,
          owner,
        );
        expect(removed.errors?.[0].extensions.code).toBe('CONFLICT');

        expect(
          (await inviteTo(owner, target, id, 'invitee@example.com')).code,
        ).toBe('CONFLICT');
        expect(await invitationsOf(owner, target, id)).toEqual([
          { ...invitation, status: 'declined' },
        ]);
      },
    );

    it.each(Object.keys(TARGETS) as Target[])(
      "refuses the Owner's own address and a malformed one (%s)",
      async (target) => {
        const owner = asUser('owner-1', 'owner@example.com');
        const id = await createTarget(owner, target);

        for (const email of [' Owner@Example.com', 'not-an-email', '']) {
          expect((await inviteTo(owner, target, id, email)).code).toBe(
            'BAD_REQUEST',
          );
        }
        expect(await testDb.user.count()).toBe(1);
      },
    );

    it.each(Object.keys(TARGETS) as Target[])(
      'denies inviting to something the caller does not own (%s)',
      async (target) => {
        const owner = asUser('owner-1', 'owner@example.com');
        const id = await createTarget(owner, target);

        const { code } = await inviteTo(
          asUser('other-1', 'other@example.com'),
          target,
          id,
          'a@example.com',
        );

        expect(code).toBe('NOT_FOUND');
        expect(
          await testDb.user.count({ where: { email: 'a@example.com' } }),
        ).toBe(0);
      },
    );

    it('allows 20 new invitations a day across Lists and templates, then refuses', async () => {
      const owner = asUser('owner-1', 'owner@example.com');
      const listId = await createTarget(owner, 'List');
      const templateId = await createTarget(owner, 'Template');

      for (let i = 0; i < 20; i++) {
        const target: Target = i % 2 ? 'Template' : 'List';
        const { code } = await inviteTo(
          owner,
          target,
          target === 'List' ? listId : templateId,
          `person-${i}@example.com`,
        );
        expect(code).toBeUndefined();
      }

      expect(
        (await inviteTo(owner, 'List', listId, 'one-more@example.com')).code,
      ).toBe('LIMIT_REACHED');
      expect(
        (await inviteTo(owner, 'Template', templateId, 'one-more@example.com'))
          .code,
      ).toBe('LIMIT_REACHED');

      // A re-invite is not a new invitation, and a removal refunds nothing.
      const again = await inviteTo(
        owner,
        'List',
        listId,
        'person-0@example.com',
      );
      expect(again.invitation?.status).toBe('pending');
      await graphql(
        `mutation {removeCollaborator(listId: "${listId}", targetUserId: "${again.invitation!.userId}")}`,
        owner,
      );
      expect(
        (await inviteTo(owner, 'List', listId, 'person-0@example.com')).code,
      ).toBe('LIMIT_REACHED');
      expect(
        await testDb.user.count({ where: { email: 'one-more@example.com' } }),
      ).toBe(0);
    });

    it('settles concurrent invitations of one new address on one User and one entry', async () => {
      const { owner, listId } = await getOwnerAndList();

      const results = await Promise.all(
        Array.from({ length: 5 }, () =>
          inviteTo(owner, 'List', listId, 'race@example.com'),
        ),
      );

      expect(results.map((r) => r.code)).toEqual(Array(5).fill(undefined));
      expect(new Set(results.map((r) => r.invitation!.userId)).size).toBe(1);
      expect(
        await testDb.user.count({ where: { email: 'race@example.com' } }),
      ).toBe(1);
      expect(await testDb.listShare.count()).toBe(1);
      expect(await testDb.invitationSend.count()).toBe(1);
    });
  });

  describe('responding to invites (pendingInvites / acceptInvite / declineInvite)', () => {
    it("pendingInvites returns the calling user's own pending shares", async () => {
      const { owner, listId } = await getOwnerAndList();
      const collaboratorA = asUser('collaborator-a', 'a@example.com');
      const collaboratorB = asUser('collaborator-b', 'b@example.com');

      await graphql(
        `mutation {inviteToList(listId: "${listId}", email: "${collaboratorA['x-user-email']}") {userId}}`,
        owner,
      );

      await graphql(
        `mutation {inviteToList(listId: "${listId}", email: "${collaboratorB['x-user-email']}") {userId}}`,
        owner,
      );

      const acceptCollaborator = await graphql<{
        pendingInvites: { id: string; status: ListShareStatus }[];
      }>(
        `
          query {
            pendingInvites {
              id
              status
            }
          }
        `,
        collaboratorA,
      );

      expect(acceptCollaborator.errors).toBeUndefined();
      expect(acceptCollaborator.data!.pendingInvites).toHaveLength(1);
      expect(acceptCollaborator.data!.pendingInvites[0].status).toBe(
        ListShareStatus.pending,
      );
    });

    it('denies acceptInvite for the owner', async () => {
      const { owner, listId } = await getOwnerAndList();
      const collaboratorA = asUser('collaborator-a', 'a@example.com');

      const listShareId = await inviteShareId(
        owner,
        listId,
        collaboratorA['x-user-email'],
      );

      const body = await graphql<{
        acceptInvite: { id: string; status: ListShareStatus };
      }>(
        `
          mutation {
            acceptInvite(shareId: "${listShareId}") {
              id
              status
            }
          }
        `,
        owner,
      );

      expect(body.data).toBeNull();
      expect(body.errors?.[0]).toBeDefined();
    });

    it('denies acceptInvite for an unrelated user', async () => {
      const { owner, listId } = await getOwnerAndList();
      const collaboratorA = asUser('collaborator-a', 'a@example.com');
      const collaboratorB = asUser('collaborator-b', 'b@example.com');

      const listShareId = await inviteShareId(
        owner,
        listId,
        collaboratorA['x-user-email'],
      );

      const body = await graphql<{
        acceptInvite: { id: string; status: ListShareStatus };
      }>(
        `
          mutation {
            acceptInvite(shareId: "${listShareId}") {
              id
              status
            }
          }
        `,
        collaboratorB,
      );

      expect(body.data).toBeNull();
      expect(body.errors?.[0]).toBeDefined();
    });

    it('denies declineInvite for the owner', async () => {
      const { owner, listId } = await getOwnerAndList();
      const collaboratorA = asUser('collaborator-a', 'a@example.com');

      const listShareId = await inviteShareId(
        owner,
        listId,
        collaboratorA['x-user-email'],
      );

      const body = await graphql<{
        declineInvite: { id: string; status: ListShareStatus };
      }>(
        `
          mutation {
            declineInvite(shareId: "${listShareId}") {
              id
              status
            }
          }
        `,
        owner,
      );

      expect(body.data).toBeNull();
      expect(body.errors?.[0]).toBeDefined();
    });

    it('denies declineInvite for an unrelated user', async () => {
      const { owner, listId } = await getOwnerAndList();
      const collaboratorA = asUser('collaborator-a', 'a@example.com');
      const collaboratorB = asUser('collaborator-b', 'b@example.com');

      const listShareId = await inviteShareId(
        owner,
        listId,
        collaboratorA['x-user-email'],
      );

      const body = await graphql<{
        declineInvite: { id: string; status: ListShareStatus };
      }>(
        `
          mutation {
            declineInvite(shareId: "${listShareId}") {
              id
              status
            }
          }
        `,
        collaboratorB,
      );

      expect(body.data).toBeNull();
      expect(body.errors?.[0]).toBeDefined();
    });

    it('denies acceptInvite for an already-responded share', async () => {
      const { owner, listId } = await getOwnerAndList();
      const collaboratorA = asUser('collaborator-a', 'a@example.com');

      const listShareId = await inviteShareId(
        owner,
        listId,
        collaboratorA['x-user-email'],
      );

      await testDb.listShare.update({
        where: { id: listShareId },
        data: {
          status: ListShareStatus.accepted,
          respondedAt: new Date(),
        },
      });

      const body = await graphql<{
        acceptInvite: { id: string; status: ListShareStatus };
      }>(
        `
          mutation {
            acceptInvite(shareId: "${listShareId}") {
              id
              status
            }
          }
        `,
        collaboratorA,
      );

      expect(body.data).toBeNull();
      expect(body.errors?.[0]).toBeDefined();
    });

    it('denies declineInvite for an already-responded share', async () => {
      const { owner, listId } = await getOwnerAndList();
      const collaboratorA = asUser('collaborator-a', 'a@example.com');

      const listShareId = await inviteShareId(
        owner,
        listId,
        collaboratorA['x-user-email'],
      );

      await testDb.listShare.update({
        where: { id: listShareId },
        data: {
          status: ListShareStatus.accepted,
          respondedAt: new Date(),
        },
      });

      const body = await graphql<{
        declineInvite: { id: string; status: ListShareStatus };
      }>(
        `
          mutation {
            declineInvite(shareId: "${listShareId}") {
              id
              status
            }
          }
        `,
        collaboratorA,
      );

      expect(body.data).toBeNull();
      expect(body.errors?.[0]).toBeDefined();
    });

    it('accepts a pending invite and sets respondedAt', async () => {
      const { owner, listId } = await getOwnerAndList();
      const collaboratorA = asUser('collaborator-a', 'a@example.com');

      const listShareId = await inviteShareId(
        owner,
        listId,
        collaboratorA['x-user-email'],
      );

      const body = await graphql<{
        acceptInvite: {
          id: string;
          status: ListShareStatus;
          respondedAt: string;
        };
      }>(
        `
          mutation {
            acceptInvite(shareId: "${listShareId}") {
              id
              status
              respondedAt
            }
          }
        `,
        collaboratorA,
      );

      const respondedAtData = await testDb.listShare.findUnique({
        where: { id: listShareId },
        select: { respondedAt: true },
      });

      expect(body.errors).toBeUndefined();
      expect(body.data?.acceptInvite.status).toBe(ListShareStatus.accepted);
      expect(body.data?.acceptInvite.respondedAt).toBe(
        respondedAtData?.respondedAt?.toISOString(),
      );
    });

    it('declines a pending invite and sets respondedAt', async () => {
      const { owner, listId } = await getOwnerAndList();
      const collaboratorA = asUser('collaborator-a', 'a@example.com');

      const listShareId = await inviteShareId(
        owner,
        listId,
        collaboratorA['x-user-email'],
      );

      const body = await graphql<{
        declineInvite: {
          id: string;
          status: ListShareStatus;
          respondedAt: string;
        };
      }>(
        `
          mutation {
            declineInvite(shareId: "${listShareId}") {
              id
              status
              respondedAt
            }
          }
        `,
        collaboratorA,
      );

      const respondedAtData = await testDb.listShare.findUnique({
        where: { id: listShareId },
        select: { respondedAt: true },
      });

      expect(body.errors).toBeUndefined();
      expect(body.data?.declineInvite.status).toBe(ListShareStatus.declined);
      expect(body.data?.declineInvite.respondedAt).toBe(
        respondedAtData?.respondedAt?.toISOString(),
      );
    });
  });

  describe('removing a collaborator (removeCollaborator / leaveList)', () => {
    it('removes the ListShare row and immediately denies further access', async () => {
      const { owner, listId } = await getOwnerAndList();
      const collaboratorA = asUser('collaborator-a', 'a@example.com');

      const listShareId = await inviteShareId(
        owner,
        listId,
        collaboratorA['x-user-email'],
      );

      const taskBody = await graphql<{ createTask: { id: string } }>(
        `mutation {createTask(listId: "${listId}", title: "Test task"){id}}`,
        owner,
      );

      await graphql<{
        acceptInvite: {
          id: string;
          status: ListShareStatus;
          respondedAt: string;
        };
      }>(
        `
          mutation {
            acceptInvite(shareId: "${listShareId}") {
              id
              status
              respondedAt
            }
          }
        `,
        collaboratorA,
      );

      const body = await graphql<{ removeCollaborator: boolean }>(
        `mutation {removeCollaborator(listId: "${listId}", targetUserId: "${await userIdOf(collaboratorA)}")}`,
        owner,
      );

      expect(body.errors).toBeUndefined();
      expect(body.data?.removeCollaborator).toBe(true);

      const list = await graphql<{ list: { id: string } }>(
        `query {list(id: "${listId}"){id}}`,
        collaboratorA,
      );

      expect(list.data).toBeNull();
      expect(list.errors).toBeDefined();

      const toggleTaskDoneBody = await graphql<{
        toggleTaskDone: { done: boolean };
      }>(
        `mutation {toggleTaskDone(id: "${taskBody.data?.createTask.id}"){done}}`,
        collaboratorA,
      );

      expect(toggleTaskDoneBody.data).toBeNull();
      expect(toggleTaskDoneBody.errors).toBeDefined();
    });

    it('denies removeCollaborator for a non-owner', async () => {
      const { owner, listId } = await getOwnerAndList();
      const collaboratorA = asUser('collaborator-a', 'a@example.com');
      const collaboratorB = asUser('collaborator-b', 'b@example.com');

      const listShareId = await inviteShareId(
        owner,
        listId,
        collaboratorA['x-user-email'],
      );

      await graphql<{
        acceptInvite: {
          id: string;
          status: ListShareStatus;
          respondedAt: string;
        };
      }>(
        `
          mutation {
            acceptInvite(shareId: "${listShareId}") {
              id
              status
              respondedAt
            }
          }
        `,
        collaboratorA,
      );

      const body = await graphql<{ removeCollaborator: boolean }>(
        `mutation {removeCollaborator(listId: "${listId}", targetUserId: "${await userIdOf(collaboratorA)}")}`,
        collaboratorB,
      );

      expect(body.data).toBeNull();
      expect(body.errors).toBeDefined();
    });

    it('removing one collaborator does not affect another collaborator on the same list', async () => {
      const { owner, listId } = await getOwnerAndList();
      const collaboratorA = asUser('collaborator-a', 'a@example.com');
      const collaboratorB = asUser('collaborator-b', 'b@example.com');

      const taskBody = await graphql<{ createTask: { id: string } }>(
        `mutation {createTask(listId: "${listId}", title: "Test task"){id}}`,
        owner,
      );

      const listShareAId = await inviteShareId(
        owner,
        listId,
        collaboratorA['x-user-email'],
      );

      const listShareBId = await inviteShareId(
        owner,
        listId,
        collaboratorB['x-user-email'],
      );

      await graphql<{
        acceptInvite: {
          id: string;
          status: ListShareStatus;
          respondedAt: string;
        };
      }>(
        `
          mutation {
            acceptInvite(shareId: "${listShareAId}") {
              id
              status
              respondedAt
            }
          }
        `,
        collaboratorA,
      );

      await graphql<{
        acceptInvite: {
          id: string;
          status: ListShareStatus;
          respondedAt: string;
        };
      }>(
        `
          mutation {
            acceptInvite(shareId: "${listShareBId}") {
              id
              status
              respondedAt
            }
          }
        `,
        collaboratorB,
      );

      await graphql<{ removeCollaborator: boolean }>(
        `mutation {removeCollaborator(listId: "${listId}", targetUserId: "${await userIdOf(collaboratorA)}")}`,
        owner,
      );

      const body = await graphql<{
        toggleTaskDone: { done: boolean };
      }>(
        `mutation {toggleTaskDone(id: "${taskBody.data?.createTask.id}"){done}}`,
        collaboratorB,
      );

      expect(body.errors).toBeUndefined();
      expect(body.data?.toggleTaskDone.done).toBeTruthy();
    });

    it("leaveList removes the caller's own ListShare row", async () => {
      const { owner, listId } = await getOwnerAndList();
      const collaboratorA = asUser('collaborator-a', 'a@example.com');

      const taskBody = await graphql<{ createTask: { id: string } }>(
        `mutation {createTask(listId: "${listId}", title: "Test task"){id}}`,
        owner,
      );

      const listShareId = await inviteShareId(
        owner,
        listId,
        collaboratorA['x-user-email'],
      );

      const acceptedInvite = await graphql<{
        acceptInvite: {
          id: string;
          status: ListShareStatus;
          respondedAt: string;
        };
      }>(
        `
          mutation {
            acceptInvite(shareId: "${listShareId}") {
              id
              status
              respondedAt
            }
          }
        `,
        collaboratorA,
      );

      expect(acceptedInvite.errors).toBeUndefined();
      expect(acceptedInvite.data?.acceptInvite.status).toBe(
        ListShareStatus.accepted,
      );

      const leaveListBody = await graphql<{ leaveList: boolean }>(
        `mutation {leaveList(listId: "${listId}")}`,
        collaboratorA,
      );

      expect(leaveListBody.errors).toBeUndefined();
      expect(leaveListBody.data?.leaveList).toBe(true);

      const toggleTaskBody = await graphql<{
        toggleTaskDone: { done: boolean };
      }>(
        `mutation {toggleTaskDone(id: "${taskBody.data?.createTask.id}"){done}}`,
        collaboratorA,
      );

      expect(toggleTaskBody.data).toBeNull();
      expect(toggleTaskBody.errors).toBeDefined();
    });

    it('refuses leaveList on a declined share, so the refusal stays on record', async () => {
      const { owner, listId } = await getOwnerAndList();
      const invitee = asUser('collaborator-a', 'a@example.com');
      const shareId = await inviteShareId(owner, listId, 'a@example.com');
      await graphql(
        `mutation {declineInvite(shareId: "${shareId}") {id}}`,
        invitee,
      );

      const leave = await graphql<{ leaveList: boolean }>(
        `mutation {leaveList(listId: "${listId}")}`,
        invitee,
      );
      expect(leave.errors?.[0].extensions.code).toBe('NOT_FOUND');

      const reinvite = await graphql(
        `mutation {inviteToList(listId: "${listId}", email: "a@example.com") {status}}`,
        owner,
      );
      expect(reinvite.errors?.[0].extensions.code).toBe('CONFLICT');
    });

    it('denies leaveList for a user with no share on the list', async () => {
      const { listId } = await getOwnerAndList();
      const collaboratorA = asUser('collaborator-a', 'a@example.com');

      const leaveListBody = await graphql<{ leaveList: boolean }>(
        `mutation {leaveList(listId: "${listId}")}`,
        collaboratorA,
      );

      expect(leaveListBody.data).toBeNull();
      expect(leaveListBody.errors).toBeDefined();
    });
  });

  describe('collaborator permission boundary', () => {
    async function inviteAndAccept(
      owner: Record<string, string>,
      listId: string,
      collaborator: Record<string, string>,
    ) {
      const listShareId = await inviteShareId(
        owner,
        listId,
        collaborator['x-user-email'],
      );

      await graphql(
        `mutation {acceptInvite(shareId: "${listShareId}") {id}}`,
        collaborator,
      );
    }

    it('allows the owner to perform every list/task/sharing operation', async () => {
      const { owner, listId } = await getOwnerAndList();
      const collaboratorA = asUser('collaborator-a', 'a@example.com');

      const taskBody = await graphql<{ createTask: { id: string } }>(
        `mutation {createTask(listId: "${listId}", title: "Task 1"){id}}`,
        owner,
      );
      const taskId = taskBody.data!.createTask.id;
      expect(taskBody.errors).toBeUndefined();

      const listQuery = await graphql<{ list: { id: string } }>(
        `query {list(id: "${listId}"){id}}`,
        owner,
      );
      expect(listQuery.errors).toBeUndefined();
      expect(listQuery.data?.list.id).toBe(listId);

      const toggleBody = await graphql<{ toggleTaskDone: { done: boolean } }>(
        `mutation {toggleTaskDone(id: "${taskId}"){done}}`,
        owner,
      );
      expect(toggleBody.errors).toBeUndefined();
      expect(toggleBody.data?.toggleTaskDone.done).toBe(true);

      const updateBody = await graphql<{ updateTask: { title: string } }>(
        `mutation {updateTask(id: "${taskId}", title: "Task 1 updated"){title}}`,
        owner,
      );
      expect(updateBody.errors).toBeUndefined();
      expect(updateBody.data?.updateTask.title).toBe('Task 1 updated');

      const moveBody = await graphql<{ moveTask: { id: string }[] }>(
        `mutation {moveTask(id: "${taskId}", direction: down){id}}`,
        owner,
      );
      expect(moveBody.errors).toBeUndefined();
      expect(moveBody.data?.moveTask).toHaveLength(1);

      const renameBody = await graphql<{ renameList: { title: string } }>(
        `mutation {renameList(id: "${listId}", title: "Groceries 2"){title}}`,
        owner,
      );
      expect(renameBody.errors).toBeUndefined();
      expect(renameBody.data?.renameList.title).toBe('Groceries 2');

      const dueDateBody = await graphql<{
        updateListDueDate: { dueDate: string };
      }>(
        `mutation {updateListDueDate(id: "${listId}", dueDate: "2026-09-01T00:00:00.000Z"){dueDate}}`,
        owner,
      );
      expect(dueDateBody.errors).toBeUndefined();
      expect(dueDateBody.data?.updateListDueDate.dueDate).toBe(
        '2026-09-01T00:00:00.000Z',
      );

      const inviteBodyId = await inviteShareId(
        owner,
        listId,
        collaboratorA['x-user-email'],
      );

      await graphql(
        `mutation {acceptInvite(shareId: "${inviteBodyId}") {id}}`,
        collaboratorA,
      );

      const removeBody = await graphql<{ removeCollaborator: boolean }>(
        `mutation {removeCollaborator(listId: "${listId}", targetUserId: "${await userIdOf(collaboratorA)}")}`,
        owner,
      );
      expect(removeBody.errors).toBeUndefined();
      expect(removeBody.data?.removeCollaborator).toBe(true);

      const deleteTaskBody = await graphql<{ deleteTask: boolean }>(
        `mutation {deleteTask(id: "${taskId}")}`,
        owner,
      );
      expect(deleteTaskBody.errors).toBeUndefined();
      expect(deleteTaskBody.data?.deleteTask).toBe(true);

      const deleteListBody = await graphql<{ deleteList: boolean }>(
        `mutation {deleteList(id: "${listId}")}`,
        owner,
      );
      expect(deleteListBody.errors).toBeUndefined();
      expect(deleteListBody.data?.deleteList).toBe(true);
    });

    it('allows an accepted collaborator to view the list and toggle tasks done, denies the rest', async () => {
      const { owner, listId } = await getOwnerAndList();
      const collaboratorA = asUser('collaborator-a', 'a@example.com');
      const taskBody = await graphql<{ createTask: { id: string } }>(
        `mutation {createTask(listId: "${listId}", title: "Task 1"){id}}`,
        owner,
      );
      const taskId = taskBody.data!.createTask.id;

      await inviteAndAccept(owner, listId, collaboratorA);

      const listQuery = await graphql<{ list: { id: string } }>(
        `query {list(id: "${listId}"){id}}`,
        collaboratorA,
      );
      expect(listQuery.errors).toBeUndefined();
      expect(listQuery.data?.list.id).toBe(listId);

      const toggleBody = await graphql<{ toggleTaskDone: { done: boolean } }>(
        `mutation {toggleTaskDone(id: "${taskId}"){done}}`,
        collaboratorA,
      );
      expect(toggleBody.errors).toBeUndefined();
      expect(toggleBody.data?.toggleTaskDone.done).toBe(true);

      const createTaskBody = await graphql<{ createTask: { id: string } }>(
        `mutation {createTask(listId: "${listId}", title: "Task 2"){id}}`,
        collaboratorA,
      );
      expect(createTaskBody.data).toBeNull();
      expect(createTaskBody.errors).toBeDefined();

      const updateTaskBody = await graphql<{ updateTask: { title: string } }>(
        `mutation {updateTask(id: "${taskId}", title: "Hijacked"){title}}`,
        collaboratorA,
      );
      expect(updateTaskBody.data).toBeNull();
      expect(updateTaskBody.errors).toBeDefined();

      const deleteTaskBody = await graphql<{ deleteTask: boolean }>(
        `mutation {deleteTask(id: "${taskId}")}`,
        collaboratorA,
      );
      expect(deleteTaskBody.data).toBeNull();
      expect(deleteTaskBody.errors).toBeDefined();

      const moveBody = await graphql<{ moveTask: { id: string }[] }>(
        `mutation {moveTask(id: "${taskId}", direction: down){id}}`,
        collaboratorA,
      );
      expect(moveBody.data).toBeNull();
      expect(moveBody.errors).toBeDefined();

      const renameBody = await graphql<{ renameList: { title: string } }>(
        `mutation {renameList(id: "${listId}", title: "Hijacked"){title}}`,
        collaboratorA,
      );
      expect(renameBody.data).toBeNull();
      expect(renameBody.errors).toBeDefined();

      const dueDateBody = await graphql<{
        updateListDueDate: { dueDate: string };
      }>(
        `mutation {updateListDueDate(id: "${listId}", dueDate: "2026-09-01T00:00:00.000Z"){dueDate}}`,
        collaboratorA,
      );
      expect(dueDateBody.data).toBeNull();
      expect(dueDateBody.errors).toBeDefined();

      const deleteListBody = await graphql<{ deleteList: boolean }>(
        `mutation {deleteList(id: "${listId}")}`,
        collaboratorA,
      );
      expect(deleteListBody.data).toBeNull();
      expect(deleteListBody.errors).toBeDefined();

      const inviteBody = await graphql(
        `mutation {inviteToList(listId: "${listId}", email: "b@example.com") {userId}}`,
        collaboratorA,
      );
      expect(inviteBody.data).toBeNull();
      expect(inviteBody.errors).toBeDefined();

      const removeBody = await graphql<{ removeCollaborator: boolean }>(
        `mutation {removeCollaborator(listId: "${listId}", targetUserId: "${collaboratorA['x-user-id']}")}`,
        collaboratorA,
      );
      expect(removeBody.data).toBeNull();
      expect(removeBody.errors).toBeDefined();
    });

    it('denies all access to a user with only a pending or declined share', async () => {
      const { owner, listId } = await getOwnerAndList();
      const collaboratorA = asUser('collaborator-a', 'a@example.com');
      const taskBody = await graphql<{ createTask: { id: string } }>(
        `mutation {createTask(listId: "${listId}", title: "Task 1"){id}}`,
        owner,
      );
      const taskId = taskBody.data!.createTask.id;

      const listShareId = await inviteShareId(
        owner,
        listId,
        collaboratorA['x-user-email'],
      );

      const pendingList = await graphql<{ list: { id: string } }>(
        `query {list(id: "${listId}"){id}}`,
        collaboratorA,
      );
      expect(pendingList.data).toBeNull();
      expect(pendingList.errors).toBeDefined();

      const pendingToggle = await graphql<{
        toggleTaskDone: { done: boolean };
      }>(`mutation {toggleTaskDone(id: "${taskId}"){done}}`, collaboratorA);
      expect(pendingToggle.data).toBeNull();
      expect(pendingToggle.errors).toBeDefined();

      await testDb.listShare.update({
        where: { id: listShareId },
        data: { status: ListShareStatus.declined, respondedAt: new Date() },
      });

      const declinedList = await graphql<{ list: { id: string } }>(
        `query {list(id: "${listId}"){id}}`,
        collaboratorA,
      );
      expect(declinedList.data).toBeNull();
      expect(declinedList.errors).toBeDefined();

      const declinedToggle = await graphql<{
        toggleTaskDone: { done: boolean };
      }>(`mutation {toggleTaskDone(id: "${taskId}"){done}}`, collaboratorA);
      expect(declinedToggle.data).toBeNull();
      expect(declinedToggle.errors).toBeDefined();
    });

    it('denies all access to a user with no relationship to the list', async () => {
      const { owner, listId } = await getOwnerAndList();
      const stranger = asUser('stranger-1', 'stranger@example.com');
      const taskBody = await graphql<{ createTask: { id: string } }>(
        `mutation {createTask(listId: "${listId}", title: "Task 1"){id}}`,
        owner,
      );
      const taskId = taskBody.data!.createTask.id;

      const listQuery = await graphql<{ list: { id: string } }>(
        `query {list(id: "${listId}"){id}}`,
        stranger,
      );
      expect(listQuery.data).toBeNull();
      expect(listQuery.errors).toBeDefined();

      const toggleBody = await graphql<{ toggleTaskDone: { done: boolean } }>(
        `mutation {toggleTaskDone(id: "${taskId}"){done}}`,
        stranger,
      );
      expect(toggleBody.data).toBeNull();
      expect(toggleBody.errors).toBeDefined();
    });

    it('myLists includes the shared list for an accepted collaborator', async () => {
      const { owner, listId } = await getOwnerAndList();
      const collaboratorA = asUser('collaborator-a', 'a@example.com');

      await inviteAndAccept(owner, listId, collaboratorA);

      const body = await graphql<{ myLists: { id: string }[] }>(
        `
          query {
            myLists {
              id
            }
          }
        `,
        collaboratorA,
      );

      expect(body.errors).toBeUndefined();
      expect(body.data?.myLists.map((list) => list.id)).toContain(listId);
    });

    it('myLists excludes the shared list for a pending, declined, or unrelated user', async () => {
      const { owner, listId } = await getOwnerAndList();
      const collaboratorA = asUser('collaborator-a', 'a@example.com');
      const stranger = asUser('stranger-1', 'stranger@example.com');

      const listShareId = await inviteShareId(
        owner,
        listId,
        collaboratorA['x-user-email'],
      );

      const pendingBody = await graphql<{ myLists: { id: string }[] }>(
        `
          query {
            myLists {
              id
            }
          }
        `,
        collaboratorA,
      );
      expect(pendingBody.errors).toBeUndefined();
      expect(pendingBody.data?.myLists.map((list) => list.id)).not.toContain(
        listId,
      );

      await testDb.listShare.update({
        where: { id: listShareId },
        data: { status: ListShareStatus.declined, respondedAt: new Date() },
      });

      const declinedBody = await graphql<{ myLists: { id: string }[] }>(
        `
          query {
            myLists {
              id
            }
          }
        `,
        collaboratorA,
      );
      expect(declinedBody.errors).toBeUndefined();
      expect(declinedBody.data?.myLists.map((list) => list.id)).not.toContain(
        listId,
      );

      const strangerBody = await graphql<{ myLists: { id: string }[] }>(
        `
          query {
            myLists {
              id
            }
          }
        `,
        stranger,
      );
      expect(strangerBody.errors).toBeUndefined();
      expect(strangerBody.data?.myLists.map((list) => list.id)).not.toContain(
        listId,
      );
    });
  });

  describe('what an invite exposes about the List it points at', () => {
    async function invitePending() {
      const { owner, listId } = await getOwnerAndList();
      const invitee = asUser('invitee-1', 'invitee@example.com');

      await graphql(
        `mutation {createTask(listId: "${listId}", title: "Severance terms") {id}}`,
        owner,
      );
      await graphql(
        `mutation {addComment(listId: "${listId}", body: "secret") {id}}`,
        owner,
      );
      const shareId = await inviteShareId(owner, listId, 'invitee@example.com');

      return { invitee, shareId };
    }

    it('gives a pending invitee the id and title, and nothing else', async () => {
      const { invitee } = await invitePending();

      const body = await graphql<{
        pendingInvites: { list: { id: string; title: string } }[];
      }>(
        `
          query {
            pendingInvites {
              list {
                id
                title
              }
            }
          }
        `,
        invitee,
      );

      expect(body.errors).toBeUndefined();
      expect(body.data?.pendingInvites[0].list.title).toBe('Groceries');
    });

    it.each(['tasks {title}', 'comments {body}', 'collaborators {email}'])(
      'has no %s to select on a pending invite',
      async (selection) => {
        const { invitee } = await invitePending();

        const body = await graphql(
          `query {pendingInvites {list {${selection}}}}`,
          invitee,
        );

        expect(body.data).toBeUndefined();
        expect(body.errors?.[0].extensions.code).toBe(
          'GRAPHQL_VALIDATION_FAILED',
        );
      },
    );

    it('has no task or comment to select on the declineInvite response either', async () => {
      const { invitee, shareId } = await invitePending();

      const body = await graphql(
        `mutation {declineInvite(shareId: "${shareId}") {list {tasks {title}}}}`,
        invitee,
      );

      expect(body.data).toBeUndefined();
      expect(body.errors?.[0].extensions.code).toBe(
        'GRAPHQL_VALIDATION_FAILED',
      );
    });

    it.each([
      'myLists {collaborators {googleCalendarConnected}}',
      'pendingInvites {user {theme}}',
    ])("does not expose another User's own settings through %s", async (q) => {
      const { owner } = await getOwnerAndList();

      const body = await graphql(`query {${q}}`, owner);

      expect(body.data).toBeUndefined();
      expect(body.errors?.[0].extensions.code).toBe(
        'GRAPHQL_VALIDATION_FAILED',
      );
    });
  });
});
