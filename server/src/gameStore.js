import { performance } from 'node:perf_hooks';
import {
  createMapData,
  createSpawnPositions,
} from './gameMap.js';
import { canMove } from './playerMovement.js';

const moveSpeed = 5;
const maxMovementCredit = moveSpeed * 0.3;
const movementCredits = new WeakMap();

const serializeGamePlayer = ({
  id,
  nickname,
  position,
  rotationY,
  alive,
}) => ({
  id,
  nickname,
  position: { ...position },
  rotationY,
  alive,
});

const isValidMovement = (movement) => (
  Number.isFinite(movement?.position?.x)
  && Number.isFinite(movement?.position?.z)
  && Number.isFinite(movement?.rotationY)
  && Math.abs(movement.rotationY) <= Math.PI
);

export const createGameState = (players) => {
  const spawnPositions = createSpawnPositions(players.length);

  return {
    tiles: createMapData(),
    bombs: [],
    result: null,
    players: players.map(({ id, nickname }, index) => ({
      id,
      nickname,
      position: spawnPositions[index].position,
      rotationY: spawnPositions[index].rotationY,
      alive: true,
    })),
  };
};

export const serializeGameState = ({
  tiles,
  players,
  bombs,
  result,
}) => ({
  tiles: tiles.map((row) => [...row]),
  players: players.map(serializeGamePlayer),
  bombs: bombs.map((bomb) => ({ ...bomb })),
  result: result ? { ...result } : null,
});

// Remove a player from an active match.
export const removeGamePlayer = (game, playerId) => {
  const playerIndex = game.players.findIndex(
    ({ id }) => id === playerId,
  );

  if (playerIndex === -1) {
    return false;
  }

  movementCredits.delete(game.players[playerIndex]);
  game.players.splice(playerIndex, 1);

  return true;
};

export const updateGamePlayer = (
  game,
  playerId,
  movement,
  now = performance.now(),
) => {
  const player = game.players.find(
    ({ id }) => id === playerId,
  );

  if (!player) {
    return {
      ok: false,
      error: 'Player not found',
    };
  }

  const rejectMovement = (error) => ({
    ok: false,
    error,
    player: serializeGamePlayer(player),
  });

  if (!player.alive) {
    return rejectMovement('Player is eliminated');
  }

  if (!isValidMovement(movement)) {
    return rejectMovement('Invalid movement data');
  }

  const { position, rotationY } = movement;
  const { x, z } = position;

  const distance = Math.hypot(
    x - player.position.x,
    z - player.position.z,
  );

  const credit = movementCredits.get(player) ?? {
    remaining: maxMovementCredit,
    updatedAt: now,
  };

  const elapsed = Math.max(0, now - credit.updatedAt) / 1000;

  const availableDistance = Math.min(
    maxMovementCredit,
    credit.remaining + elapsed * moveSpeed,
  );

  if (distance > availableDistance + 1e-9) {
    return rejectMovement('Movement speed exceeded');
  }

  if (!canMove(game.tiles, player.position, { x, z })) {
    return rejectMovement('Invalid movement position');
  }

  player.position = { x, z };
  player.rotationY = rotationY;

  movementCredits.set(player, {
    remaining: Math.max(0, availableDistance - distance),
    updatedAt: now,
  });

  return {
    ok: true,
    player: serializeGamePlayer(player),
  };
};
