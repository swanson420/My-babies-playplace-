import { serve } from '../shared/http.js';
import { routeBackupRequest } from './backup.js';
import type { BackupEnv } from './backup.js';

export type { BackupEnv };

export function handleBackupRequest(request: Request, env: BackupEnv): Promise<Response> {
  return serve('backup', request, () => routeBackupRequest(request, env));
}
