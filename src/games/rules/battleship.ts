import { createRng } from './types.js';
import type { GameRules } from './types.js';

export const BOARD_SIZE = 10;

export type ShipId = 'carrier' | 'battleship' | 'cruiser' | 'submarine' | 'destroyer';
export type ShipDir = 'across' | 'down';

export interface ShipSpec {
  id: ShipId;
  length: number;
}

export const FLEET: ReadonlyArray<ShipSpec> = [
  { id: 'carrier', length: 5 },
  { id: 'battleship', length: 4 },
  { id: 'cruiser', length: 3 },
  { id: 'submarine', length: 3 },
  { id: 'destroyer', length: 2 },
];

const FLEET_BY_ID: Record<string, number> = Object.fromEntries(
  FLEET.map((s) => [s.id, s.length])
);

export interface ShipPlacement {
  id: ShipId;
  x: number;
  y: number;
  dir: ShipDir;
  length?: number;
}

export interface PlacedShip {
  id: ShipId;
  x: number;
  y: number;
  dir: ShipDir;
  length: number;
}

export interface ShotRecord {
  x: number;
  y: number;
  hit: boolean;
  sunkId: ShipId | null;
}

export type BattleshipMove =
  | { place: ShipPlacement[] }
  | { shoot: [number, number] };

export interface BattleshipState {
  seed: number;
  phase: 'place' | 'play' | 'done';
  turn: number | null;
  winners: number[] | null;
  ships: [PlacedShip[] | null, PlacedShip[] | null];
  shots: [ShotRecord[], ShotRecord[]];
  lastShot: { by: number; x: number; y: number; hit: boolean; sunkId: ShipId | null } | null;
}

export interface BattleshipView {
  size: number;
  fleet: ShipSpec[];
  phase: 'place' | 'play' | 'done';
  turn: number | null;
  winners: number[] | null;
  myShips: PlacedShip[];
  myBoardShots: ShotRecord[];
  shots: ShotRecord[];
  sunkEnemyShips: PlacedShip[];
  enemyShipsRemaining: number;
  enemyPlaced: boolean;
  lastShot: { by: number; x: number; y: number; hit: boolean; sunkId: ShipId | null } | null;
}

function cellKey(x: number, y: number): string {
  return `${x},${y}`;
}

function shipCells(ship: PlacedShip): Array<[number, number]> {
  const cells: Array<[number, number]> = [];
  for (let i = 0; i < ship.length; i++) {
    cells.push(ship.dir === 'across' ? [ship.x + i, ship.y] : [ship.x, ship.y + i]);
  }
  return cells;
}

function isInBounds(x: number, y: number): boolean {
  return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && x < BOARD_SIZE && y >= 0 && y < BOARD_SIZE;
}

function validateAndNormalizeFleet(raw: unknown): PlacedShip[] {
  if (!Array.isArray(raw)) {
    throw new Error('Place all five ships to start.');
  }
  if (raw.length !== FLEET.length) {
    throw new Error(`You must place exactly ${FLEET.length} ships.`);
  }

  const seenIds = new Set<string>();
  const occupied = new Set<string>();
  const placed: PlacedShip[] = [];

  for (const item of raw) {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error('Each ship needs a name, spot, and direction.');
    }
    const obj = item as Record<string, unknown>;
    const id = obj.id;
    if (typeof id !== 'string' || !Object.hasOwn(FLEET_BY_ID, id)) {
      throw new Error('Unknown ship.');
    }
    if (seenIds.has(id)) {
      throw new Error('You cannot place the same ship twice.');
    }
    seenIds.add(id);

    const expectedLength = FLEET_BY_ID[id];
    if (Object.hasOwn(obj, 'length') && obj.length !== undefined) {
      if (obj.length !== expectedLength) {
        throw new Error(`That ${id} is the wrong size.`);
      }
    }

    const dir = obj.dir;
    if (dir !== 'across' && dir !== 'down') {
      throw new Error('Each ship must go across or down.');
    }

    const x = obj.x;
    const y = obj.y;
    if (typeof x !== 'number' || typeof y !== 'number' || !isInBounds(x, y)) {
      throw new Error('That ship hangs off the board.');
    }

    const ship: PlacedShip = { id: id as ShipId, x, y, dir, length: expectedLength };
    for (const [cx, cy] of shipCells(ship)) {
      if (!isInBounds(cx, cy)) {
        throw new Error('That ship hangs off the board.');
      }
      const key = cellKey(cx, cy);
      if (occupied.has(key)) {
        throw new Error('Ships cannot overlap.');
      }
      occupied.add(key);
    }

    placed.push(ship);
  }

  if (seenIds.size !== FLEET.length) {
    throw new Error('Place all five ships to start.');
  }

  return placed;
}

