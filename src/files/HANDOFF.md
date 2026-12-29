# Files: handoff

Keeps pictures, songs, games, and saves. The bytes go in R2, and what they are goes in D1.

Files doesn't decide who may upload, see, or delete anything. The module that owns the file does, and then asks Files to do it. That's why there's no address for uploading or viewing a file here.

## What it takes

| Kind | Biggest | File names |
|---|---|---|
| `song` | 15 MB | `.mp3`, `.m4a` |
| `game` | 40 MB | `.sfc`, `.smc`, `.gba` |
| `image` | 5 MB | `.jpg`, `.jpeg`, `.png`, `.webp`, `.gif` |
| `save` | 5 MB | any |

Songs and pictures are checked to be what they say they are. Games and saves only go by name and size. Everything together stops at 8 GB, which keeps R2 free.

## Using it from another module

Import only from `../files/index.js`. Your module's settings need `FilesEnv`, which includes everything Accounts needs.

**Link it.** Any column that holds a file's ID must be `REFERENCES files(id)`, without `ON DELETE CASCADE`. That link is the only thing that tells cleanup the file is being used.

**Upload.** Save the file first, then commit it in the same batch as your own record:

```ts
const who = await requireUser(request, env);
const file = await uploadPendingFile(
  env,
  { kind: 'image', originalName, scope: 'personal', ownerId: who.id, createdBy: who.id },
  request.body,
  Number(request.headers.get('content-length'))
);
await env.DB.batch([
  env.DB.prepare('INSERT INTO drawings (id, file_id) VALUES (?, ?)').bind(id, file.id),
  ...planCommitFile(env, file.id).statements,
]);
```

- Send the file as the whole request body, not as a form. The size is required and has to be right.
- `scope` is `personal` with an `ownerId`, or `family` with `ownerId: null`.
- A file that never gets committed is deleted by itself after a day.

**Show.** Check that this person may see it, then:

```ts
return getFileResponse(request, env, fileId);
```

It handles skipping around in a song and not downloading the same thing twice. Browsers may keep a copy for an hour, so set your own `cache-control` on anything private to one kid on a shared phone.

**Delete.** Look up the file, do the batch, then remove the bytes:

```ts
const file = await getFileById(env, fileId);
if (!file) throw new AppError(404, 'NOT_FOUND', 'That is already gone.');
try {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM drawings WHERE file_id = ?').bind(fileId),
    ...planDeleteFile(env, fileId).statements,
  ]);
} catch (err) {
  rethrowIfFileInUse(err); // FILE_IN_USE if something else still uses it
}
await deleteFileObject(env, file.r2Key).catch((err) => logProblem('drawings delete', err));
```

If that last line fails, the file is still gone for everyone, and cleanup removes the bytes later. Never save `r2Key` in your own table. It changes when a file is restored.

**Back up and restore.** `listFilesForBackup(env, cursor, limit)` gives up to 100 at a time, starting with `null`. Keep going until `nextCursor` is `null`. Get the bytes with `getFileResponse`.

To put one back, call `restoreFile(env, record, bytes)` with the same record. It keeps its ID and dates. Restore accounts first, then files, then everything that links to files. A file that's still there gives `FILE_ALREADY_THERE`, which is safe to skip. One that got cut off halfway doesn't count, and goes in again.

## Settings

| Name | What it is for |
|---|---|
| `FILES_BUCKET` | The R2 bucket |

## Routes

| Route | Who | Send | Reply |
|---|---|---|---|
| `GET /files/usage` | admin | | `ok`, `totalBytes`, `pendingDeleteBytes`, `quotaBytes`, `remainingBytes`, `byKind` |
| `POST /files/cleanup` | admin | `maxAgeMs?` | `ok`, `deletedCount`, `retriedDeletes` |

Cleanup removes uploads nobody finished and retries deletes that failed. It never touches an upload under an hour old. Every upload also runs a small one, so nobody has to press it.

## Errors

| Code | Status | When |
|---|---|---|
| `INVALID_FILE_TYPE` | 400 | Empty, the wrong type, or not what its name says |
| `INVALID_AGE` | 400 | `maxAgeMs` was not a number, 0 or more |
| `FILE_NOT_FOUND` | 404 | No such file, or it was never committed |
| `NOT_FOUND` | 404 | No such address |
| `METHOD_NOT_ALLOWED` | 405 | |
| `FILE_IN_USE` | 409 | Something else still uses this file |
| `FILE_ALREADY_THERE` | 409 | Restoring a file that isn't gone |
| `SIZE_REQUIRED` | 411 | No size was sent |
| `FILE_TOO_LARGE` | 413 | Over the limit for its kind |
| `UPLOAD_FAILED` | 502 | It stopped partway, or wasn't the size it said. Nothing was kept |
| `QUOTA_EXCEEDED` | 507 | The 8 GB is full |
