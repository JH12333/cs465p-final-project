import { worldToGrid } from './gameMap.js';

export const eliminatePlayers = (game, affectedTiles) => {
  const affected = new Set(
    affectedTiles.map(({ row, column }) => `${row},${column}`),
  );
  const eliminatedPlayerIds = [];

  for (let index = 0; index < game.players.length; index += 1) {
    const player = game.players[index];
    const { x, z } = player.position;
    const { row, column } = worldToGrid(x, z);

    if (player.alive && affected.has(`${row},${column}`)) {
      player.alive = false;
      eliminatedPlayerIds.push(player.id);
    }
  }

  return eliminatedPlayerIds;
};

export const determineMatchResult = (game) => {
  const survivors = game.players.filter(({ alive }) => alive);

  if (survivors.length > 1) {
    return null;
  }

  if (survivors.length === 0) {
    return {
      type: 'draw',
      winnerId: null,
      winnerNickname: null,
    };
  }

  return {
    type: 'winner',
    winnerId: survivors[0].id,
    winnerNickname: survivors[0].nickname,
  };
};
