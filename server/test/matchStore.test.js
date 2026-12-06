import assert from 'node:assert/strict';
import test from 'node:test';
import calculateExplosion from '../src/calculateExplosion.js';
import { gridToWorld } from '../src/gameMap.js';
import { createGameState, removeGamePlayer } from '../src/gameStore.js';
import { determineMatchResult, eliminatePlayers } from '../src/matchStore.js';

const createMatch = (count = 2) => createGameState([
  { id: 'player-1', nickname: 'Alice' },
  { id: 'player-2', nickname: 'Bob' },
  { id: 'player-3', nickname: 'Charlie' },
  { id: 'player-4', nickname: 'David' },
].slice(0, count));

test('keeps a match active while at least two players survive', () => {
  const game = createMatch(4);
  assert.equal(determineMatchResult(game), null);

  assert.deepEqual(eliminatePlayers(game, [{ row: 1, column: 1 }]), ['player-1']);
  assert.equal(game.players.length, 4);
  assert.equal(game.players[0].alive, false);
  assert.equal(game.players[1].alive, true);
  assert.equal(determineMatchResult(game), null);
});

test('does not eliminate players outside the affected tiles', () => {
  const game = createMatch();

  assert.deepEqual(eliminatePlayers(game, [{ row: 5, column: 5 }]), []);
  assert.ok(game.players.every(({ alive }) => alive));
  assert.equal(determineMatchResult(game), null);
});

test('does not eliminate the same player more than once', () => {
  const game = createMatch(3);
  const affectedTiles = [
    { row: 1, column: 1 },
    { row: 1, column: 1 },
  ];

  assert.deepEqual(eliminatePlayers(game, affectedTiles), ['player-1']);
  assert.deepEqual(eliminatePlayers(game, affectedTiles), []);
});

test('uses actual explosion tiles and allows self-elimination', () => {
  const game = createMatch();
  const { affectedTiles } = calculateExplosion(game.tiles, 1, 1);

  assert.deepEqual(eliminatePlayers(game, affectedTiles), ['player-1']);
  assert.deepEqual(determineMatchResult(game), {
    type: 'winner',
    winnerId: 'player-2',
    winnerNickname: 'Bob',
  });
  assert.equal(game.result, null);
});

test('declares a draw when one explosion eliminates both remaining players', () => {
  const game = createMatch();
  game.players[1].position = gridToWorld(1, 2);
  const { affectedTiles } = calculateExplosion(game.tiles, 1, 1);

  assert.deepEqual(eliminatePlayers(game, affectedTiles), [
    'player-1',
    'player-2',
  ]);
  assert.deepEqual(determineMatchResult(game), {
    type: 'draw',
    winnerId: null,
    winnerNickname: null,
  });
});

test('uses the tile containing the player center for boundary positions', () => {
  const game = createMatch();
  game.players[0].position = { x: -9, z: -10 };

  assert.deepEqual(eliminatePlayers(game, [{ row: 1, column: 1 }]), []);
  assert.deepEqual(eliminatePlayers(game, [{ row: 1, column: 2 }]), ['player-1']);
});

test('evaluates remaining players after a player leaves', () => {
  const game = createMatch();
  removeGamePlayer(game, 'player-1');

  assert.deepEqual(determineMatchResult(game), {
    type: 'winner',
    winnerId: 'player-2',
    winnerNickname: 'Bob',
  });

  removeGamePlayer(game, 'player-2');
  assert.deepEqual(determineMatchResult(game), {
    type: 'draw',
    winnerId: null,
    winnerNickname: null,
  });
});
