import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cellSize,
  createMapData,
  createSpawnPositions,
  getTile,
  gridSize,
  gridToWorld,
  mapSize,
  tileTypes,
  worldToGrid,
} from '../src/gameMap.js';

test('creates a valid 13 by 13 map', () => {
  const tiles = createMapData();

  assert.equal(gridSize, 13);
  assert.equal(cellSize, 2);
  assert.equal(mapSize, 26);
  assert.equal(tiles.length, gridSize);

  tiles.forEach((row) => {
    assert.equal(row.length, gridSize);
    row.forEach((tile) => {
      assert.ok(Object.values(tileTypes).includes(tile));
    });
  });
});

test('creates independent maps for different matches', () => {
  const first = createMapData();
  const second = createMapData();

  first[1][3] = tileTypes.EMPTY;

  assert.equal(second[1][3], tileTypes.CRATE);
});

test('converts grid and world coordinates consistently', () => {
  assert.deepEqual(gridToWorld(1, 1), { x: -10, z: -10 });
  assert.deepEqual(gridToWorld(11, 11), { x: 10, z: 10 });

  for (let row = 0; row < gridSize; row += 1) {
    for (let column = 0; column < gridSize; column += 1) {
      const { x, z } = gridToWorld(row, column);

      assert.deepEqual(worldToGrid(x, z), { row, column });
    }
  }
});

test('treats out-of-bounds tiles as walls', () => {
  const tiles = createMapData();

  assert.equal(getTile(tiles, -1, 1), tileTypes.WALL);
  assert.equal(getTile(tiles, 1, gridSize), tileTypes.WALL);
  assert.equal(getTile(tiles, 1, 1), tileTypes.EMPTY);
});

test('assigns unique and valid spawn positions to two to four players', () => {
  const tiles = createMapData();

  [2, 3, 4].forEach((playerCount) => {
    const spawns = createSpawnPositions(playerCount);
    const coordinates = new Set();

    assert.equal(spawns.length, playerCount);

    spawns.forEach(({ position: { x, z }, rotationY }) => {
      const { row, column } = worldToGrid(x, z);

      assert.equal(getTile(tiles, row, column), tileTypes.EMPTY);
      assert.ok(Number.isFinite(rotationY));
      coordinates.add(`${x},${z}`);
    });

    assert.equal(coordinates.size, playerCount);
  });
});

test('assigns the expected four spawn positions and rotations', () => {
  assert.deepEqual(createSpawnPositions(4), [
    { position: { x: -10, z: -10 }, rotationY: -Math.PI / 2 },
    { position: { x: 10, z: -10 }, rotationY: Math.PI / 2 },
    { position: { x: -10, z: 10 }, rotationY: -Math.PI / 2 },
    { position: { x: 10, z: 10 }, rotationY: Math.PI / 2 },
  ]);
});

test('rejects invalid player counts', () => {
  [0, 1, 5, 2.5, '2', null].forEach((count) => {
    assert.throws(() => createSpawnPositions(count), RangeError);
  });
});
