import { AppError } from '../shared/http.js';
import { MESSAGES } from './messages.js';
import { AccountsService } from './service.js';
import type { AccountsEnv, WhoAmI } from './types.js';

const COOKIE_NAME = 'family_session';
const COOKIE_MAX_AGE = 365 * 24 * 60 * 60; // 1 year

/** The one answer to "who is asking?". A database problem throws; it never looks like "out". */
export type Identity =
  | { status: 'in'; who: WhoAmI; token: string }
  | { status: 'paused'; who: WhoAmI; token: string }
  | { status: 'out' };

export function buildSessionCookie(token: string): string {
  return `${COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Secure; Path=/; Max-Age=${COOKIE_MAX_AGE}`;
}

export function clearSessionCookie(): string {
  return `${COOKIE_NAME}=; HttpOnly; SameSite=Lax; Secure; Path=/; Max-Age=0`;
}

export function getCookieToken(request: Request): string | null {
  for (const pair of (request.headers.get('cookie') ?? '').split(';')) {
    const idx = pair.indexOf('=');
    if (idx === -1 || pair.slice(0, idx).trim() !== COOKIE_NAME) continue;
    const value = pair.slice(idx + 1).trim();
    try {
      return decodeURIComponent(value) || null;
    } catch {
      return value || null;
    }
  }
  return null;
}

/** Every login this request carries: the header's first, then the cookie's. */
export function getTokens(request: Request): string[] {
  const header = /^Bearer\s+(\S+)\s*$/i.exec(request.headers.get('authorization') ?? '')?.[1];
  const tokens = [header, getCookieToken(request)].filter((t): t is string => Boolean(t));
  return [...new Set(tokens)];
}

/** The first login that is real wins, so a stale header can't hide a good cookie. */
export async function identify(request: Request, env: AccountsEnv): Promise<Identity> {
  const service = new AccountsService(env);
  for (const token of getTokens(request)) {
    const who = await service.whoami(token);
    if (who) return { status: who.isActive ? 'in' : 'paused', who, token };
  }
  return { status: 'out' };
}

export async function requireLogin(
  request: Request,
  env: AccountsEnv
): Promise<{ who: WhoAmI; token: string }> {
  const identity = await identify(request, env);
  if (identity.status === 'out') {
    throw new AppError(401, 'NOT_LOGGED_IN', MESSAGES.notLoggedIn);
  }
  if (identity.status === 'paused') {
    throw new AppError(403, 'ACCOUNT_OFF', MESSAGES.accountOff);
  }
  return { who: identity.who, token: identity.token };
}

export async function requireUser(request: Request, env: AccountsEnv): Promise<WhoAmI> {
  return (await requireLogin(request, env)).who;
}

/** Stops the request unless the site has no people yet and the setup code is right. */
export async function requireEmptySite(setupCode: unknown, env: AccountsEnv): Promise<void> {
  await new AccountsService(env).requireEmptySite(setupCode);
}

export async function requireAdmin(request: Request, env: AccountsEnv): Promise<WhoAmI> {
  const who = await requireUser(request, env);
  if (who.role !== 'admin') {
    throw new AppError(403, 'ADMIN_ONLY', MESSAGES.adminOnly);
  }
  return who;
}
