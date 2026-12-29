import { requireAdmin, requireUser } from '../accounts/index.js';
import { getFileResponse } from '../files/index.js';
import type { FilesEnv } from '../files/index.js';
import { requireFeature } from '../switches/index.js';
import type { SwitchesEnv } from '../switches/index.js';
import { AppError, json, safeDecode, serve } from '../shared/http.js';
import {
  buyItem,
  createItem,
  getItemRow,
  listOwnedItems,
  listShopItems,
  updateItem,
} from './items.js';
import { getBalance, getEarned, getEarnedToday, planCredit } from './ledger.js';
import { MAX_COINS_PER_DAY } from './settings.js';
import type { TimeZoneEnv } from './settings.js';

export type CoinsEnv = FilesEnv & SwitchesEnv & TimeZoneEnv;

export { planCredit, getEarned, getBalance, listOwnedItems };
export { coinsBackup } from './backup.js';

function getPathSegments(pathname: string): string[] | null {
  const rest = pathname.replace(/^\/coins\/?/, '').replace(/\/+$/, '');
  if (!rest) return [];
  const raw = rest.split('/');
  if (raw.some((segment) => segment === '')) return null;
  return raw.map(safeDecode);
}

/** Handles all requests under /coins/. Always returns a Response. */
export function handleCoinsRequest(request: Request, env: CoinsEnv): Promise<Response> {
  return serve('coins', request, async () => {
    const url = new URL(request.url);
    const segments = getPathSegments(url.pathname);
    if (segments === null) {
      throw new AppError(404, 'NOT_FOUND', 'Not found.');
    }

    const method = request.method;

    // GET /coins/me
    if (method === 'GET' && segments.length === 1 && segments[0] === 'me') {
      const who = await requireUser(request, env);
      const [balance, earnedToday] = await Promise.all([
        getBalance(env, who.id),
        getEarnedToday(env, who.id),
      ]);
      return json({
        ok: true,
        balance,
        earnedToday,
        mostPerDay: MAX_COINS_PER_DAY,
      });
    }

    // GET /coins/items
    if (method === 'GET' && segments.length === 1 && segments[0] === 'items') {
      const who = await requireFeature(request, env, 'rooms');
      const items = await listShopItems(env, who);
      return json({ ok: true, items });
    }

    // POST /coins/items
    if (method === 'POST' && segments.length === 1 && segments[0] === 'items') {
      const admin = await requireAdmin(request, env);
      const item = await createItem(request, env, admin.id);
      return json({ ok: true, item }, 201);
    }

    // PATCH /coins/items/:id
    if (method === 'PATCH' && segments.length === 2 && segments[0] === 'items') {
      const admin = await requireAdmin(request, env);
      const item = await updateItem(request, env, admin.id, segments[1]);
      return json({ ok: true, item });
    }

    // POST /coins/items/:id/buy
    if (method === 'POST' && segments.length === 3 && segments[0] === 'items' && segments[2] === 'buy') {
      const who = await requireFeature(request, env, 'rooms');
      const result = await buyItem(env, who.id, segments[1]);
      return json({ ok: true, balance: result.balance, item: result.item });
    }

    // GET /coins/items/:id/picture
    if (method === 'GET' && segments.length === 3 && segments[0] === 'items' && segments[2] === 'picture') {
      await requireFeature(request, env, 'rooms');
      const item = await getItemRow(env, segments[1]);
      if (!item || !item.file_id) {
        throw new AppError(404, 'NOT_FOUND', 'That picture could not be found.');
      }
      // Not only for sale or owned ones: visitors see these in other people's rooms.
      return getFileResponse(request, env, item.file_id);
    }

    throw new AppError(404, 'NOT_FOUND', 'Not found.');
  });
}
