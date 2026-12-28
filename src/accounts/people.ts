import { AccountsService } from './service.js';
import type { AccountsEnv, PublicAccount } from './types.js';

/** The whole family, parent first. People who are turned off are included: old messages still need a name. */
export async function listPeople(env: AccountsEnv): Promise<PublicAccount[]> {
  return new AccountsService(env).listProfiles();
}
