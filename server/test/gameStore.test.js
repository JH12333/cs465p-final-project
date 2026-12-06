import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createGameState,
  removeGamePlayer,
  serializeGameState,
  updateGamePlayer,
} from '../src/gameStore.js';
import {
  createMapData,
  createSpawnPositions,
  tileTypes,
} from '../src/gameMap.js';
import { placeGameBomb } from '../src/bombStore.js';

const createPlayers = () => [
  {
    id: 'player-1',
    nickname: 'Alice',
    ready: true,
    sessionToken: 'alice-token',
  },
  {
    id: 'player-2',
    nickname: 'Bob',
    ready: true,
    sessionToken: 'bob-token',
  },
  {
    id: 'player-3',
    nickname: 'Charlie',
    ready: true,
    sessionToken: 'charlie-token',
  },
  {
    id: 'player-4',
    nickname: 'David',
    ready: true,
    sessionToken: 'david-token',
  },
];

test('initializes game states for two to four players', () => {
  [2, 3, 4].forEach((playerCount) => {
    const players = createPlayers().slice(0, playerCount);
    const game = createGameState(players);
    const spawns = createSpawnPositions(playerCount);

    assert.deepEqual(game.tiles, createMapData());
    assert.deepEqual(game.bombs, []);
    assert.equal(game.result, null);
    assert.equal(game.players.length, playerCount);

    game.players.forEach((player, index) => {
      assert.deepEqual(player, {
        id: players[index].id,
        nickname: players[index].nickname,
        position: spawns[index].position,
        rotationY: spawns[index].rotationY,
        alive: true,
      });
    });
  });
});

test('does not include private room credentials in game state', () => {
  const game = createGameState(createPlayers());
  const snapshot = serializeGameState(game);

  [game, snapshot].forEach((state) => {
    state.players.forEach((player) => {
      assert.equal('sessionToken' in player, false);
      assert.equal('ready' in player, false);
    });
  });
});

test('creates independent game states for different matches', () => {
  const players = createPlayers();

  const first = createGameState(players);
  const second = createGameState(players);

  first.tiles[1][3] = tileTypes.EMPTY;
  first.players[0].position.x = -9;

  assert.equal(second.tiles[1][3], tileTypes.CRATE);
  assert.equal(second.players[0].position.x, -10);
});

test('returns a snapshot without exposing mutable game state', () => {
  const game = createGameState(createPlayers());
  const snapshot = serializeGameState(game);

  assert.deepEqual(snapshot, game);

  snapshot.tiles[1][3] = tileTypes.EMPTY;
  snapshot.players[0].position.x = 999;
  snapshot.players[0].nickname = 'Changed';
  snapshot.players.pop();

  assert.equal(game.tiles[1][3], tileTypes.CRATE);
  assert.equal(game.players[0].position.x, -10);
  assert.equal(game.players[0].nickname, 'Alice');
  assert.equal(game.players.length, 4);
});

test('removes a player while preserving remaining players', () => {
  const game = createGameState(createPlayers());
  const remainingPlayers = game.players.slice(1);

  const removed = removeGamePlayer(game, 'player-1');

  assert.equal(removed, true);
  assert.equal(game.players.length, 3);
  assert.deepEqual(game.players, remainingPlayers);
});

test('does not modify game state when removing an unknown player', () => {
  const game = createGameState(createPlayers());
  const originalState = serializeGameState(game);

  const removed = removeGamePlayer(game, 'unknown-player');

  assert.equal(removed, false);
  assert.deepEqual(game, originalState);
});

test('updates valid player positions and rotations', () => {
  const game = createGameState(createPlayers());

  const movement = {
    position: { x: -9.5, z: -10 },
    rotationY: 0,
  };

  const result = updateGamePlayer(
    game,
    'player-1',
    movement,
    1000,
  );

  assert.equal(result.ok, true);
  assert.deepEqual(game.players[0].position, movement.position);
  assert.equal(game.players[0].rotationY, 0);
  assert.deepEqual(result.player, game.players[0]);

  result.player.position.x = 999;

  assert.equal(game.players[0].position.x, -9.5);
});

test('allows rotation without changing position', () => {
  const game = createGameState(createPlayers());

  const result = updateGamePlayer(
    game,
    'player-1',
    {
      position: { x: -10, z: -10 },
      rotationY: Math.PI / 2,
    },
    1000,
  );

  assert.equal(result.ok, true);
  assert.deepEqual(game.players[0].position, {
    x: -10,
    z: -10,
  });
  assert.equal(game.players[0].rotationY, Math.PI / 2);
});

