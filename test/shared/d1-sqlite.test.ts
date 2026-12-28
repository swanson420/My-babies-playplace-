import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { it } from 'node:test';
import { parity } from './d1-parity.js';
import { createSqliteD1, createTestDb } from './d1-sqlite.js';

it('the test database gives the same answers as the real D1', async () => {
  const real = JSON.parse(readFileSync('test/shared/d1-answers.json', 'utf8'));
  assert.ok(Object.keys(real).length > 40);
  assert.deepEqual(JSON.parse(JSON.stringify(await parity(createSqliteD1()))), real);
});

it('the test database refuses what it cannot copy, instead of guessing', async () => {
  const db = await createTestDb();
  for (const sql of ['SELECT 1; SELECT 2', 'BEGIN', 'SELECT :name']) {
    await assert.rejects(() => db.prepare(sql).all(), Error, sql);
  }
});
