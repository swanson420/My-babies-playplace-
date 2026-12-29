import type { SiteEnv } from '../../src/worker.js';
import { createTestDb } from './d1-sqlite.js';
import { createMemoryR2Bucket, installFixedLengthStreamPolyfill } from './r2-memory.js';

installFixedLengthStreamPolyfill();

/** Everything the whole site needs, for tests. A module that adds a setting adds it here too. */
export async function createTestEnv(): Promise<SiteEnv> {
  return {
    DB: await createTestDb(),
    PIN_SECRET: 'test-server-secret-value',
    PRIVATE_SECRET: 'test-private-secret-value',
    SETUP_CODE: 'one',
    RECOVERY_CODE: 'two',
    FILES_BUCKET: createMemoryR2Bucket(),
    FAMILY_TIME_ZONE: 'UTC',
  };
}