function generateLayout(seed: number, seat: number): PlacedShip[] {
  const rng = createRng((seed ^ (seat === 0 ? 0x9e3779b9 : 0x85ebca6b)) >>> 0);
  const occupied = new Set<string>();
  const placed: PlacedShip[] = [];

  for (const spec of FLEET) {
    let found: PlacedShip | null = null;
    for (let attempt = 0; attempt < 500; attempt++) {
      const dir: ShipDir = rng() < 0.5 ? 'across' : 'down';
      const maxX = dir === 'across' ? BOARD_SIZE - spec.length : BOARD_SIZE - 1;
      const maxY = dir === 'down' ? BOARD_SIZE - spec.length : BOARD_SIZE - 1;
      const x = Math.floor(rng() * (maxX + 1));
      const y = Math.floor(rng() * (maxY + 1));
      const candidate: PlacedShip = { id: spec.id, x, y, dir, length: spec.length };
      const cells = shipCells(candidate);
      if (cells.every(([cx, cy]) => !occupied.has(cellKey(cx, cy)))) {
        for (const [cx, cy] of cells) occupied.add(cellKey(cx, cy));
        found = candidate;
        break;
      }
    }
    if (!found) {
      throw new Error('Could not generate a ship layout.');
    }
    placed.push(found);
  }

  return placed;
}

function findSunkShips(enemyShips: PlacedShip[] | null, myShots: ShotRecord[]): PlacedShip[] {
  if (!enemyShips) return [];
  const hitSet = new Set(myShots.filter((s) => s.hit).map((s) => cellKey(s.x, s.y)));
  return enemyShips.filter((ship) => shipCells(ship).every(([cx, cy]) => hitSet.has(cellKey(cx, cy))));
}

function isPlaceMove(move: unknown): move is { place: ShipPlacement[] } {
  return (
    move !== null &&
    typeof move === 'object' &&
    !Array.isArray(move) &&
    Object.hasOwn(move, 'place') &&
    !Object.hasOwn(move, 'shoot')
  );
}

function isShootMove(move: unknown): move is { shoot: [number, number] } {
  return (
    move !== null &&
    typeof move === 'object' &&
    !Array.isArray(move) &&
    Object.hasOwn(move, 'shoot') &&
    !Object.hasOwn(move, 'place')
  );
}

