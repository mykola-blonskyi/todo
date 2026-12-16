import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { testDb } from './setup/db';
import { backendSecretHeader } from './setup/backend-secret';

interface MeQueryResponse {
  data: {
    me: {
      id: string;
      email: string;
      name: string | null;
      locale: string;
      theme: string;
      palette: string;
      layout: string;
    };
  } | null;
  errors?: { extensions: { code: string } }[];
}

describe('me query (GraphQL)', () => {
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

  async function meQuery(headers: Record<string, string>) {
    const res = await request(app.getHttpServer())
      .post('/graphql')
      .set(backendSecretHeader)
      .set(headers)
      .send({
        query: 'query { me { id email name locale theme palette layout } }',
      });
    return res.body as MeQueryResponse;
  }

  it('rejects a request with no trusted identity headers', async () => {
    const body = await meQuery({});

    expect(body.data).toBeNull();
    expect(body.errors?.[0].extensions.code).toBe('UNAUTHENTICATED');
  });

  it('creates the local shadow User row on first request', async () => {
    const body = await meQuery({
      'x-user-id': 'hub-1',
      'x-user-email': 'owner@example.com',
      'x-user-name': 'Owner',
    });

    expect(body.errors).toBeUndefined();
    expect(body.data?.me).toMatchObject({
      email: 'owner@example.com',
      name: 'Owner',
      locale: 'en',
      theme: 'light',
      palette: 'classic',
      layout: 'workspace',
    });

    const rows = await testDb.user.findMany({
      where: { identitySub: 'hub-1' },
    });
    expect(rows).toHaveLength(1);
  });

  it('resolves the same row on a repeat request - no duplicate created', async () => {
    await meQuery({
      'x-user-id': 'hub-1',
      'x-user-email': 'owner@example.com',
    });
    const second = await meQuery({
      'x-user-id': 'hub-1',
      'x-user-email': 'owner@example.com',
    });

    const rows = await testDb.user.findMany({
      where: { identitySub: 'hub-1' },
    });

    expect(rows).toHaveLength(1);
    expect(second.data?.me.id).toBe(rows[0].id);
  });

  it('leaves previously-set optional fields untouched when a later request omits them', async () => {
    await meQuery({
      'x-user-id': 'hub-1',
      'x-user-email': 'owner@example.com',
      'x-user-name': 'Owner',
    });

    const second = await meQuery({
      'x-user-id': 'hub-1',
      'x-user-email': 'owner@example.com',
    });

    expect(second.data?.me.name).toBe('Owner');
  });

  // An invitation to an address nobody has signed in with leaves a stub with
  // no identitySub; the first sign-in with that address claims it (ADR-019).
  describe('claiming an invitation stub on first sign-in', () => {
    async function stubWithInvitations() {
      const stub = await testDb.user.create({
        data: { email: 'shared@example.com' },
      });
      const owner = await testDb.user.create({
        data: { identitySub: 'login-owner', email: 'owner@example.com' },
      });
      const list = await testDb.list.create({
        data: { title: 'Groceries', ownerId: owner.id },
      });
      await testDb.listShare.create({
        data: { listId: list.id, userId: stub.id, invitedEmail: stub.email },
      });
      const template = await testDb.listTemplate.create({
        data: {
          title: 'Chores',
          ownerId: owner.id,
          recurrenceType: 'daily',
          timezone: 'UTC',
        },
      });
      await testDb.templateCollaborator.create({
        data: {
          templateId: template.id,
          userId: stub.id,
          invitedEmail: stub.email,
        },
      });
      return stub;
    }

    it.each(['shared@example.com', '  Shared@Example.COM '])(
      'claims the stub for %j, keeping its List and template invitations',
      async (headerEmail) => {
        const stub = await stubWithInvitations();

        const body = await meQuery({
          'x-user-id': 'login-sub-7',
          'x-user-email': headerEmail,
          'x-user-name': 'Shared',
        });

        expect(body.errors).toBeUndefined();
        expect(body.data?.me.id).toBe(stub.id);
        expect(body.data?.me.email).toBe('shared@example.com');

        const row = await testDb.user.findUniqueOrThrow({
          where: { id: stub.id },
          include: { listShares: true, templateCollaborations: true },
        });
        expect(row.identitySub).toBe('login-sub-7');
        expect(row.name).toBe('Shared');
        expect(row.listShares).toHaveLength(1);
        expect(row.templateCollaborations).toHaveLength(1);
        expect(await testDb.user.count()).toBe(2);
      },
    );

    it('never rebinds an account that already has an identitySub to another one', async () => {
      const established = await testDb.user.create({
        data: { identitySub: 'login-sub-1', email: 'taken@example.com' },
      });

      const body = await meQuery({
        'x-user-id': 'login-sub-2',
        'x-user-email': 'Taken@example.com',
      });

      expect(body.data).toBeNull();
      expect(body.errors?.[0].extensions.code).toBe('CONFLICT');
      const row = await testDb.user.findUniqueOrThrow({
        where: { id: established.id },
      });
      expect(row.identitySub).toBe('login-sub-1');
      expect(await testDb.user.count()).toBe(1);
    });

    it.each([
      ['with no stub', false],
      ['claiming a stub', true],
    ])(
      'settles concurrent first requests on one row (%s)',
      async (_label, withStub) => {
        if (withStub) {
          await testDb.user.create({ data: { email: 'new@example.com' } });
        }

        const bodies = await Promise.all(
          Array.from({ length: 5 }, () =>
            meQuery({
              'x-user-id': 'login-new',
              'x-user-email': 'new@example.com',
            }),
          ),
        );

        for (const body of bodies) {
          expect(body.errors).toBeUndefined();
        }
        const rows = await testDb.user.findMany();
        expect(rows).toHaveLength(1);
        expect(rows[0].identitySub).toBe('login-new');
        expect(new Set(bodies.map((b) => b.data?.me.id))).toEqual(
          new Set([rows[0].id]),
        );
      },
    );

    it.each([
      ['a signed-in account', { identitySub: 'login-sub-2' }],
      ['an unclaimed account that owns a List', { identitySub: null }],
    ])(
      'keeps the old email when the new one belongs to %s',
      async (_label, { identitySub }) => {
        const user = await testDb.user.create({
          data: { identitySub: 'login-sub-1', email: 'old@example.com' },
        });
        const other = await testDb.user.create({
          data: { identitySub, email: 'new@example.com' },
        });
        await testDb.list.create({
          data: { title: 'Theirs', ownerId: other.id },
        });

        const body = await meQuery({
          'x-user-id': 'login-sub-1',
          'x-user-email': 'new@example.com',
        });

        expect(body.errors).toBeUndefined();
        expect(body.data?.me).toMatchObject({
          id: user.id,
          email: 'old@example.com',
        });
        expect(
          await testDb.user.findUniqueOrThrow({ where: { id: other.id } }),
        ).toMatchObject({ identitySub, email: 'new@example.com' });
      },
    );

    it("takes over an unclaimed stub's invitations when the login email changes to its address", async () => {
      const stub = await stubWithInvitations();
      const user = await testDb.user.create({
        data: { identitySub: 'login-sub-1', email: 'old@example.com' },
      });
      const own = await testDb.list.create({
        data: { title: 'Mine', ownerId: user.id },
      });
      const owner = await testDb.user.findUniqueOrThrow({
        where: { email: 'owner@example.com' },
      });
      const both = await testDb.list.create({
        data: { title: 'Both', ownerId: owner.id },
      });
      await testDb.listShare.createMany({
        data: [
          { listId: own.id, userId: stub.id, invitedEmail: stub.email },
          { listId: both.id, userId: stub.id, invitedEmail: stub.email },
          {
            listId: both.id,
            userId: user.id,
            invitedEmail: user.email,
            status: 'accepted',
          },
        ],
      });

      const body = await meQuery({
        'x-user-id': 'login-sub-1',
        'x-user-email': 'Shared@example.com',
      });

      expect(body.errors).toBeUndefined();
      expect(body.data?.me).toMatchObject({
        id: user.id,
        email: 'shared@example.com',
      });
      expect(await testDb.user.findUnique({ where: { id: stub.id } })).toBe(
        null,
      );
      const row = await testDb.user.findUniqueOrThrow({
        where: { id: user.id },
        include: {
          listShares: { include: { list: true } },
          templateCollaborations: { include: { template: true } },
        },
      });
      expect(
        row.listShares
          .map((share) => [share.list.title, share.status, share.invitedEmail])
          .sort(),
      ).toEqual([
        ['Both', 'accepted', 'old@example.com'],
        ['Groceries', 'pending', 'shared@example.com'],
      ]);
      expect(
        row.templateCollaborations.map((entry) => entry.template.title),
      ).toEqual(['Chores']);
    });

    it('still creates a row normally when nothing pre-exists for that email', async () => {
      const body = await meQuery({
        'x-user-id': 'login-sub-8',
        'x-user-email': 'fresh@example.com',
      });

      expect(body.errors).toBeUndefined();
      const rows = await testDb.user.findMany({
        where: { identitySub: 'login-sub-8' },
      });
      expect(rows).toHaveLength(1);
      expect(rows[0].email).toBe('fresh@example.com');
    });

    it('updates in place when a row already carries the matching identitySub', async () => {
      const existing = await testDb.user.create({
        data: { identitySub: 'login-sub-9', email: 'stable@example.com' },
      });

      const body = await meQuery({
        'x-user-id': 'login-sub-9',
        'x-user-email': 'stable@example.com',
        'x-user-name': 'Stable',
      });

      expect(body.data?.me.id).toBe(existing.id);
      const row = await testDb.user.findUniqueOrThrow({
        where: { id: existing.id },
      });
      expect(row.identitySub).toBe('login-sub-9');
      expect(row.name).toBe('Stable');
    });
  });

  it('records a percent-encoded name and image on the User row', async () => {
    const body = await meQuery({
      'x-user-id': 'hub-1',
      'x-user-email': 'owner@example.com',
      'x-user-name': encodeURIComponent('Микола Блонський'),
      'x-user-image': encodeURIComponent('https://example.test/a b.png'),
    });

    expect(body.errors).toBeUndefined();
    expect(body.data?.me.name).toBe('Микола Блонський');
    const row = await testDb.user.findUniqueOrThrow({
      where: { identitySub: 'hub-1' },
    });
    expect(row.image).toBe('https://example.test/a b.png');
  });

  it('ignores a name that is not decodable rather than failing the request', async () => {
    const body = await meQuery({
      'x-user-id': 'hub-1',
      'x-user-email': 'owner@example.com',
      'x-user-name': '%E0%A4%A',
    });

    expect(body.errors).toBeUndefined();
    expect(body.data?.me.name).toBeNull();
  });
});
