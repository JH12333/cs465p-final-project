import assert from 'node:assert/strict';
import test from 'node:test';
import { createMapData } from '../src/gameMap.js';
import {
  canMove,
  canOccupy,
} from '../src/playerMovement.js';

test('allows players to occupy empty tiles', () => {
  const tiles = createMapData();

  assert.equal(canOccupy(tiles, -10, -10), true);
  assert.equal(canOccupy(tiles, 10, 10), true);
});

test('rejects invalid and out-of-bounds positions', () => {
  const tiles = createMapData();

  [
    [NaN, 0],
    [Infinity, 0],
    [0, -Infinity],
    ['0', 0],
    [100, 100],
    [-100, -100],
  ].forEach(([x, z]) => {
    assert.equal(canOccupy(tiles, x, z), false);
  });
});

test('rejects positions overlapping walls and crates', () => {
  const tiles = createMapData();

  assert.equal(canOccupy(tiles, -8, -8), false);
  assert.equal(canOccupy(tiles, -6, -10), false);
  assert.equal(canOccupy(tiles, -7.1, -10), false);
  assert.equal(canOccupy(tiles, -9.1, -9.1), false);
});

test('allows movement along an unobstructed path', () => {
  const tiles = createMapData();

  assert.equal(
    canMove(
      tiles,
      { x: -10, z: -10 },
      { x: -8, z: -10 },
    ),
    true,
  );
});

test('prevents movement through walls and crates', () => {
  const tiles = createMapData();

  assert.equal(
    canMove(
      tiles,
      { x: -10, z: -8 },
      { x: -6, z: -8 },
    ),
    false,
  );

  assert.equal(
    canMove(
      tiles,
      { x: -8, z: -10 },
      { x: -4, z: -10 },
    ),
    false,
  );
});