export const battleshipRules: GameRules<BattleshipState, BattleshipMove, BattleshipView> = {
  kind: 'battleship',
  minSeats: 2,
  maxSeats: 2,

  init(seed: number, seats: number): BattleshipState {
    if (seats !== 2) throw new Error('Battleship needs exactly 2 players.');
    return {
      seed: seed >>> 0,
      phase: 'place',
      turn: 0,
      winners: null,
      ships: [null, null],
      shots: [[], []],
      lastShot: null,
    };
  },

  turn(state: BattleshipState): number | null {
    return state.turn;
  },

  legalMoves(state: BattleshipState, seat: number): BattleshipMove[] {
    if (state.turn === null || state.turn !== seat) return [];
    if (state.phase === 'place') {
      return [{ place: generateLayout(state.seed, seat) }];
    }
    if (state.phase === 'play') {
      const shotSet = new Set(state.shots[seat].map((s) => cellKey(s.x, s.y)));
      const moves: BattleshipMove[] = [];
      for (let y = 0; y < BOARD_SIZE; y++) {
        for (let x = 0; x < BOARD_SIZE; x++) {
          if (!shotSet.has(cellKey(x, y))) {
            moves.push({ shoot: [x, y] });
          }
        }
      }
      return moves;
    }
    return [];
  },

  apply(state: BattleshipState, seat: number, move: BattleshipMove): BattleshipState {
    if (state.turn === null || state.phase === 'done') {
      throw new Error('This game is already over.');
    }
    if (state.turn !== seat) {
      throw new Error('It is not your turn.');
    }

    const other = seat === 0 ? 1 : 0;

    if (state.phase === 'place') {
      if (!isPlaceMove(move)) {
        throw new Error('Place your ships first.');
      }
      const placed = validateAndNormalizeFleet(move.place);
      const nextShips: [PlacedShip[] | null, PlacedShip[] | null] = [
        state.ships[0] ? state.ships[0].map((s) => ({ ...s })) : null,
        state.ships[1] ? state.ships[1].map((s) => ({ ...s })) : null,
      ];
      nextShips[seat] = placed;

      const bothPlaced = nextShips[0] !== null && nextShips[1] !== null;
      return {
        seed: state.seed,
        phase: bothPlaced ? 'play' : 'place',
        turn: bothPlaced ? 0 : other,
        winners: null,
        ships: nextShips,
        shots: [
          state.shots[0].map((s) => ({ ...s })),
          state.shots[1].map((s) => ({ ...s })),
        ],
        lastShot: state.lastShot ? { ...state.lastShot } : null,
      };
    }

    // Play phase: shoot.
    if (!isShootMove(move)) {
      throw new Error('Pick a square to shoot.');
    }
    const coord = move.shoot;
    if (!Array.isArray(coord) || coord.length !== 2) {
      throw new Error('Pick a valid square on the board.');
    }
    const [x, y] = coord;
    if (typeof x !== 'number' || typeof y !== 'number' || !isInBounds(x, y)) {
      throw new Error('That shot is off the board.');
    }

    const myShots = state.shots[seat];
    if (myShots.some((s) => s.x === x && s.y === y)) {
      throw new Error('You already shot there.');
    }

    const enemyShips = state.ships[other]!;
    let hitShip: PlacedShip | null = null;
    for (const ship of enemyShips) {
      if (shipCells(ship).some(([cx, cy]) => cx === x && cy === y)) {
        hitShip = ship;
        break;
      }
    }

    const hit = hitShip !== null;
    const updatedMyShots: ShotRecord[] = [
      ...myShots.map((s) => ({ ...s })),
      { x, y, hit, sunkId: null },
    ];

    let sunkId: ShipId | null = null;
    if (hitShip) {
      const hitSet = new Set(updatedMyShots.filter((s) => s.hit).map((s) => cellKey(s.x, s.y)));
      const allHit = shipCells(hitShip).every(([cx, cy]) => hitSet.has(cellKey(cx, cy)));
      if (allHit) {
        sunkId = hitShip.id;
        updatedMyShots[updatedMyShots.length - 1].sunkId = sunkId;
      }
    }

    const nextShots: [ShotRecord[], ShotRecord[]] = [
      seat === 0 ? updatedMyShots : state.shots[0].map((s) => ({ ...s })),
      seat === 1 ? updatedMyShots : state.shots[1].map((s) => ({ ...s })),
    ];

    const sunkCount = findSunkShips(enemyShips, updatedMyShots).length;
    const won = sunkCount === FLEET.length;

    return {
      seed: state.seed,
      phase: won ? 'done' : 'play',
      turn: won ? null : other,
      winners: won ? [seat] : null,
      ships: [
        state.ships[0] ? state.ships[0].map((s) => ({ ...s })) : null,
        state.ships[1] ? state.ships[1].map((s) => ({ ...s })) : null,
      ],
      shots: nextShots,
      lastShot: { by: seat, x, y, hit, sunkId },
    };
  },

  viewFor(state: BattleshipState, seat: number): BattleshipView {
    const other = seat === 0 ? 1 : 0;
    const myShips = state.ships[seat] ? state.ships[seat]!.map((s) => ({ ...s })) : [];
    const myShots = state.shots[seat].map((s) => ({ ...s }));
    const myBoardShots = state.shots[other].map((s) => ({ ...s }));
    const sunkEnemyShips = findSunkShips(state.ships[other], state.shots[seat]).map((s) => ({ ...s }));

    // Never include un-sunk enemy ships or the game seed in the view.
    return {
      size: BOARD_SIZE,
      fleet: FLEET.map((f) => ({ ...f })),
      phase: state.phase,
      turn: state.turn,
      winners: state.winners ? state.winners.slice() : null,
      myShips,
      myBoardShots,
      shots: myShots,
      sunkEnemyShips,
      enemyShipsRemaining: FLEET.length - sunkEnemyShips.length,
      enemyPlaced: state.ships[other] !== null,
      lastShot: state.lastShot ? { ...state.lastShot } : null,
    };
  },

  result(state: BattleshipState): { winners: number[] } | null {
    if (state.winners === null) return null;
    return { winners: state.winners.slice() };
  },

  botMove(view: BattleshipView, moves: BattleshipMove[], level: 'easy' | 'medium', seed: number): BattleshipMove {
    if (moves.length === 0) throw new Error('No legal moves left.');
    const rng = createRng(seed);

    if (view.phase === 'place') {
      return moves[0];
    }

    if (level === 'easy') {
      return moves[Math.floor(rng() * moves.length)];
    }

    // Medium: hunt around unsunk hits until the ship sinks.
    const sunkCells = new Set<string>();
    for (const ship of view.sunkEnemyShips) {
      for (const [cx, cy] of shipCells(ship)) {
        sunkCells.add(cellKey(cx, cy));
      }
    }

    const liveHits = view.shots.filter((s) => s.hit && !sunkCells.has(cellKey(s.x, s.y)));
    const legalByKey = new Map<string, BattleshipMove>();
    for (const m of moves) {
      if ('shoot' in m) {
        legalByKey.set(cellKey(m.shoot[0], m.shoot[1]), m);
      }
    }

    if (liveHits.length > 0) {
      const liveSet = new Set(liveHits.map((h) => cellKey(h.x, h.y)));
      const aligned: BattleshipMove[] = [];
      const adjacent: BattleshipMove[] = [];
      const seenCandidate = new Set<string>();

      for (const h of liveHits) {
        const dirs: Array<[number, number]> = [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ];
        for (const [dx, dy] of dirs) {
          const nx = h.x + dx;
          const ny = h.y + dy;
          const nKey = cellKey(nx, ny);
          const candidate = legalByKey.get(nKey);
          if (!candidate || seenCandidate.has(nKey)) continue;
          seenCandidate.add(nKey);

          const oppKey = cellKey(h.x - dx, h.y - dy);
          if (liveSet.has(oppKey)) {
            aligned.push(candidate);
          } else {
            adjacent.push(candidate);
          }
        }
      }

      if (aligned.length > 0) {
        return aligned[Math.floor(rng() * aligned.length)];
      }
      if (adjacent.length > 0) {
        return adjacent[Math.floor(rng() * adjacent.length)];
      }
    }

    // No live hits: prefer checkerboard parity to find ships faster.
    const parityMoves = moves.filter((m) => 'shoot' in m && (m.shoot[0] + m.shoot[1]) % 2 === 0);
    const pool = parityMoves.length > 0 ? parityMoves : moves;
    return pool[Math.floor(rng() * pool.length)];
  },
};
