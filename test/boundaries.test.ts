import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { it } from 'node:test';

/** What is wrong with a file importing `target`, or null. Paths are inside src. */
function problem(file: string, target: string): string | null {
  const [from, to] = [file.split('/'), target.split('/')];
  if (from.length === 1 || from[0] === to[0]) return to.length > 1 && from.length === 1 && to[0] !== 'shared' && to[1] !== 'index.js' ? 'use its index.js' : null;
  if (to[0] === 'shared') return null;
  if (from[0] === 'shared') return 'shared cannot depend on a module';
  return to[1] === 'index.js' && to.length === 2 ? null : 'use its index.js';
}

it('each module keeps to its own folder', () => {
  assert.equal(problem('chat/router.ts', 'accounts/index.js'), null);
  assert.ok(problem('chat/router.ts', 'accounts/service.js'));
  assert.ok(problem('shared/http.ts', 'accounts/index.js'));
  assert.ok(problem('worker.ts', 'accounts/router.js'));

  const files = (readdirSync('src', { recursive: true }) as string[]).filter((f) => f.endsWith('.ts'));
  assert.ok(files.length > 5);
  const loose = files.filter((f) => !f.includes('/') && f !== 'worker.ts');
  assert.deepEqual(loose, [], 'files belong in a module folder or in shared');
  for (const file of files) {
    for (const [, path] of readFileSync(join('src', file), 'utf8').matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g)) {
      const target = normalize(join(dirname(file), path));
      assert.equal(problem(file, target), null, `${file} -> ${target}`);
    }
  }
});

/** Build order. A module may only use the ones before it, so none can end up waiting on each other. */
const ORDER = [
  'accounts', 'files', 'switches', 'notices', 'broken', 'chat', 'coins', 'games', 'drawings',
  'rooms', 'board', 'arcade', 'saves', 'music', 'journals', 'backup',
];

it('modules only use the ones built before them', () => {
  for (const module of readdirSync('src', { withFileTypes: true }).filter((e) => e.isDirectory() && e.name !== 'shared')) {
    const place = ORDER.indexOf(module.name);
    assert.ok(place >= 0, `${module.name} is not in ORDER`);
    for (const file of readdirSync(join('src', module.name), { recursive: true }) as string[]) {
      if (!file.endsWith('.ts')) continue;
      for (const [, used] of readFileSync(join('src', module.name, file), 'utf8').matchAll(/from\s*['"](?:\.\.\/)+(\w+)\//g)) {
        if (ORDER.includes(used)) assert.ok(ORDER.indexOf(used) <= place, `${module.name} uses ${used}`);
      }
    }
  }
});
