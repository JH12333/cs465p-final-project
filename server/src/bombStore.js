import { randomUUID } from 'node:crypto';
import calculateExplosion from './calculateExplosion.js';
import { getTile, tileTypes, worldToGrid } from './gameMap.js';

export const bombDelay = 3000;
const explosionRange = 2;

// Place a bomb using the player's authoritative position.
export const placeGameBomb = (game, playerId, now = Date.now()) => {
  const player = game.players.find(({ id }) => id === playerId);

  if (!player) {
    return { ok: false, error: 'Player not found' };
  }

  if (game.bombs.some((bomb) => bomb.playerId === playerId)) {
    return { ok: false, error: 'Player already has an active bomb' };
  }

  const { row, column } = worldToGrid(player.position.x, player.position.z);

  if (getTile(game.tiles, row, column) !== tileTypes.EMPTY) {
    return { ok: false, error: 'Invalid bomb position' };
  }

  if (game.bombs.some((bomb) => bomb.row === row && bomb.column === column)) {
    return { ok: false, error: 'Tile already contains a bomb' };
  }

  const bomb = {
    id: randomUUID(),
    playerId,
    row,
    column,
    detonateAt: now + bombDelay,
  };

  game.bombs.push(bomb);

  return { ok: true, bomb: { ...bomb } };
};

// Resolve a due bomb against the current map and remove it.
export const detonateGameBomb = (game, bombId, now = Date.now()) => {
  const bombIndex = game.bombs.findIndex(({ id }) => id === bombId);

  if (bombIndex === -1) {
    return null;
  }

  const bomb = game.bombs[bombIndex];

  if (now < bomb.detonateAt) {
    return null;
  }

  const { affectedTiles, destroyedCrates } = calculateExplosion(
    game.tiles,
    bomb.row,
    bomb.column,
    explosionRange,
  );

  destroyedCrates.forEach(({ row, column }) => {
    game.tiles[row][column] = tileTypes.EMPTY;
  });

  game.bombs.splice(bombIndex, 1);

  return { bombId, affectedTiles, destroyedCrates };
};
