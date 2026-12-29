import { serve } from '../shared/http.js';
import { routeGamesRequest } from './games.js';
import type { GamesEnv } from './games.js';

export type { GamesEnv } from './games.js';
export type { GameRules } from './rules/types.js';
export { gamesBackup } from './backup.js';

export function handleGamesRequest(request: Request, env: GamesEnv): Promise<Response> {
  return serve('games', request, () => routeGamesRequest(request, env));
}
