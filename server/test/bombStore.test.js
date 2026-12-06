import assert from 'node:assert/strict';
import test from 'node:test';
import { bombDelay, detonateGameBomb, placeGameBomb } from '../src/bombStore.js';
import { createMapData, gridToWorld, tileTypes } from '../src/gameMap.js';
import { createGameState, removeGamePlayer } from '../src/gameStore.js';

const createMatch = () => createGameState([
  { id: 'player-1', nickname: 'Alice' },
  { id: 'player-2', nickname: 'Bob' },
]);

const placedAt = 1000;
const detonateAt = placedAt + bombDelay;

test('places a bomb at the authoritative player tile', () => {
  const game = createMatch();
  const result = placeGameBomb(game, 'player-1', placedAt);

  assert.equal(result.ok, true);
  assert.deepEqual(result.bomb, {
    id: game.bombs[0].id,
    playerId: 'player-1',
    row: 1,
    column: 1,
    detonateAt: 4000,
  });
  assert.equal(game.bombs.length, 1);

  result.bomb.row = 99;
  assert.equal(game.bombs[0].row, 1);
});

test('rejects bomb placement by an unknown player', () => {
  const game = createMatch();

  assert.deepEqual(placeGameBomb(game, 'unknown', placedAt), {
    ok: false,
    error: 'Player not found',
  });
  assert.equal(game.bombs.length, 0);
});

test('limits each player to one active bomb', () => {
  const game = createMatch();
  placeGameBomb(game, 'player-1', placedAt);
  game.players[0].position = gridToWorld(1, 2);

  assert.deepEqual(placeGameBomb(game, 'player-1', placedAt), {
    ok: false,
    error: 'Player already has an active bomb',
  });
  assert.equal(game.bombs.length, 1);
});

test('rejects bombs on tiles containing another bomb', () => {
  const game = createMatch();
  placeGameBomb(game, 'player-1', placedAt);
  game.players[1].position = gridToWorld(1, 1);

  assert.deepEqual(placeGameBomb(game, 'player-2', placedAt), {
    ok: false,
    error: 'Tile already contains a bomb',
  });
  assert.equal(game.bombs.length, 1);
});

test('rejects bomb placement on walls, crates, and outside the map', () => {
  const game = createMatch();

  [[0, 0], [1, 3], [-1, 1]].forEach(([row, column]) => {
    game.players[0].position = gridToWorld(row, column);

    assert.deepEqual(placeGameBomb(game, 'player-1', placedAt), {
      ok: false,
      error: 'Invalid bomb position',
    });
  });
  assert.equal(game.bombs.length, 0);
});

test('allows different players and matches to own independent bombs', () => {
  const first = createMatch();
  const second = createMatch();
  const alice = placeGameBomb(first, 'player-1', placedAt);
  const bob = placeGameBomb(first, 'player-2', placedAt);
  const other = placeGameBomb(second, 'player-1', placedAt);

  assert.equal(alice.ok, true);
  assert.equal(bob.ok, true);
  assert.equal(other.ok, true);
  assert.equal(first.bombs.length, 2);
  assert.equal(second.bombs.length, 1);
  assert.equal(new Set([alice.bomb.id, bob.bomb.id, other.bomb.id]).size, 3);
});

test('does not detonate early or detonate an unknown bomb', () => {
  const game = createMatch();
  const { bomb } = placeGameBomb(game, 'player-1', placedAt);

  assert.equal(detonateGameBomb(game, bomb.id, detonateAt - 1), null);
  assert.equal(detonateGameBomb(game, 'unknown', detonateAt), null);
  assert.equal(game.bombs.length, 1);
  assert.deepEqual(game.tiles, createMapData());
});

test('detonates a due bomb, destroys crates, and releases the bomb limit', () => {
  const game = createMatch();
  const { bomb } = placeGameBomb(game, 'player-1', placedAt);
  const result = detonateGameBomb(game, bomb.id, detonateAt);

  assert.deepEqual(result, {
    bombId: bomb.id,
    affectedTiles: [
      { row: 1, column: 1 },
      { row: 2, column: 1 },
      { row: 3, column: 1 },
      { row: 1, column: 2 },
      { row: 1, column: 3 },
    ],
    destroyedCrates: [
      { row: 3, column: 1 },
      { row: 1, column: 3 },
    ],
  });
  assert.equal(game.tiles[3][1], tileTypes.EMPTY);
  assert.equal(game.tiles[1][3], tileTypes.EMPTY);
  assert.equal(game.tiles[0][1], tileTypes.WALL);
  assert.equal(game.bombs.length, 0);
  assert.equal(detonateGameBomb(game, bomb.id, detonateAt), null);
  assert.equal(placeGameBomb(game, 'player-1', detonateAt).ok, true);
});

test('calculates explosions using the latest map without affecting other matches', () => {
  const first = createMatch();
  const second = createMatch();
  first.players[0].position = gridToWorld(1, 2);
  const { bomb } = placeGameBomb(first, 'player-1', placedAt);
  first.tiles[1][3] = tileTypes.EMPTY;

  const result = detonateGameBomb(first, bomb.id, detonateAt);

  assert.ok(result.affectedTiles.some(({ row, column }) => row === 1 && column === 4));
  assert.deepEqual(result.destroyedCrates, []);
  assert.deepEqual(second.tiles, createMapData());
});

test('allows existing bombs to detonate after their owner leaves', () => {
  const game = createMatch();
  const { bomb } = placeGameBomb(game, 'player-1', placedAt);
  removeGamePlayer(game, 'player-1');

  assert.equal(game.players.length, 1);
  assert.equal(detonateGameBomb(game, bomb.id, detonateAt).bombId, bomb.id);
  assert.equal(game.bombs.length, 0);
});

test('rejects bomb placement by eliminated players', () => {
  const game = createMatch();
  game.players[0].alive = false;

  assert.deepEqual(placeGameBomb(game, 'player-1', placedAt), {
    ok: false,
    error: 'Player is eliminated',
  });
  assert.deepEqual(game.bombs, []);
});
