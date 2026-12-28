import { tableBackup } from '../shared/backup.js';
import type { BackupPart } from '../shared/backup.js';

const people = tableBackup(
  'accounts',
  ['id'],
  [
    'role', 'display_name', 'avatar', 'color', 'pin_salt', 'pin_hash', 'is_active',
    'pin_reset_notice', 'pin_reset_at', 'auth_version', 'last_seen_at', 'previous_seen_at',
    'created_at', 'updated_at',
  ]
);

/** People and their PINs. Logins, wrong tries, and used codes are left out on purpose. */
export const accountsBackup: BackupPart[] = [
  {
    ...people,
    // A restored site counts as set up, so nobody can run setup on top of it.
    planRestore: (env, rows) => [
      ...people.planRestore(env, rows),
      env.DB.prepare('INSERT OR IGNORE INTO setup_state (id, completed_at) VALUES (1, ?)').bind(Date.now()),
    ],
  },
];
