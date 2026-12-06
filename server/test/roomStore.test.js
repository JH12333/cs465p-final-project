import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { bombDelay } from '../src/bombStore.js';
import {
  authenticatePlayer,
  createRoom,
  getRoomInfo,
  joinRoom,
  leaveRoom,
  placePlayerBomb,
  resetGame,
  RoomError,
  setPlayerReady,
  setRoomStatus,
  startGame,
  updatePlayerMovement,
} from '../src/roomStore.js';
import { createMapData, tileTypes } from '../src/gameMap.js';

test('creates a room with one host player', () => {
  const { playerId, room } = createRoom('  Alice  ');

  assert.equal(room.status, 'waiting');
  assert.match(room.code, /^[0-9A-F]{6}$/);
  assert.equal(room.players.length, 1);
  assert.deepEqual(room.players[0], {
    id: playerId,
    nickname: 'Alice',
    ready: false,
  });
});

test('retrieves room information using a case-insensitive code', () => {
  const { room } = createRoom('Alice');
  const retrievedRoom = getRoomInfo(room.code.toLowerCase());

  assert.deepEqual(retrievedRoom, room);
});

test('lets a second player join an existing room', () => {
  const { room } = createRoom('Alice');
  const result = joinRoom(room.code, 'Bob');

  assert.equal(result.room.players.length, 2);
  assert.equal(result.room.players[1].nickname, 'Bob');
  assert.equal(result.room.players[1].id, result.playerId);
  assert.equal(result.room.players[1].ready, false);
});

test('rejects invalid nicknames and room codes', () => {
  assert.throws(() => createRoom(' '), RoomError);
  assert.throws(() => createRoom('a'.repeat(21)), RoomError);

  assert.throws(() => getRoomInfo('INVALID'), {
    name: 'RoomError',
    status: 400,
  });
});

test('returns 404 when the room does not exist', () => {
  assert.throws(() => getRoomInfo('FFFFFF'), {
    name: 'RoomError',
    status: 404,
  });
});

test('returns 409 when a fifth player tries to join', () => {
  const { room } = createRoom('Alice');

  joinRoom(room.code, 'Bob');
  joinRoom(room.code, 'Charlie');
  const result = joinRoom(room.code, 'David');

  assert.equal(result.room.players.length, 4);

  assert.throws(() => joinRoom(room.code, 'Eve'), {
    name: 'RoomError',
    status: 409,
  });
});

test('does not expose mutable internal player lists', () => {
  const { room } = createRoom('Alice');

  room.players[0].nickname = 'Changed';
  room.players.push({
    id: 'fake',
    nickname: 'Fake',
  });

  const stored = getRoomInfo(room.code);

  assert.equal(stored.players.length, 1);
  assert.equal(stored.players[0].nickname, 'Alice');
});

test('removes a player while preserving other room members', () => {
  const alice = createRoom('Alice');
  const bob = joinRoom(alice.room.code, 'Bob');

  const updatedRoom = leaveRoom(
    alice.room.code,
    alice.playerId,
  );

  assert.equal(updatedRoom.players.length, 1);
  assert.equal(updatedRoom.players[0].id, bob.playerId);
  assert.deepEqual(
    getRoomInfo(alice.room.code),
    updatedRoom,
  );
});

test('deletes a room when the last player leaves', () => {
  const { room, playerId } = createRoom('Alice');

  assert.equal(leaveRoom(room.code, playerId), null);

  assert.throws(() => getRoomInfo(room.code), {
    name: 'RoomError',
    status: 404,
  });
});

test('rejects leaving a nonexistent room', () => {
  const { room, playerId } = createRoom('Alice');

  leaveRoom(room.code, playerId);

  assert.throws(() => leaveRoom(room.code, playerId), {
    name: 'RoomError',
    status: 404,
  });
});

test('rejects removing a player who is not in the room', () => {
  const alice = createRoom('Alice');
  const bob = createRoom('Bob');

  assert.throws(
    () => leaveRoom(alice.room.code, bob.playerId),
    {
      name: 'RoomError',
      status: 404,
    },
  );

  assert.equal(
    getRoomInfo(alice.room.code).players.length,
    1,
  );
});

test('invalidates session credentials after a player leaves', () => {
  const alice = createRoom('Alice');

  joinRoom(alice.room.code, 'Bob');
  leaveRoom(alice.room.code, alice.playerId);

  assert.throws(
    () => authenticatePlayer(
      alice.room.code,
      alice.playerId,
      alice.sessionToken,
    ),
    {
      name: 'RoomError',
      status: 401,
    },
  );
});

