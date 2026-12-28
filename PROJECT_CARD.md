# Project card

Paste everything below at the start of each module, and again at every scope check.

```
PROJECT CARD. These are facts. If your code disagrees, your code is wrong.

- Roles: only 'admin' and 'kid'. A person has id, role, isActive,
  displayName, avatar, color, lastHereAt.
- Login: requireUser(request, env) and requireAdmin(request, env), from
  '../accounts/index.js'. They throw when the answer is no.
- Everyone's names: listPeople(env), same place.
- Shared tools: AppError, json, readJson, safeDecode, logProblem, and serve,
  from '../shared/http.js'. Database types are in '../shared/db.js'.
- An AppError keeps its code in err.body.code, not err.code.
- Every module exports one handler that returns serve('<module>', request,
  async () => { ... }). It always returns a Response, never null.
- Every JSON reply has ok: true or ok: false.
- Addresses start with /<module>/. There is no /api.
- Tables go in the next numbered file in migrations/. Used so far: 0001
  accounts, 0002 files. Times are milliseconds and end in _at.
- Things people made link to accounts(id) with no CASCADE. Things the site
  keeps about them use ON DELETE CASCADE.
- Modules import only from another module's index.js, never its other files.
- Saving together: return prepared statements, and the caller runs them in
  one env.DB.batch.
- No new packages.

FILES, from '../files/index.js'. Settings type: FilesEnv.
- uploadPendingFile(env, { kind, originalName, scope, ownerId, createdBy },
  body, length) returns the file. Kinds: song, game, image, save.
- planCommitFile(env, fileId).statements and
  planDeleteFile(env, fileId).statements go in your batch.
- getFileById(env, fileId), getFileResponse(request, env, fileId), and
  deleteFileObject(env, r2Key).
- Your module checks who is allowed. Files doesn't.
- Any column holding a file's ID must be REFERENCES files(id), no CASCADE.

If you need something that isn't on this card or in a file you've been
shown, don't make up a name. Write UNVERIFIED and say what you need to see.
```