test('rejects invalid movement data without changing game state', () => {
  const game = createGameState(createPlayers());
  const originalState = serializeGameState(game);

  const invalidMovements = [
    null,
    undefined,
    {},
    { position: null, rotationY: 0 },
    { position: { x: NaN, z: -10 }, rotationY: 0 },
    { position: { x: Infinity, z: -10 }, rotationY: 0 },
    { position: { x: '-10', z: -10 }, rotationY: 0 },
    { position: { x: -10, z: -10 }, rotationY: Infinity },
    { position: { x: -10, z: -10 }, rotationY: '0' },
    { position: { x: -10, z: -10 }, rotationY: Math.PI * 2 },
  ];

  invalidMovements.forEach((movement) => {
    const result = updateGamePlayer(
      game,
      'player-1',
      movement,
      1000,
    );

    assert.equal(result.ok, false);
    assert.equal(result.error, 'Invalid movement data');
    assert.deepEqual(game, originalState);
  });
});

test('rejects movement updates from unknown players', () => {
  const game = createGameState(createPlayers());

  const result = updateGamePlayer(
    game,
    'unknown-player',
    {
      position: { x: -9.5, z: -10 },
      rotationY: 0,
    },
    1000,
  );

  assert.deepEqual(result, {
    ok: false,
    error: 'Player not found',
  });
});

test('rejects movement exceeding the allowed distance', () => {
  const game = createGameState(createPlayers());
  const originalState = serializeGameState(game);

  const result = updateGamePlayer(
    game,
    'player-1',
    {
      position: { x: -8, z: -10 },
      rotationY: 0,
    },
    1000,
  );

  assert.equal(result.ok, false);
  assert.equal(result.error, 'Movement speed exceeded');
  assert.deepEqual(game, originalState);
});

test('limits repeated movement updates using available credit', () => {
  const game = createGameState(createPlayers());

  const first = updateGamePlayer(
    game,
    'player-1',
    {
      position: { x: -8.75, z: -10 },
      rotationY: 0,
    },
    1000,
  );

  assert.equal(first.ok, true);

  const movement = {
    position: { x: -8.25, z: -10 },
    rotationY: 0,
  };

  const rejected = updateGamePlayer(
    game,
    'player-1',
    movement,
    1000,
  );

  assert.equal(rejected.ok, false);
  assert.equal(rejected.error, 'Movement speed exceeded');

  const accepted = updateGamePlayer(
    game,
    'player-1',
    movement,
    1100,
  );

  assert.equal(accepted.ok, true);
  assert.deepEqual(game.players[0].position, movement.position);
});

test('rejects movement into blocked positions', () => {
  const game = createGameState(createPlayers());
  const originalState = serializeGameState(game);

  const result = updateGamePlayer(
    game,
    'player-1',
    {
      position: { x: -9.1, z: -9.1 },
      rotationY: 0,
    },
    1000,
  );

  assert.equal(result.ok, false);
  assert.equal(result.error, 'Invalid movement position');
  assert.deepEqual(result.player, originalState.players[0]);
  assert.deepEqual(game, originalState);
});

test('maintains independent movement credit for each player and match', () => {
  const first = createGameState(createPlayers());
  const second = createGameState(createPlayers());

  const firstMovement = {
    position: { x: -8.75, z: -10 },
    rotationY: 0,
  };

  assert.equal(
    updateGamePlayer(
      first,
      'player-1',
      firstMovement,
      1000,
    ).ok,
    true,
  );

  assert.equal(
    updateGamePlayer(
      first,
      'player-2',
      {
        position: { x: 8.75, z: -10 },
        rotationY: 0,
      },
      1000,
    ).ok,
    true,
  );

  assert.equal(
    updateGamePlayer(
      second,
      'player-1',
      firstMovement,
      1000,
    ).ok,
    true,
  );
});

test('serializes independent bomb state without exposing mutable data', () => {
  const first = createGameState(createPlayers());
  const second = createGameState(createPlayers());
  placeGameBomb(first, 'player-1', 1000);

  const snapshot = serializeGameState(first);

  assert.deepEqual(snapshot.bombs, first.bombs);
  snapshot.bombs[0].row = 99;
  snapshot.bombs.pop();

  assert.equal(first.bombs.length, 1);
  assert.equal(first.bombs[0].row, 1);
  assert.deepEqual(second.bombs, []);
});

test('rejects movement from eliminated players without changing state', () => {
  const game = createGameState(createPlayers());
  game.players[0].alive = false;
  const original = serializeGameState(game);

  const result = updateGamePlayer(game, 'player-1', {
    position: { x: -9.5, z: -10 },
    rotationY: 0,
  }, 1000);

  assert.deepEqual(result, {
    ok: false,
    error: 'Player is eliminated',
    player: original.players[0],
  });
  assert.deepEqual(game, original);
});

test('serializes elimination and match results without exposing mutable state', () => {
  const game = createGameState(createPlayers().slice(0, 2));
  game.players[0].alive = false;
  game.result = {
    type: 'winner',
    winnerId: 'player-2',
    winnerNickname: 'Bob',
  };

  const snapshot = serializeGameState(game);
  assert.equal(snapshot.players[0].alive, false);
  assert.deepEqual(snapshot.result, game.result);

  snapshot.players[0].alive = true;
  snapshot.result.winnerId = 'changed';

  assert.equal(game.players[0].alive, false);
  assert.equal(game.result.winnerId, 'player-2');
});