test('prevents players from joining rooms during active matches', () => {
  const { room } = createRoom('Alice');

  const updatedRoom = setRoomStatus(
    room.code,
    'playing',
  );

  assert.equal(updatedRoom.status, 'playing');

  assert.throws(() => joinRoom(room.code, 'Bob'), {
    name: 'RoomError',
    status: 409,
  });

  assert.equal(getRoomInfo(room.code).players.length, 1);

  setRoomStatus(room.code, 'waiting');

  const joined = joinRoom(room.code, 'Bob');

  assert.equal(joined.room.players.length, 2);
});

test('rejects invalid room status values', () => {
  const { room } = createRoom('Alice');

  assert.throws(
    () => setRoomStatus(room.code, 'invalid'),
    RoomError,
  );

  assert.equal(getRoomInfo(room.code).status, 'waiting');
});

test('allows players to update and cancel readiness', () => {
  const alice = createRoom('Alice');
  const bob = joinRoom(alice.room.code, 'Bob');

  const readyRoom = setPlayerReady(
    alice.room.code,
    alice.playerId,
    true,
  );

  assert.equal(readyRoom.players[0].ready, true);
  assert.equal(readyRoom.players[1].id, bob.playerId);
  assert.equal(readyRoom.players[1].ready, false);

  const updatedRoom = setPlayerReady(
    alice.room.code,
    alice.playerId,
    false,
  );

  assert.equal(updatedRoom.players[0].ready, false);
  assert.deepEqual(
    getRoomInfo(alice.room.code),
    updatedRoom,
  );
});

test('rejects invalid ready status values', () => {
  const { room, playerId } = createRoom('Alice');

  assert.throws(
    () => setPlayerReady(room.code, playerId, 'true'),
    {
      name: 'RoomError',
      status: 400,
    },
  );

  assert.equal(
    getRoomInfo(room.code).players[0].ready,
    false,
  );
});

test('rejects ready and start requests from nonmembers', () => {
  const alice = createRoom('Alice');
  const bob = createRoom('Bob');

  assert.throws(
    () => setPlayerReady(
      alice.room.code,
      bob.playerId,
      true,
    ),
    {
      name: 'RoomError',
      status: 404,
    },
  );

  assert.throws(
    () => startGame(
      alice.room.code,
      bob.playerId,
      [alice.playerId],
    ),
    {
      name: 'RoomError',
      status: 404,
    },
  );
});

test('rejects starting a game with only one player', () => {
  const { room, playerId } = createRoom('Alice');

  setPlayerReady(room.code, playerId, true);

  assert.throws(
    () => startGame(room.code, playerId, [playerId]),
    {
      name: 'RoomError',
      status: 409,
      message: 'At least two players are required',
    },
  );

  assert.equal(getRoomInfo(room.code).status, 'waiting');
});

test('rejects starting a game before all players are ready', () => {
  const alice = createRoom('Alice');
  const bob = joinRoom(alice.room.code, 'Bob');

  setPlayerReady(alice.room.code, alice.playerId, true);

  assert.throws(
    () => startGame(
      alice.room.code,
      alice.playerId,
      [alice.playerId, bob.playerId],
    ),
    {
      name: 'RoomError',
      status: 409,
      message: 'All players must be ready',
    },
  );

  assert.equal(
    getRoomInfo(alice.room.code).status,
    'waiting',
  );
});

test('rejects starting a game when a player is not connected', () => {
  const alice = createRoom('Alice');
  const bob = joinRoom(alice.room.code, 'Bob');

  setPlayerReady(alice.room.code, alice.playerId, true);
  setPlayerReady(alice.room.code, bob.playerId, true);

  assert.throws(
    () => startGame(
      alice.room.code,
      alice.playerId,
      [alice.playerId],
    ),
    {
      name: 'RoomError',
      status: 409,
      message: 'All players must be connected',
    },
  );

  assert.equal(
    getRoomInfo(alice.room.code).status,
    'waiting',
  );
});

