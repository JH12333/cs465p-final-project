import assert from 'node:assert/strict';
import test from 'node:test';
import calculateExplosion from '../src/calculateExplosion.js';
import { createMapData, tileTypes } from '../src/gameMap.js';

const createEmptyMap = () => Array.from(
  { length: 7 },
  () => Array(7).fill(tileTypes.EMPTY),
);

test('includes the origin and extends two tiles in four directions', () => {
  const result = calculateExplosion(createEmptyMap(), 3, 3);

  assert.deepEqual(result, {
    affectedTiles: [
      { row: 3, column: 3 },
      { row: 2, column: 3 },
      { row: 1, column: 3 },
      { row: 4, column: 3 },
      { row: 5, column: 3 },
      { row: 3, column: 2 },
      { row: 3, column: 1 },
      { row: 3, column: 4 },
      { row: 3, column: 5 },
    ],
    destroyedCrates: [],
  });
});

test('stops at walls without affecting them or tiles behind them', () => {
  const tiles = createEmptyMap();
  tiles[3][4] = tileTypes.WALL;
  tiles[3][5] = tileTypes.CRATE;

  const result = calculateExplosion(tiles, 3, 3);

  assert.equal(result.affectedTiles.length, 7);
  assert.equal(result.affectedTiles.some(({ row, column }) => (
    row === 3 && column > 3
  )), false);
  assert.deepEqual(result.destroyedCrates, []);
});

test('destroys the first crate in a direction and stops there', () => {
  const tiles = createEmptyMap();
  tiles[3][4] = tileTypes.CRATE;
  tiles[3][5] = tileTypes.CRATE;

  const result = calculateExplosion(tiles, 3, 3);

  assert.deepEqual(result.destroyedCrates, [{ row: 3, column: 4 }]);
  assert.ok(result.affectedTiles.some(({ row, column }) => (
    row === 3 && column === 4
  )));
  assert.equal(result.affectedTiles.some(({ row, column }) => (
    row === 3 && column === 5
  )), false);
});

test('does not modify the original map', () => {
  const tiles = createMapData();
  const original = createMapData();

  const result = calculateExplosion(tiles, 1, 1);

  assert.deepEqual(result.destroyedCrates, [
    { row: 3, column: 1 },
    { row: 1, column: 3 },
  ]);
  assert.deepEqual(tiles, original);
});

test('treats positions outside the map as walls', () => {
  const result = calculateExplosion(createEmptyMap(), 0, 0);

  assert.deepEqual(result.affectedTiles, [
    { row: 0, column: 0 },
    { row: 1, column: 0 },
    { row: 2, column: 0 },
    { row: 0, column: 1 },
    { row: 0, column: 2 },
  ]);
});

test('returns no affected tiles for invalid or blocked origins', () => {
  const tiles = createMapData();

  [[0, 0], [1, 3], [-1, 1], [13, 1], [1.5, 1], ['1', 1]]
    .forEach(([row, column]) => {
      assert.deepEqual(calculateExplosion(tiles, row, column), {
        affectedTiles: [],
        destroyedCrates: [],
      });
    });
});

test('supports custom ranges and rejects invalid ranges', () => {
  const tiles = createEmptyMap();

  assert.equal(calculateExplosion(tiles, 3, 3, 0).affectedTiles.length, 1);
  assert.equal(calculateExplosion(tiles, 3, 3, 1).affectedTiles.length, 5);
  assert.equal(calculateExplosion(tiles, 3, 3, 3).affectedTiles.length, 13);

  [-1, 1.5, NaN, Infinity, '2'].forEach((range) => {
    assert.deepEqual(calculateExplosion(tiles, 3, 3, range), {
      affectedTiles: [],
      destroyedCrates: [],
    });
  });
});
