import {
  cellSize,
  getTile,
  gridToWorld,
  mapSize,
  tileTypes,
  worldToGrid,
} from './gameMap.js';

const playerRadius = 0.3;
const maxStepSize = 0.05;

// Check whether a player can occupy a world position.
export const canOccupy = (tiles, x, z) => {
  const boundary = mapSize / 2 - playerRadius;

  if (
    !Number.isFinite(x)
    || !Number.isFinite(z)
    || Math.abs(x) > boundary
    || Math.abs(z) > boundary
  ) {
    return false;
  }

  const min = worldToGrid(x - playerRadius, z - playerRadius);
  const max = worldToGrid(x + playerRadius, z + playerRadius);
  const halfCell = cellSize / 2;

  for (let row = min.row; row <= max.row; row += 1) {
    for (let column = min.column; column <= max.column; column += 1) {
      if (getTile(tiles, row, column) !== tileTypes.EMPTY) {
        const center = gridToWorld(row, column);

        const distanceX = Math.max(Math.abs(x - center.x) - halfCell, 0);
        const distanceZ = Math.max(Math.abs(z - center.z) - halfCell, 0);

        if (distanceX ** 2 + distanceZ ** 2 < playerRadius ** 2) {
          return false;
        }
      }
    }
  }

  return true;
};

// Check the entire movement path to prevent tunneling.
export const canMove = (tiles, from, to) => {
  if (
    !canOccupy(tiles, from.x, from.z)
    || !canOccupy(tiles, to.x, to.z)
  ) {
    return false;
  }

  const deltaX = to.x - from.x;
  const deltaZ = to.z - from.z;
  const distance = Math.hypot(deltaX, deltaZ);
  const steps = Math.max(1, Math.ceil(distance / maxStepSize));

  for (let step = 1; step <= steps; step += 1) {
    const x = from.x + (deltaX * step) / steps;
    const z = from.z + (deltaZ * step) / steps;

    if (!canOccupy(tiles, x, z)) {
      return false;
    }
  }

  return true;
};