test('starts a valid game and prevents further ready or start requests', () => {
  const alice = createRoom('Alice');
  const bob = joinRoom(alice.room.code, 'Bob');

  setPlayerReady(alice.room.code, alice.playerId, true);
  setPlayerReady(alice.room.code, bob.playerId, true);

  const connectedPlayerIds = [
    alice.playerId,
    bob.playerId,
  ];

  const startedRoom = startGame(
    alice.room.code,
    alice.playerId,
    connectedPlayerIds,
  );

  assert.equal(startedRoom.status, 'playing');
  assert.equal(startedRoom.players.length, 2);
  assert.deepEqual(
    getRoomInfo(alice.room.code),
    startedRoom,
  );

  assert.throws(
    () => startGame(
      alice.room.code,
      bob.playerId,
      connectedPlayerIds,
    ),
    {
      name: 'RoomError',
      status: 409,
    },
  );

  assert.throws(
    () => setPlayerReady(
      alice.room.code,
      alice.playerId,
      false,
    ),
    {
      name: 'RoomError',
      status: 409,
    },
  );

  assert.throws(
    () => joinRoom(alice.room.code, 'Charlie'),
    {
      name: 'RoomError',
      status: 409,
    },
  );
});

const createStartedMatch = (extraNicknames = []) => {
  const alice = createRoom('Alice');
  const bob = joinRoom(alice.room.code, 'Bob');
  const extraPlayers = extraNicknames.map((nickname) => joinRoom(alice.room.code, nickname));
  const playerIds = [alice, bob, ...extraPlayers].map(({ playerId }) => playerId);

  playerIds.forEach((playerId) => {
    setPlayerReady(alice.room.code, playerId, true);
  });

  const room = startGame(alice.room.code, alice.playerId, playerIds);

  return { alice, bob, room, extraPlayers };
};

test('initializes shared game state when a match starts', () => {
  const { alice, bob, room } = createStartedMatch();

  assert.equal(room.status, 'playing');
  assert.deepEqual(room.game.tiles, createMapData());
  assert.equal(room.game.players.length, 2);

  assert.deepEqual(room.game.players[0], {
    id: alice.playerId,
    nickname: 'Alice',
    position: { x: -10, z: -10 },
    rotationY: -Math.PI / 2,
    alive: true,
  });

  assert.deepEqual(room.game.players[1], {
    id: bob.playerId,
    nickname: 'Bob',
    position: { x: 10, z: -10 },
    rotationY: Math.PI / 2,
    alive: true,
  });

  assert.deepEqual(getRoomInfo(room.code), room);

  room.game.players[0].position.x = 999;

  assert.equal(
    getRoomInfo(room.code).game.players[0].position.x,
    -10,
  );
});

test('updates player movement in the correct active match', () => {
  const { alice, room } = createStartedMatch();
  const other = createStartedMatch();

  const movement = {
    position: { x: -9.5, z: -10 },
    rotationY: 0,
  };

  const result = updatePlayerMovement(
    room.code,
    alice.playerId,
    movement,
  );

  assert.equal(result.ok, true);

  assert.deepEqual(
    getRoomInfo(room.code).game.players[0],
    result.player,
  );

  assert.deepEqual(
    getRoomInfo(other.room.code).game,
    other.room.game,
  );

  assert.throws(
    () => updatePlayerMovement(
      other.room.code,
      alice.playerId,
      movement,
    ),
    {
      name: 'RoomError',
      status: 404,
    },
  );
});

test('rejects movement before a match starts', () => {
  const { room, playerId } = createRoom('Alice');

  assert.throws(
    () => updatePlayerMovement(
      room.code,
      playerId,
      {
        position: { x: -10, z: -10 },
        rotationY: 0,
      },
    ),
    {
      name: 'RoomError',
      status: 409,
      message: 'Game is not active',
    },
  );
});

test('removes departing players from room and game state', () => {
  const { alice, bob, room } = createStartedMatch();

  const updatedRoom = leaveRoom(
    room.code,
    bob.playerId,
  );

  assert.equal(updatedRoom.status, 'finished');
  assert.deepEqual(updatedRoom.game.result, {
    type: 'winner',
    winnerId: alice.playerId,
    winnerNickname: 'Alice',
  });
  assert.equal(updatedRoom.players.length, 1);
  assert.equal(updatedRoom.game.players.length, 1);

  assert.equal(
    updatedRoom.game.players[0].id,
    alice.playerId,
  );

  assert.equal(
    leaveRoom(room.code, alice.playerId),
    null,
  );

  assert.throws(
    () => getRoomInfo(room.code),
    {
      name: 'RoomError',
      status: 404,
    },
  );
});

