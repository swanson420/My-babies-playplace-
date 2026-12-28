import type { D1Database } from '../shared/db.js';

export type Role = 'admin' | 'kid';

export interface AccountsEnv {
  DB: D1Database;
  PIN_SECRET: string;
  SETUP_CODE: string;
  RECOVERY_CODE?: string;
}

export interface PublicAccount {
  id: string;
  role: Role;
  displayName: string;
  avatar: string;
  color: string;
  isActive: boolean;
}

export interface WhoAmI {
  id: string;
  role: Role;
  isActive: boolean;
  displayName: string;
  avatar: string;
  color: string;
  /** When their visit before this one was. Null on their first visit. */
  lastHereAt: number | null;
  /** When the parent last gave them a new PIN. Null if never. */
  pinResetAt: number | null;
}

export interface WelcomePayload {
  displayName: string;
  avatar: string;
  color: string;
  lastHereAt: number | null;
}

export interface SetupPersonInput {
  id?: string;
  role: Role;
  displayName: string;
  avatar: string;
  color: string;
  pin: string;
}

export interface LoginResult {
  ok: true;
  token: string;
  account: PublicAccount;
  welcome: WelcomePayload;
  pinWasReset: boolean;
  message: string;
}
