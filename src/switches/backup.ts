import { tableBackup } from '../shared/backup.js';
import type { BackupPart } from '../shared/backup.js';

const featureSwitches = tableBackup(
  'feature_switches',
  ['account_id', 'feature'],
  ['is_on', 'updated_at']
);

export const switchesBackup: BackupPart[] = [featureSwitches];