test('clears game state when a room returns to waiting', () => {
  const { room } = createStartedMatch();

  const updatedRoom = setRoomStatus(
    room.code,
    'waiting',
  );

  assert.equal(updatedRoom.status, 'waiting');
  assert.equal('game' in updatedRoom, false);
  assert.equal('game' in getRoomInfo(room.code), false);
});

test('rejects bomb placement outside an active match or by a nonmember', () => {
  const waiting = createRoom('Waiting');
  const { alice, room } = createStartedMatch();

  assert.throws(
    () => placePlayerBomb(waiting.room.code, waiting.playerId),
    { name: 'RoomError', status: 409 },
  );

  assert.throws(
    () => placePlayerBomb(room.code, waiting.playerId),
    { name: 'RoomError', status: 404 },
  );

  assert.deepEqual(getRoomInfo(room.code).game.bombs, []);
  leaveRoom(waiting.room.code, waiting.playerId);
  leaveRoom(room.code, alice.playerId);
});

test('stores accepted bombs without exposing timers or allowing duplicates', (t) => {
  const { alice, room } = createStartedMatch();
  t.after(() => setRoomStatus(room.code, 'waiting'));

  const result = placePlayerBomb(room.code, alice.playerId);
  const updatedRoom = getRoomInfo(room.code);

  assert.equal(result.ok, true);
  assert.deepEqual(updatedRoom.game.bombs, [result.bomb]);
  assert.equal('bombTimers' in updatedRoom, false);

  assert.deepEqual(placePlayerBomb(room.code, alice.playerId), {
    ok: false,
    error: 'Player already has an active bomb',
  });

  assert.equal(getRoomInfo(room.code).game.bombs.length, 1);
});

test('automatically detonates bombs after their owner leaves', {
  timeout: 10000,
}, async (t) => {
  const { alice, bob, room, extraPlayers } = createStartedMatch(['Charlie']);
  const other = createStartedMatch();
  t.after(() => {
    leaveRoom(room.code, bob.playerId);
    leaveRoom(room.code, extraPlayers[0].playerId);
    leaveRoom(other.room.code, other.alice.playerId);
    leaveRoom(other.room.code, other.bob.playerId);
  });

  const events = [];

  const result = placePlayerBomb(room.code, alice.playerId, (event) => {
    events.push(event);
  });

  assert.equal(result.ok, true);
  leaveRoom(room.code, alice.playerId);

  assert.equal(getRoomInfo(room.code).game.bombs.length, 1);
  assert.deepEqual(events, []);

  await delay(bombDelay + 100);

  assert.deepEqual(events, [{
    roomCode: room.code,
    bombId: result.bomb.id,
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
  }]);

  const { game } = getRoomInfo(room.code);

  assert.equal(getRoomInfo(room.code).status, 'playing');
  assert.equal(game.result, null);
  assert.equal(game.bombs.length, 0);
  assert.equal(game.tiles[1][3], tileTypes.EMPTY);
  assert.equal(game.tiles[3][1], tileTypes.EMPTY);
  assert.deepEqual(getRoomInfo(other.room.code).game, other.room.game);
});

test('cancels pending explosions when rooms are deleted or matches reset', {
  timeout: 10000,
}, async () => {
  const deleted = createStartedMatch();
  const reset = createStartedMatch();
  const events = [];

  const onExploded = (event) => {
    events.push(event);
  };

  assert.equal(placePlayerBomb(
    deleted.room.code,
    deleted.alice.playerId,
    onExploded,
  ).ok, true);

  assert.equal(placePlayerBomb(
    reset.room.code,
    reset.alice.playerId,
    onExploded,
  ).ok, true);

  leaveRoom(deleted.room.code, deleted.alice.playerId);
  assert.equal(leaveRoom(deleted.room.code, deleted.bob.playerId), null);

  setRoomStatus(reset.room.code, 'waiting');
  setPlayerReady(reset.room.code, reset.alice.playerId, true);
  setPlayerReady(reset.room.code, reset.bob.playerId, true);

  const nextMatch = startGame(
    reset.room.code,
    reset.alice.playerId,
    [reset.alice.playerId, reset.bob.playerId],
  );

  await delay(bombDelay + 100);

  assert.deepEqual(events, []);
  assert.throws(() => getRoomInfo(deleted.room.code), RoomError);
  assert.deepEqual(getRoomInfo(reset.room.code).game, nextMatch.game);
  assert.deepEqual(nextMatch.game.bombs, []);
  assert.deepEqual(nextMatch.game.tiles, createMapData());
});

