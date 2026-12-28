# Project card

Paste everything below at the start of each module, and again at every scope check.

```
PROJECT CARD. These are facts. If your code disagrees, your code is wrong.

PEOPLE
- Roles: only 'admin' and 'kid'. There is one admin, the parent.
- requireUser(request, env) and requireAdmin(request, env), from
  '../accounts/index.js', return who: id, role, isActive, displayName,
  avatar, color, lastHereAt, pinResetAt. They throw when the answer is no.
- listPeople(env), same place, returns everyone, even people turned off.

SHAPE
- Code in src/<module>/, with index.ts as its only public file. Import from
  another module's index.js, never its other files.
- A module only uses modules built before it. Never the other way around.
- Settings type: export interface ChatEnv extends NoticesEnv {}. Add yours to
  SiteEnv in src/worker.ts, one line to MODULES there, and any new setting to
  createTestEnv() in test/shared/site.ts.
- One handler, returning serve('<module>', request, async () => { ... }).
  It always returns a Response, never null.
- Addresses start with /<module>/. There is no /api.
- From '../shared/http.js': AppError, json, readJson, safeDecode, logProblem,
  serve. Database types are in '../shared/db.js'.
- throw new AppError(status, 'CODE', 'Message a kid can read.'). Its code is
  err.body.code, not err.code.
- Every JSON reply has ok: true or ok: false.
- No new packages.

TABLES
- One new file in migrations/, numbered like the module. Never change an
  older one. snake_case. Times are milliseconds and end in _at.
- Things people made or own link to accounts(id) with no CASCADE. Things the
  site keeps about them use ON DELETE CASCADE.
- Never WITHOUT ROWID, and no table that links to itself.
- D1 allows 100 ? in one statement.
- Export <module>Backup, a list with one tableBackup(table, keys, others) for
  each table, from '../shared/backup.js'. If one table links to another, the
  one it links to goes first. src/accounts/backup.ts is the example.

SAVING
- When one tap changes two modules, one module runs it. The others hand it
  prepared statements, and they all go in one env.DB.batch.
- A batch does not stop because an UPDATE changed 0 rows. To make it stop,
  break a UNIQUE or CHECK rule on purpose, or put the condition in the
  statement and look at meta.changes after.
- Checking first and saving after isn't safe with two phones. Put the check
  in the statement.
- Double taps: the phone makes a random id for each new thing and sends it.
  If that id is already there and belongs to the same person, answer with the
  saved one and do nothing else. If it's somebody else's, NOT_FOUND.
- Something you may not see is NOT_FOUND, the same as if it isn't there.
- Phones ask what's new every few seconds. Those requests never write.

FILES, from '../files/index.js'. Settings type: FilesEnv.
- The file is the whole request body. Everything else goes in the address,
  after the ?. Check the double tap id before uploading.
- uploadPendingFile(env, { kind, originalName, scope, ownerId, createdBy },
  request.body, Number(request.headers.get('content-length'))) returns the
  file. Kinds: song, game, image, save. scope is 'personal' with an ownerId,
  or 'family' with ownerId null.
- originalName needs the right ending. For pictures, 'picture.png' is fine
  for any type, because the real type is checked from the file itself.
- Saving, in one batch: your row, then
  planCommitFile(env, file.id).statements.
- Deleting: getFileById(env, fileId) first, for its r2Key. Then one batch:
  your row's delete or change, then planDeleteFile(env, fileId).statements.
  Then deleteFileObject(env, r2Key).
- getFileResponse(request, env, fileId) sends it. Files doesn't check who is
  asking. You do that first.
- Any column holding a file's ID is REFERENCES files(id), no CASCADE.

TESTS
- Start with createFamily() from test/shared/family.ts: a parent and three
  kids, logged in. send('kid1', 'POST /chat/...', { ... }) sends as them.
- Test through the addresses, not by calling the insides.

DONE WHEN
- npm run check and npm test both pass. Don't say they do unless you ran them.
- Everything under Tests in the spec has a test.
- src/<module>/HANDOFF.md says what it gives, its addresses, and its errors,
  copied from the code. src/accounts/HANDOFF.md is the example.

If you need something that isn't on this card, in the spec, or in a file
you've been shown, don't make up a name. Write UNVERIFIED and say what you
need to see.
```
