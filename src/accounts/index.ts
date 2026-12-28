/**
 * The only file other modules may import from Accounts.
 *
 *   const who = await requireUser(request, env);   // anyone logged in
 *   const who = await requireAdmin(request, env);  // the parent only
 *   const people = await listPeople(env);          // everyone's name and picture
 *
 * The first two stop the request with the right reply when the answer is no.
 */
export { accountsBackup } from './backup.js';
export { identify, requireAdmin, requireEmptySite, requireUser } from './identity.js';
export type { Identity } from './identity.js';
export { listPeople } from './people.js';
export { handleAccountsRequest } from './router.js';
export type { AccountsEnv, PublicAccount, Role, WhoAmI } from './types.js';