test('finishes a match after an explosion and cancels remaining bombs', {
  timeout: 10000,
}, async (t) => {
  const { alice, bob, room } = createStartedMatch();
  t.after(() => leaveRoom(room.code, alice.playerId));
  const events = [];
  const onExploded = (event, snapshot, eliminatedPlayerIds) => {
    events.push({ event, snapshot, eliminatedPlayerIds });
  };

  const first = placePlayerBomb(room.code, alice.playerId, onExploded);
  const second = placePlayerBomb(room.code, bob.playerId, onExploded);
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);

  await delay(bombDelay + 100);

  assert.equal(events.length, 1);
  const finished = getRoomInfo(room.code);
  assert.equal(events[0].event.bombId, first.bomb.id);
  assert.deepEqual(events[0].eliminatedPlayerIds, [alice.playerId]);
  assert.deepEqual(events[0].snapshot, finished);
  assert.equal(finished.status, 'finished');
  assert.equal(finished.players.length, 2);
  assert.deepEqual(finished.game.players.map(({ alive }) => alive), [false, true]);
  assert.deepEqual(finished.game.result, {
    type: 'winner',
    winnerId: bob.playerId,
    winnerNickname: 'Bob',
  });
  assert.deepEqual(finished.game.bombs, []);
  assert.equal(finished.game.tiles[1][3], tileTypes.EMPTY);
  assert.equal(finished.game.tiles[1][9], tileTypes.CRATE);
  assert.throws(() => placePlayerBomb(room.code, bob.playerId), { status: 409 });
  assert.throws(() => updatePlayerMovement(room.code, bob.playerId, {}), { status: 409 });

  const updated = leaveRoom(room.code, bob.playerId);
  assert.deepEqual(updated.game.result, finished.game.result);
});

test('keeps eliminated players in an active room but rejects their actions', {
  timeout: 10000,
}, async (t) => {
  const { alice, bob, room, extraPlayers } = createStartedMatch(['Charlie']);
  t.after(() => {
    [alice, bob, ...extraPlayers].forEach(({ playerId }) => leaveRoom(room.code, playerId));
  });
  assert.equal(placePlayerBomb(room.code, alice.playerId).ok, true);

  await delay(bombDelay + 100);

  const current = getRoomInfo(room.code);
  assert.equal(current.status, 'playing');
  assert.equal(current.players.length, 3);
  assert.equal(current.game.players[0].alive, false);
  assert.equal(current.game.result, null);
  assert.deepEqual(placePlayerBomb(room.code, alice.playerId), {
    ok: false,
    error: 'Player is eliminated',
  });
  assert.deepEqual(updatePlayerMovement(room.code, alice.playerId, {
    position: { x: -9.5, z: -10 },
    rotationY: 0,
  }), {
    ok: false,
    error: 'Player is eliminated',
    player: current.game.players[0],
  });
});

test('resets only finished matches and requires all remaining players to ready again', () => {
  const { alice, bob, room, extraPlayers } = createStartedMatch(['Charlie']);
  const [charlie] = extraPlayers;
  assert.throws(() => resetGame(room.code, 'unknown'), { status: 404 });
  assert.throws(() => resetGame(room.code, alice.playerId), { status: 409 });

  leaveRoom(room.code, charlie.playerId);
  assert.equal(getRoomInfo(room.code).status, 'playing');
  leaveRoom(room.code, bob.playerId);
  assert.equal(getRoomInfo(room.code).game.result.winnerId, alice.playerId);

  const waiting = resetGame(room.code, alice.playerId);
  assert.equal(waiting.status, 'waiting');
  assert.equal('game' in waiting, false);
  assert.ok(waiting.players.every(({ ready }) => !ready));
  assert.throws(() => resetGame(room.code, alice.playerId), { status: 409 });

  const next = joinRoom(room.code, 'Next');
  const ids = [alice.playerId, next.playerId];
  assert.throws(() => startGame(room.code, alice.playerId, ids), { status: 409 });
  ids.forEach((id) => setPlayerReady(room.code, id, true));
  const restarted = startGame(room.code, alice.playerId, ids);
  assert.deepEqual(restarted.game.tiles, createMapData());
  assert.deepEqual(restarted.game.bombs, []);
  assert.equal(restarted.game.result, null);
  assert.ok(restarted.game.players.every(({ alive }) => alive));
  ids.forEach((id) => leaveRoom(room.code, id));
});
