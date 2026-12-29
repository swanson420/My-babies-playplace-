// Makes the one file to give a builder for a module: npm run pack 03
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';

const number = process.argv[2]?.toLowerCase().padStart(/[a-z]$/i.test(process.argv[2]) ? 3 : 2, '0');
const spec = readdirSync('specs').find((f) => f.split('-')[0] === number);
if (!spec) {
  console.log('Which one? ' + readdirSync('specs').map((f) => f.split('-')[0]).join(', '));
  process.exit(1);
}

const specText = readFileSync(`specs/${spec}`, 'utf8');
const files = [
  'PROJECT_CARD.md',
  `specs/${spec}`,
  'src/worker.ts',
  'src/shared/http.ts',
  'src/shared/db.ts',
  'src/shared/backup.ts',
  'src/accounts/HANDOFF.md',
  'src/accounts/backup.ts',
  'test/shared/site.ts',
  'test/shared/family.ts',
];

// The handoff of every module this one uses.
for (const [, name] of specText.matchAll(/^FROM \w+, '\.\.\/(\w+)\/index\.js'/gm)) {
  const handoff = `src/${name}/HANDOFF.md`;
  if (existsSync(handoff)) files.push(handoff);
  else if (!specText.includes(`Folder: \`src/${name}/\``)) console.log(`Careful: ${name} isn't built yet, and this needs it.`);
}

const add = (folder) => {
  if (!existsSync(folder)) return;
  for (const f of readdirSync(folder, { recursive: true })) if (/\.(ts|md)$/.test(f)) files.push(`${folder}/${f}`.replaceAll('\\', '/'));
};
if (/^08[bcd]$/.test(number)) {
  if (!existsSync('src/games')) console.log('Careful: build 08a first.');
  add('src/games');
  add('test/games');
}
if (number === '15' || number === '16') files.push('src/shared/seal.ts');
if (number === '16') {
  files.push('src/files/HANDOFF.md', 'src/files/types.ts');
  for (const d of readdirSync('src', { withFileTypes: true })) if (d.isDirectory() && d.name !== 'shared') files.push(`src/${d.name}/HANDOFF.md`, `src/${d.name}/index.ts`);
}

const ask = `Build the one module in ${files[1]}, and nothing else. PROJECT_CARD.md has the facts. Give every file complete, with its path. That includes worker.ts and site.ts if they change. Stop when the module is done.`;
const body = [...new Set(files)].map((f) => `===== FILE: ${f} =====\n\n${readFileSync(f, 'utf8').trim()}\n`).join('\n\n');
writeFileSync(`pack-${number}.md`, `${ask}\n\n\n${body}`);
console.log(`Made pack-${number}.md (${Math.round((ask.length + body.length) / 1000)} KB)`);
