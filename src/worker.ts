import { handleAccountsRequest } from './accounts/index.js';
import type { AccountsEnv } from './accounts/index.js';
import { handleFilesRequest } from './files/index.js';
import type { FilesEnv } from './files/index.js';
import { handleSwitchesRequest } from './switches/index.js';
import type { SwitchesEnv } from './switches/index.js';
import { handleNoticesRequest } from './notices/index.js';
import type { NoticesEnv } from './notices/index.js';
import { handleBrokenRequest } from './broken/index.js';
import type { BrokenEnv } from './broken/index.js';
import { handleChatRequest } from './chat/index.js';
import type { ChatEnv } from './chat/index.js';
import { handleCoinsRequest } from './coins/index.js';
import type { CoinsEnv } from './coins/index.js';
import { handleGamesRequest } from './games/index.js';
import type { GamesEnv } from './games/index.js';
import { handleDrawingsRequest } from './drawings/index.js';
import type { DrawingsEnv } from './drawings/index.js';
import { handleRoomsRequest } from './rooms/index.js';
import type { RoomsEnv } from './rooms/index.js';
import { handleBoardRequest } from './board/index.js';
import type { BoardEnv } from './board/index.js';
import { handleArcadeRequest } from './arcade/index.js';
import type { ArcadeEnv } from './arcade/index.js';
import { handleSavesRequest } from './saves/index.js';
import type { SavesEnv } from './saves/index.js';
import { handleMusicRequest } from './music/index.js';
import type { MusicEnv } from './music/index.js';
import { handleJournalsRequest } from './journals/index.js';
import type { JournalsEnv } from './journals/index.js';
import { handleBackupRequest } from './backup/index.js';
import type { BackupEnv } from './backup/index.js';
import { json, serve } from './shared/http.js';

/** Every setting the whole site needs. A module that needs its own adds it here: `A & B`. */
export type SiteEnv = AccountsEnv &
  FilesEnv &
  SwitchesEnv &
  NoticesEnv &
  BrokenEnv &
  ChatEnv &
  CoinsEnv &
  GamesEnv &
  DrawingsEnv &
  RoomsEnv &
  BoardEnv &
  ArcadeEnv &
  SavesEnv &
  MusicEnv &
  JournalsEnv &
  BackupEnv;

/** Each module gets one line here and owns every address under its name. */
const MODULES: Record<string, (request: Request, env: SiteEnv) => Promise<Response>> = {
  accounts: handleAccountsRequest,
  files: handleFilesRequest,
  switches: handleSwitchesRequest,
  notices: handleNoticesRequest,
  broken: handleBrokenRequest,
  chat: handleChatRequest,
  coins: handleCoinsRequest,
  games: handleGamesRequest,
  drawings: handleDrawingsRequest,
  rooms: handleRoomsRequest,
  board: handleBoardRequest,
  arcade: handleArcadeRequest,
  saves: handleSavesRequest,
  music: handleMusicRequest,
  journals: handleJournalsRequest,
  backup: handleBackupRequest,
};

export default {
  async fetch(request: Request, env: SiteEnv): Promise<Response> {
    const name = new URL(request.url).pathname.split('/')[1];
    if (Object.hasOwn(MODULES, name)) return MODULES[name](request, env);
    return serve('worker', request, async () =>
      json({ ok: false, code: 'NOT_FOUND', message: 'Not found.' }, 404)
    );
  },
};
