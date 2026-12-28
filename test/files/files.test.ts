import assert from 'node:assert/strict';
import test from 'node:test';
import {
  TOTAL_QUOTA_BYTES,
  cleanupOrphans,
  deleteFileObject,
  getFileById,
  getFileResponse,
  getStorageUsage,
  handleFilesRequest,
  listFilesForBackup,
  planCommitFile,
  planDeleteFile,
  restoreFile,
  uploadPendingFile,
} from '../../src/files/index.js';
import { AppError } from '../../src/shared/http.js';
import worker from '../../src/worker.js';
import type { SiteEnv } from '../../src/worker.js';
import { createMemoryR2Bucket } from '../shared/r2-memory.js';
import { createTestEnv } from '../shared/site.js';

function makePngBytes(extra = 16): Uint8Array {
  const header = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d];
  const bytes = new Uint8Array(header.length + extra);
  bytes.set(header, 0);
  for (let i = header.length; i < bytes.length; i++) bytes[i] = i & 0xff;
  return bytes;
}

function makeStream(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

function failedWith(err: unknown, status: number, code: string): boolean {
  return err instanceof AppError && err.status === status && err.body.code === code;
}

async function seedAccount(
  env: SiteEnv,
  id: string,
  role: 'admin' | 'kid'
): Promise<void> {
  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO accounts
       (id, role, display_name, avatar, color, pin_salt, pin_hash, created_at, updated_at)
     VALUES (?, ?, ?, 'fox', 'blue', 'x', 'x', ?, ?)`
  )
    .bind(id, role, id, now, now)
    .run();
}

async function logIn(env: SiteEnv, accountId: string, pin: string): Promise<string> {
  const post = async (path: string, body: object) =>
    (await worker.fetch(new Request(`https://x${path}`, { method: 'POST', body: JSON.stringify(body) }), env))
      .json() as Promise<{ token: string }>;
  const person = (id: string, role: string, pin: string) => ({ id, role, pin, displayName: id, avatar: 'a', color: 'c' });
  await post('/accounts/setup', { setupCode: 'one', people: [person('admin', 'admin', '1234'), person('kid1', 'kid', '0042')] });
  return (await post('/accounts/login', { accountId, pin, deviceId: accountId })).token;
}

test('R2 stand-in rejects raw streams with no known length', async () => {
  const bucket = createMemoryR2Bucket();
  await assert.rejects(
    () => bucket.put('image/raw', makeStream(makePngBytes())),
    /FixedLengthStream/
  );
});

test('uploadPendingFile rejects missing knownLength with 411 SIZE_REQUIRED', async () => {
  const env = await createTestEnv();
  await seedAccount(env, 'acct_admin', 'admin');

  await assert.rejects(
    () =>
      uploadPendingFile(
        env,
        {
          kind: 'image',
          originalName: 'drawing.png',
          scope: 'personal',
          ownerId: 'acct_admin',
          createdBy: 'acct_admin',
        },
        makeStream(makePngBytes())
      ),
    (err) => failedWith(err, 411, 'SIZE_REQUIRED')
  );
});

test('GET /files/usage and POST /files/cleanup enforce real admin, kid, and unauthenticated checks', async () => {
  const routes = [
    { path: '/files/usage', method: 'GET' },
    { path: '/files/cleanup', method: 'POST', body: JSON.stringify({}) },
  ] as const;

  const makeReq = (route: (typeof routes)[number], token?: string) => {
    const headers: Record<string, string> = {};
    if (route.method === 'POST') headers['content-type'] = 'application/json';
    if (token) headers.authorization = `Bearer ${token}`;
    return new Request(`https://x${route.path}`, {
      method: route.method,
      headers,
      body: route.method === 'POST' ? route.body : undefined,
    });
  };

  // Unauthenticated: 401 on both routes
  {
    const env = await createTestEnv();
    for (const route of routes) {
      const res = await handleFilesRequest(makeReq(route), env);
      assert.equal(res.status, 401, `${route.method} ${route.path} without token should be 401`);
    }
  }

  // Logged-in kid1 / 0042: 403 ADMIN_ONLY on both routes
  {
    const env = await createTestEnv();
    const kidToken = await logIn(env, 'kid1', '0042');
    for (const route of routes) {
      const res = await handleFilesRequest(makeReq(route, kidToken), env);
      assert.equal(res.status, 403, `${route.method} ${route.path} as kid1 should be 403`);
      const body = (await res.json()) as { code?: string };
      assert.equal(body.code, 'ADMIN_ONLY', `${route.method} ${route.path} as kid1 should return ADMIN_ONLY`);
    }
  }

  // Logged-in admin / 1234: 200 on both routes
  {
    const env = await createTestEnv();
    const adminToken = await logIn(env, 'admin', '1234');
    for (const route of routes) {
      const res = await handleFilesRequest(makeReq(route, adminToken), env);
      assert.equal(res.status, 200, `${route.method} ${route.path} as admin should be 200`);
    }
  }
});

test('POST /files and GET /files/:id return 404 NOT_FOUND', async () => {
  const env = await createTestEnv();

  const postRes = await handleFilesRequest(
    new Request('https://family.local/files', { method: 'POST' }),
    env
  );
  assert.equal(postRes.status, 404);

  const getRes = await handleFilesRequest(
    new Request('https://family.local/files/file_000000000000000000000001', {
      method: 'GET',
    }),
    env
  );
  assert.equal(getRes.status, 404);
});

test('failed R2 delete stays in r2_deletes, counts toward 8 GB, and is retried by cleanupOrphans', async () => {
  const env = await createTestEnv();
  await seedAccount(env, 'acct_admin', 'admin');
  const bytes = makePngBytes(64);

  const uploaded = await uploadPendingFile(
    env,
    {
      kind: 'image',
      originalName: 'retry.png',
      scope: 'personal',
      ownerId: 'acct_admin',
      createdBy: 'acct_admin',
    },
    bytes
  );
  await env.DB.batch(planCommitFile(env, uploaded.id).statements);
  await env.DB.batch(planDeleteFile(env, uploaded.id).statements);

  const realDelete = env.FILES_BUCKET.delete.bind(env.FILES_BUCKET);
  env.FILES_BUCKET.delete = async () => {
    throw new Error('R2 temporarily unavailable');
  };

  await assert.rejects(() => deleteFileObject(env, uploaded.r2Key), /temporarily unavailable/);

  const usageBefore = await getStorageUsage(env);
  assert.equal(usageBefore.pendingDeleteBytes, bytes.byteLength);
  assert.equal(usageBefore.totalBytes, bytes.byteLength);

  env.FILES_BUCKET.delete = realDelete;
  const result = await cleanupOrphans(env, 24 * 60 * 60 * 1000);
  assert.equal(result.retriedDeletes, 1);

  const usageAfter = await getStorageUsage(env);
  assert.equal(usageAfter.pendingDeleteBytes, 0);
  assert.equal(usageAfter.totalBytes, 0);
  assert.equal(await env.FILES_BUCKET.head(uploaded.r2Key), null);
});

test('failed auto-cleanup during upload does not stop the upload', async () => {
  const env = await createTestEnv();
  await seedAccount(env, 'acct_admin', 'admin');

  const old = await uploadPendingFile(
    env,
    {
      kind: 'image',
      originalName: 'stale.png',
      scope: 'personal',
      ownerId: 'acct_admin',
      createdBy: 'acct_admin',
    },
    makePngBytes(32)
  );
  await env.DB.prepare(`UPDATE files SET created_at = ? WHERE id = ?`)
    .bind(Date.now() - 48 * 60 * 60 * 1000, old.id)
    .run();

  const realDelete = env.FILES_BUCKET.delete.bind(env.FILES_BUCKET);
  env.FILES_BUCKET.delete = async () => {
    throw new Error('R2 delete failed during auto-cleanup');
  };

  try {
    const fresh = await uploadPendingFile(
      env,
      {
        kind: 'image',
        originalName: 'fresh.png',
        scope: 'personal',
        ownerId: 'acct_admin',
        createdBy: 'acct_admin',
      },
      makePngBytes(40)
    );
    assert.equal(fresh.status, 'pending');
    assert.ok(await env.FILES_BUCKET.head(fresh.r2Key));
  } finally {
    env.FILES_BUCKET.delete = realDelete;
  }
});

test('a restored file keeps its ID, dates, and bytes, even with its old delete still waiting', async () => {
  const env = await createTestEnv();
  await seedAccount(env, 'acct_admin', 'admin');
  const originalBytes = makePngBytes(128);

  const uploaded = await uploadPendingFile(
    env,
    {
      kind: 'image',
      originalName: 'family-photo.png',
      scope: 'family',
      ownerId: null,
      createdBy: 'acct_admin',
    },
    originalBytes
  );
  const committedAt = Date.now();
  await env.DB.batch(planCommitFile(env, uploaded.id, committedAt).statements);

  const page = await listFilesForBackup(env, null, 10);
  const exported = page.items.find((f) => f.id === uploaded.id);
  assert.ok(exported);

  const origRes = await getFileResponse(
    new Request(`https://internal/files/${uploaded.id}`),
    env,
    uploaded.id
  );
  const backupBytes = new Uint8Array(await origRes.arrayBuffer());

  // Delete record (queues into r2_deletes) without confirming R2 delete yet
  await env.DB.batch(planDeleteFile(env, uploaded.id).statements);

  const restored = await restoreFile(
    env,
    exported,
    backupBytes
  );

  assert.equal(restored.id, uploaded.id);
  assert.equal(restored.status, 'committed');
  assert.equal(restored.committedAt, committedAt);
  assert.notEqual(restored.r2Key, uploaded.r2Key);
  assert.deepEqual(await getFileById(env, uploaded.id), restored);
  await assert.rejects(restoreFile(env, exported, backupBytes), (err) => failedWith(err, 409, 'FILE_ALREADY_THERE'));

  // Subsequent cleanup must NOT delete the newly restored file
  await cleanupOrphans(env, 0);
  const restoredRes = await getFileResponse(
    new Request(`https://internal/files/${uploaded.id}`),
    env,
    uploaded.id
  );
  const restoredBytes = new Uint8Array(await restoredRes.arrayBuffer());
  assert.deepEqual(restoredBytes, originalBytes);
});

test('restoreFile respects the 8 GB quota', async () => {
  const env = await createTestEnv();
  await seedAccount(env, 'acct_admin', 'admin');

  // Fill quota with a single large committed record entry
  await env.DB.prepare(
    `INSERT INTO files (
       id, r2_key, kind, original_name, content_type, size_bytes,
       scope, owner_id, created_by, status, created_at, committed_at
     ) VALUES (?, ?, 'game', 'huge.gba', 'application/octet-stream', ?, 'family', NULL, 'acct_admin', 'committed', ?, ?)`
  )
    .bind('file_existing_full_quota_1', 'game/file_existing_full_quota_1', TOTAL_QUOTA_BYTES, Date.now(), Date.now())
    .run();

  const bytes = makePngBytes(16);
  await assert.rejects(
    () =>
      restoreFile(
        env,
        {
          id: 'file_restore_over_quota_01',
          r2Key: 'image/file_restore_over_quota_01',
          kind: 'image',
          originalName: 'over.png',
          contentType: 'image/png',
          sizeBytes: bytes.byteLength,
          scope: 'family',
          ownerId: null,
          createdBy: 'acct_admin',
          status: 'committed',
          createdAt: Date.now(),
          committedAt: Date.now(),
        },
        bytes
      ),
    (err) => failedWith(err, 507, 'QUOTA_EXCEEDED')
  );
});

test('deleteFileObject refuses to delete an R2 object still referenced by a files record', async () => {
  const env = await createTestEnv();
  await seedAccount(env, 'acct_admin', 'admin');
  const bytes = makePngBytes(48);

  const uploaded = await uploadPendingFile(
    env,
    {
      kind: 'image',
      originalName: 'live.png',
      scope: 'personal',
      ownerId: 'acct_admin',
      createdBy: 'acct_admin',
    },
    bytes
  );
  await env.DB.batch(planCommitFile(env, uploaded.id).statements);

  // Even if a stale r2_deletes row somehow exists, deleteFileObject must keep the R2 object.
  await env.DB.prepare(
    `INSERT INTO r2_deletes (r2_key, size_bytes, created_at) VALUES (?, ?, ?)`
  )
    .bind(uploaded.r2Key, bytes.byteLength, Date.now() - 10_000)
    .run();

  await deleteFileObject(env, uploaded.r2Key);

  assert.ok(await env.FILES_BUCKET.head(uploaded.r2Key));
  const stale = await env.DB.prepare(`SELECT r2_key FROM r2_deletes WHERE r2_key = ?`)
    .bind(uploaded.r2Key)
    .first();
  assert.equal(stale, null);
});

test('a restore that fails leaves no trace, and trying again works', async () => {
  const env = await createTestEnv();
  await seedAccount(env, 'acct_admin', 'admin');
  const bytes = makePngBytes(32);
  const input = { kind: 'image', originalName: 'a.png', scope: 'family', ownerId: null, createdBy: 'acct_admin' } as const;
  const { id } = await uploadPendingFile(env, input, bytes);
  await env.DB.batch(planCommitFile(env, id).statements);
  const [record] = (await listFilesForBackup(env, null, 10)).items;
  await env.DB.batch(planDeleteFile(env, id).statements);
  await deleteFileObject(env, record.r2Key);

  const realPut = env.FILES_BUCKET.put;
  env.FILES_BUCKET.put = async () => {
    throw new Error('R2 write failed mid-restore');
  };
  await assert.rejects(restoreFile(env, record, bytes), (err) => failedWith(err, 502, 'UPLOAD_FAILED'));
  env.FILES_BUCKET.put = realPut;
  assert.equal(await getFileById(env, id), null);
  assert.equal((await getStorageUsage(env)).totalBytes, 0);

  assert.equal((await restoreFile(env, record, bytes)).status, 'committed');
});

test('an upload that is not the size it said is refused and leaves nothing behind', async () => {
  const env = await createTestEnv();
  await seedAccount(env, 'acct_admin', 'admin');
  const bytes = makePngBytes(32);
  const input = { kind: 'image', originalName: 'a.png', scope: 'family', ownerId: null, createdBy: 'acct_admin' } as const;
  for (const length of [bytes.length - 1, bytes.length + 1]) {
    await assert.rejects(uploadPendingFile(env, input, makeStream(bytes), length), (err) => failedWith(err, 502, 'UPLOAD_FAILED'));
  }
  assert.equal((await getStorageUsage(env)).totalBytes, 0);
});

test('if R2 and the delete queue both fail, the upload is still remembered for cleanup', async () => {
  const env = await createTestEnv();
  await seedAccount(env, 'acct_admin', 'admin');
  const input = { kind: 'image', originalName: 'a.png', scope: 'family', ownerId: null, createdBy: 'acct_admin' } as const;
  env.FILES_BUCKET.put = env.FILES_BUCKET.delete = async () => {
    throw new Error('R2 is down');
  };
  await env.DB.exec('ALTER TABLE r2_deletes RENAME TO hidden');
  const realPrepare = env.DB.prepare.bind(env.DB);
  env.DB.prepare = (sql) => realPrepare(sql.includes('INSERT INTO r2_deletes') ? sql : sql.replaceAll('r2_deletes', 'hidden'));
  await assert.rejects(uploadPendingFile(env, input, makePngBytes()), (err) => failedWith(err, 502, 'UPLOAD_FAILED'));
  env.DB.prepare = realPrepare;
  const row = await env.DB.prepare('SELECT status FROM files').first<{ status: string }>();
  assert.equal(row?.status, 'pending');
});

test('songs, games, saves, and pictures come back the same, whole or in part', async () => {
  const env = await createTestEnv();
  await seedAccount(env, 'acct_admin', 'admin');
  const samples = [
    ['song', 'a.mp3', new Uint8Array([0x49, 0x44, 0x33, ...Array(60).fill(7)]), 'audio/mpeg'],
    ['game', 'a.gba', new Uint8Array(200).fill(9), 'application/octet-stream'],
    ['save', 'a.srm', new Uint8Array([1, 2, 3, 4]), 'application/octet-stream'],
    ['image', 'a.png', makePngBytes(), 'image/png'],
  ] as const;
  for (const [kind, originalName, bytes, type] of samples) {
    const { id } = await uploadPendingFile(
      env,
      { kind, originalName, scope: 'personal', ownerId: 'acct_admin', createdBy: 'acct_admin' },
      makeStream(bytes),
      bytes.length
    );
    const get = (headers = {}) => getFileResponse(new Request('https://x/a', { headers }), env, id);
    await assert.rejects(get(), (err) => failedWith(err, 404, 'FILE_NOT_FOUND'));
    await env.DB.batch(planCommitFile(env, id).statements);

    const whole = await get();
    assert.equal(whole.headers.get('content-type'), type);
    assert.deepEqual(new Uint8Array(await whole.arrayBuffer()), bytes);
    const etag = whole.headers.get('etag')!;
    assert.match(etag, /^".+"$/);
    assert.equal((await get({ 'if-none-match': etag })).status, 304);
    const part = await get({ range: 'bytes=1-2', 'if-range': etag });
    assert.equal(part.status, 206);
    assert.deepEqual(new Uint8Array(await part.arrayBuffer()), bytes.slice(1, 3));
    assert.equal((await get({ range: 'bytes=9999-' })).status, 416);
  }
});

test('a kid with files can be turned off but not removed', async () => {
  const env = await createTestEnv();
  const token = await logIn(env, 'admin', '1234');
  await uploadPendingFile(
    env,
    { kind: 'save', originalName: 'a', scope: 'personal', ownerId: 'kid1', createdBy: 'admin' },
    new Uint8Array(4)
  );
  const res = await worker.fetch(
    new Request('https://x/accounts/admin/people/kid1', { method: 'DELETE', headers: { authorization: `Bearer ${token}` } }),
    env
  );
  assert.equal(((await res.json()) as { code: string }).code, 'PERSON_IN_USE');
});

test('5 stuck r2_deletes entries do not block a newer queued delete', async () => {
  const env = await createTestEnv();
  const baseTime = Date.now() - 10_000;

  // Insert 5 older stuck keys that always fail R2 delete
  const stuckKeys = new Set<string>();
  for (let i = 1; i <= 5; i++) {
    const key = `image/stuck_${i}`;
    stuckKeys.add(key);
    await env.DB.prepare(
      `INSERT INTO r2_deletes (r2_key, size_bytes, created_at) VALUES (?, ?, ?)`
    )
      .bind(key, 100, baseTime + i)
      .run();
  }

  // Insert 1 newer healthy key behind them
  const goodKey = 'image/healthy_newest';
  await env.FILES_BUCKET.put(goodKey, makePngBytes(8), {
    httpMetadata: { contentType: 'image/png' },
  });
  await env.DB.prepare(
    `INSERT INTO r2_deletes (r2_key, size_bytes, created_at) VALUES (?, ?, ?)`
  )
    .bind(goodKey, 100, baseTime + 100)
    .run();

  const realDelete = env.FILES_BUCKET.delete.bind(env.FILES_BUCKET);
  env.FILES_BUCKET.delete = async (keys: string | string[]) => {
    const list = Array.isArray(keys) ? keys : [keys];
    for (const k of list) {
      if (stuckKeys.has(k)) throw new Error(`Stuck delete for ${k}`);
    }
    return realDelete(keys);
  };

  try {
    // Pass 1: attempts the 5 oldest stuck keys, fails each, and bumps them to the back
    const pass1 = await cleanupOrphans(env, 24 * 60 * 60 * 1000, 5);
    assert.equal(pass1.retriedDeletes, 0);

    // Pass 2: the newer healthy key is now at the front of the queue and succeeds
    const pass2 = await cleanupOrphans(env, 24 * 60 * 60 * 1000, 5);
    assert.equal(pass2.retriedDeletes, 1);

    assert.equal(await env.FILES_BUCKET.head(goodKey), null);
    const remainingGood = await env.DB.prepare(`SELECT r2_key FROM r2_deletes WHERE r2_key = ?`)
      .bind(goodKey)
      .first();
    assert.equal(remainingGood, null);
  } finally {
    env.FILES_BUCKET.delete = realDelete;
  }
});
