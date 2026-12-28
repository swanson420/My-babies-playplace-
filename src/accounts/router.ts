import { AppError, json, readJson, safeDecode, serve } from '../shared/http.js';
import {
  buildSessionCookie,
  clearSessionCookie,
  getCookieToken,
  getTokens,
  requireAdmin,
  requireLogin,
  requireUser,
} from './identity.js';
import { MESSAGES } from './messages.js';
import { AccountsService } from './service.js';
import type { AccountsEnv, SetupPersonInput } from './types.js';

/** Unlocking every phone takes a truly empty request, never a broken or misspelled one. */
async function readUnlock(request: Request): Promise<{ deviceId?: unknown }> {
  if (!(await request.clone().text()).trim()) return {};
  const body = await readJson<{ deviceId?: unknown }>(request);
  if (Object.keys(body).some((key) => key !== 'deviceId')) {
    throw new AppError(400, 'INVALID_UNLOCK', MESSAGES.badUnlock);
  }
  return body;
}

export async function handleAccountsRequest(request: Request, env: AccountsEnv): Promise<Response> {
  return serve('accounts', request, async () => {
    const service = new AccountsService(env);
    const path = new URL(request.url).pathname;
    const method = request.method.toUpperCase();

    if (method === 'GET' && path === '/accounts/profiles') {
      return json({ ok: true, profiles: await service.listProfiles() });
    }

    if (method === 'POST' && path === '/accounts/setup') {
      const body = await readJson<{ setupCode?: unknown; people?: SetupPersonInput[] }>(request);
      const accounts = await service.setup(body.setupCode, body.people ?? []);
      return json({ ok: true, accounts }, 201);
    }

    if (method === 'POST' && path === '/accounts/recover') {
      const body = await readJson<{ recoveryCode?: unknown; newPin?: unknown }>(request);
      await service.recoverAdminPin(body.recoveryCode, body.newPin);
      return json({ ok: true, message: MESSAGES.saved });
    }

    if (method === 'POST' && path === '/accounts/login') {
      const body = await readJson<{ accountId?: unknown; pin?: unknown; deviceId?: unknown }>(request);
      const result = await service.login(
        { accountId: body.accountId, pin: body.pin, deviceId: body.deviceId },
        Date.now(),
        getTokens(request)
      );
      return json(result, 200, { 'set-cookie': buildSessionCookie(result.token) });
    }

    if (method === 'POST' && path === '/accounts/logout') {
      await service.logout(getTokens(request));
      return json({ ok: true, message: MESSAGES.loggedOut }, 200, {
        'set-cookie': clearSessionCookie(),
      });
    }

    if (method === 'POST' && path === '/accounts/switch') {
      const body = await readJson<{ newAccountId?: unknown; pin?: unknown; deviceId?: unknown }>(request);
      const result = await service.switchPerson(getTokens(request), {
        newAccountId: body.newAccountId,
        pin: body.pin,
        deviceId: body.deviceId,
      });
      return json(result, 200, { 'set-cookie': buildSessionCookie(result.token) });
    }

    if (method === 'GET' && path === '/accounts/me') {
      const { who, token } = await requireLogin(request, env);
      // Opening the app renews the cookie too, so the phone doesn't forget them.
      const renewed = token === getCookieToken(request) ? { 'set-cookie': buildSessionCookie(token) } : undefined;
      return json({ ok: true, me: who }, 200, renewed);
    }

    if (method === 'PATCH' && path === '/accounts/me') {
      const who = await requireUser(request, env);
      const body = await readJson<{ avatar?: unknown; color?: unknown }>(request);
      const account = await service.updateOwnLook(who, body);
      return json({ ok: true, account, message: MESSAGES.saved });
    }

    if (method === 'POST' && path === '/accounts/admin/people') {
      await requireAdmin(request, env);
      const body = await readJson<{
        id?: unknown;
        displayName?: unknown;
        avatar?: unknown;
        color?: unknown;
        pin?: unknown;
      }>(request);
      const account = await service.adminAddKid({
        id: body.id,
        displayName: body.displayName,
        avatar: body.avatar,
        color: body.color,
        pin: body.pin,
      });
      return json({ ok: true, account }, 201);
    }

    const editMatch = path.match(/^\/accounts\/admin\/people\/([^/]+)$/);
    if (method === 'PATCH' && editMatch) {
      await requireAdmin(request, env);
      const body = await readJson<{ displayName?: unknown; avatar?: unknown; color?: unknown }>(request);
      const account = await service.adminEditPerson(safeDecode(editMatch[1]), body);
      return json({ ok: true, account, message: MESSAGES.saved });
    }

    if (method === 'DELETE' && editMatch) {
      await requireAdmin(request, env);
      await service.adminRemoveUnused(safeDecode(editMatch[1]));
      return json({ ok: true, message: MESSAGES.removed });
    }

    const resetMatch = path.match(/^\/accounts\/admin\/people\/([^/]+)\/reset-pin$/);
    if (method === 'POST' && resetMatch) {
      await requireAdmin(request, env);
      const body = await readJson<{ newPin?: unknown }>(request);
      await service.adminResetPin(safeDecode(resetMatch[1]), body.newPin);
      return json({ ok: true, message: MESSAGES.saved });
    }

    const unlockMatch = path.match(/^\/accounts\/admin\/people\/([^/]+)\/unlock$/);
    if (method === 'POST' && unlockMatch) {
      await requireAdmin(request, env);
      const body = await readUnlock(request);
      await service.adminUnlock(safeDecode(unlockMatch[1]), body.deviceId);
      return json({ ok: true, message: MESSAGES.unlocked });
    }

    const activeMatch = path.match(/^\/accounts\/admin\/people\/([^/]+)\/active$/);
    if (method === 'POST' && activeMatch) {
      await requireAdmin(request, env);
      const body = await readJson<{ isActive?: unknown }>(request);
      const account = await service.adminSetActive(safeDecode(activeMatch[1]), body.isActive);
      return json({ ok: true, account, message: MESSAGES.saved });
    }

    if (method === 'POST' && path === '/accounts/admin/cleanup') {
      await requireAdmin(request, env);
      const result = await service.cleanupExpired();
      return json({ ok: true, ...result });
    }

    return json({ ok: false, code: 'NOT_FOUND', message: 'Not found.' }, 404);
  });
}
