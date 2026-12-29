import assert from 'node:assert/strict';
import { createFamily } from '../shared/family.js';
export type F = Awaited<ReturnType<typeof createFamily>>;
export const PNG = new Uint8Array([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137,
  0, 0, 0, 13, 73, 68, 65, 84, 120, 156, 99, 248, 207, 192, 240, 31, 0, 5, 0, 1, 255, 137, 153, 61, 29, 0, 0, 0, 0, 73,
  69, 78, 68, 174, 66, 96, 130,
]);
export const pngHead = { 'content-type': 'image/png', 'content-length': String(PNG.byteLength) };
export const bal = async (f: F, who: string) => (await f.send(who, 'GET /coins/me')).balance;
export const all = async (f: F, sql: string, ...p: unknown[]) =>
  (
    await f.env.DB.prepare(sql)
      .bind(...p)
      .all<any>()
  ).results;
export const sorted = (r: Array<{ status: number }>) => r.map((x) => x.status).sort((a, b) => a - b);
/** Holds the next n saves at the database door until all n are there, then lets them go together. */
export function barrier(f: F, n: number) {
  const real = f.env.DB.batch.bind(f.env.DB);
  let here = 0;
  let open!: () => void;
  const gate = new Promise<void>((r) => (open = r));
  const timer = setTimeout(() => open(), 1500);
  f.env.DB.batch = (async (s: any) => {
    if (++here >= n) {
      clearTimeout(timer);
      open();
    }
    await gate;
    return real(s);
  }) as any;
  return () => {
    clearTimeout(timer);
    f.env.DB.batch = real as any;
    assert.ok(here >= n, `only ${here} of ${n} met at the door`);
  };
}
/** Does `sneak` after the next request passed every check but before it saves. */
export function justBeforeSave(f: F, sneak: () => Promise<unknown>) {
  const real = f.env.DB.batch.bind(f.env.DB);
  let ran = false;
  f.env.DB.batch = (async (s: any) => {
    f.env.DB.batch = real as any;
    await sneak();
    ran = true;
    return real(s);
  }) as any;
  return () => assert.ok(ran, 'the sneak never ran');
}
export async function newGame(f: F, id: string, kind = 'connect4') {
  const r = await f.send('kid1', 'POST /games', { id, kind, mode: 'online', opponents: ['kid2'] });
  assert.equal(r.status, 200);
  assert.equal(r.game.id, id);
  return r.game;
}
export const move = (f: F, who: string, id: string, number: number, m: unknown) =>
  f.send(who, `POST /games/${id}/moves`, { number, move: m });
/** Connect 4 with kid1 one tap from winning (move 7, col 0). */
export async function almostWon(f: F, id: string) {
  await newGame(f, id);
  for (const [i, col] of [0, 1, 0, 1, 0, 1].entries())
    assert.equal((await move(f, i % 2 ? 'kid2' : 'kid1', id, i + 1, { col })).status, 200);
}
export { createFamily };
