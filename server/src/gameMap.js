export const tileTypes = Object.freeze({
  EMPTY: '.',
  WALL: '#',
  CRATE: 'C',
});

const mapLayout = [
  '#############',
  '#..C.....C..#',
  '#.#.#.#.#.#.#',
  '#C..C...C..C#',
  '#.#.#.#.#.#.#',
  '#..C..C..C..#',
  '#.#.#.#.#.#.#',
  '#..C..C..C..#',
  '#.#.#.#.#.#.#',
  '#C..C...C..C#',
  '#.#.#.#.#.#.#',
  '#..C.....C..#',
  '#############',
];

export const cellSize = 2;
export const gridSize = mapLayout.length;
export const mapSize = gridSize * cellSize;

const spawnPoints = [
  { row: 1, column: 1, rotationY: -Math.PI / 2 },
  { row: 1, column: gridSize - 2, rotationY: Math.PI / 2 },
  { row: gridSize - 2, column: 1, rotationY: -Math.PI / 2 },
  { row: gridSize - 2, column: gridSize - 2, rotationY: Math.PI / 2 },
];

// Create an independent map for each match.
export const createMapData = () => mapLayout.map((row) => row.split(''));

export const gridToWorld = (row, column) => ({
  x: (column + 0.5) * cellSize - mapSize / 2,
  z: (row + 0.5) * cellSize - mapSize / 2,
});

export const worldToGrid = (x, z) => ({
  row: Math.floor((z + mapSize / 2) / cellSize),
  column: Math.floor((x + mapSize / 2) / cellSize),
});

export const getTile = (tiles, row, column) => (
  tiles[row]?.[column] ?? tileTypes.WALL
);

// Assign unique spawn positions and inward-facing rotations.
export const createSpawnPositions = (playerCount) => {
  if (
    !Number.isInteger(playerCount)
    || playerCount < 2
    || playerCount > spawnPoints.length
  ) {
    throw new RangeError('A match requires two to four players');
  }

  return spawnPoints.slice(0, playerCount).map(({
    row,
    column,
    rotationY,
  }) => ({
    position: gridToWorld(row, column),
    rotationY,
  }));
};
