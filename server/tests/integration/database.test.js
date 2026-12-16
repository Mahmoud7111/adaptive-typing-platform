import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { createDatabase } from '../../src/db/prisma.js';
import { createApp } from '../../src/app.js';
import { createUserService } from '../../src/modules/users/service.js';
import { assertLocalDatabase } from '../../../scripts/database-target.js';

test('dedicated test database has migrations and the API can query it', async () => {
  const url = assertLocalDatabase(process.env.DATABASE_URL, 'typeflow_test');
  const database = createDatabase(url);
  try {
    const [identity] = await database.$queryRaw`SELECT current_database() AS name`;
    assert.equal(identity.name, 'typeflow_test');
    assert.equal(typeof await database.user.count(), 'number');
    const app = createApp({ database, clientUrl: 'http://localhost:5173' });
    await request(app).get('/health/ready').expect(200, { status: 'ready' });
  } finally {
    await database.$disconnect();
  }
});

test('typing sessions retain their captured settings version', async () => {
  const url = assertLocalDatabase(process.env.DATABASE_URL, 'typeflow_test');
  const database = createDatabase(url);
  const userId = randomUUID();
  const sessionId = randomUUID();
  const settingsId = `settings-fixture-${randomUUID()}`;

  try {
    await database.user.create({
      data: {
        id: userId,
        email: `settings-${userId}@example.test`,
        passwordHash: 'test-only-hash',
      },
    });
    await database.settingVersion.create({
      data: {
        id: settingsId,
        values: { fixture: true },
      },
    });
    await database.typingSession.create({
      data: {
        id: sessionId,
        userId,
        text: 'asdf',
        rules: { fixture: true },
        settingsId,
        expiresAt: new Date(Date.now() + 60_000),
      },
    });

    const session = await database.typingSession.findUnique({
      where: { id: sessionId },
      include: { settings: true },
    });

    assert.equal(session.settings.id, settingsId);
    await assert.rejects(
      database.settingVersion.delete({ where: { id: settingsId } }),
      { code: 'P2003' },
    );
  } finally {
    // Remove only the rows created by this isolated integration fixture.
    await database.typingSession.deleteMany({ where: { id: sessionId } });
    await database.user.deleteMany({ where: { id: userId } });
    await database.settingVersion.deleteMany({ where: { id: settingsId } });
    await database.$disconnect();
  }
});

test('account deletion removes the user record cleanly without affecting other users', async () => {
  const url = assertLocalDatabase(process.env.DATABASE_URL, 'typeflow_test');
  const database = createDatabase(url);
  const authorId = randomUUID();
  const peerId = randomUUID();
  const passwordHash = await bcrypt.hash('fixture-password', 4);

  try {
    await database.user.createMany({
      data: [
        {
          id: authorId,
          email: `delete-owner-${authorId}@example.test`,
          passwordHash,
        },
        {
          id: peerId,
          email: `delete-peer-${peerId}@example.test`,
          passwordHash,
        },
      ],
    });

    const service = createUserService({
      database,
      config: {},
      sendMail: async () => {},
    });
    await service.remove(
      { id: authorId, role: 'STUDENT', passwordHash },
      { password: 'fixture-password' },
    );

    assert.equal(await database.user.findUnique({ where: { id: authorId } }), null);
    assert.ok(await database.user.findUnique({ where: { id: peerId } }));
  } finally {
    await database.user.deleteMany({
      where: { id: { in: [authorId, peerId] } },
    });
    await database.$disconnect();
  }
});
