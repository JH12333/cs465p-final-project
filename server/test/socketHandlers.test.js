import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { io as createClient } from 'socket.io-client';
import createGameServer from '../src/createGameServer.js';
import {
  createRoom,
  getRoomInfo,
  joinRoom,
  setPlayerReady,
  setRoomStatus,
} from '../src/roomStore.js';
import { bombDelay } from '../src/bombStore.js';
import { createMapData, tileTypes } from '../src/gameMap.js';

const startTestServer = async (t) => {
  const { httpServer, io } = createGameServer({
    clientOrigin: 'http://localhost:5173',
  });

  httpServer.listen(0, '127.0.0.1');
  await once(httpServer, 'listening');

  const { port } = httpServer.address();

  t.after(() => new Promise((resolve) => {
    io.close(resolve);
  }));

  return {
    io,
    url: `http://127.0.0.1:${port}`,
  };
};

const createTestClient = (t, url, auth) => {
  const socket = createClient(url, {
    autoConnect: false,
    reconnection: false,
    forceNew: true,
    auth,
  });

  t.after(() => {
    socket.disconnect();
  });

  return socket;
};

const connectClient = (socket) => new Promise(
  (resolve, reject) => {
    socket.once('connect_error', reject);

    socket.once('connect', () => {
      socket.off('connect_error', reject);
      resolve();
    });

    socket.connect();
  },
);

const connectWithRoomUpdate = async (socket) => {
  const updatePromise = once(socket, 'room:update');

  await connectClient(socket);

  const [room] = await updatePromise;

  return room;
};

const getCredentials = ({
  room,
  playerId,
  sessionToken,
}) => ({
  roomCode: room.code,
  playerId,
  sessionToken,
});

const createConnectedPlayers = async (t, url) => {
  const alice = createRoom('Alice');
  const bob = joinRoom(alice.room.code, 'Bob');

  const first = createTestClient(
    t,
    url,
    getCredentials(alice),
  );

  const second = createTestClient(
    t,
    url,
    getCredentials(bob),
  );

  await Promise.all([
    connectWithRoomUpdate(first),
    connectWithRoomUpdate(second),
  ]);

  return {
    alice,
    bob,
    first,
    second,
  };
};

const updateReadyAndWait = async (
  socket,
  ready,
  recipients,
) => {
  const updatePromises = recipients.map(
    (recipient) => once(recipient, 'room:update'),
  );

  const response = await socket
    .timeout(3000)
    .emitWithAck('player:ready', ready);

  assert.deepEqual(response, { ok: true });

  const updates = await Promise.all(updatePromises);

  return updates.map(([room]) => room);
};

test('connects multiple valid players to the same room', {
  timeout: 10000,
}, async (t) => {
  const { io, url } = await startTestServer(t);

  const alice = createRoom('Alice');
  const bob = joinRoom(alice.room.code, 'Bob');

  const first = createTestClient(
    t,
    url,
    getCredentials(alice),
  );

  const second = createTestClient(
    t,
    url,
    getCredentials(bob),
  );

  await Promise.all([
    connectClient(first),
    connectClient(second),
  ]);

  const room = io.sockets.adapter.rooms.get(
    `room:${alice.room.code}`,
  );

  assert.equal(first.connected, true);
  assert.equal(second.connected, true);
  assert.equal(room.size, 2);
});

test('rejects invalid session credentials', {
  timeout: 10000,
}, async (t) => {
  const { url } = await startTestServer(t);
  const player = createRoom('Alice');

  const socket = createTestClient(t, url, {
    ...getCredentials(player),
    sessionToken: 'invalid-token',
  });

  const errorPromise = once(socket, 'connect_error');

  socket.connect();

  const [error] = await errorPromise;

  assert.equal(error.message, 'Invalid room credentials');
  assert.equal(socket.connected, false);
});

test('rejects players attempting to join another room', {
  timeout: 10000,
}, async (t) => {
  const { url } = await startTestServer(t);

  const alice = createRoom('Alice');
  const bob = createRoom('Bob');

  const socket = createTestClient(t, url, {
    ...getCredentials(alice),
    roomCode: bob.room.code,
  });

  const errorPromise = once(socket, 'connect_error');

  socket.connect();

  const [error] = await errorPromise;

  assert.equal(error.message, 'Invalid room credentials');
  assert.equal(socket.connected, false);
});

test('isolates socket connections between rooms', {
  timeout: 10000,
}, async (t) => {
  const { io, url } = await startTestServer(t);

  const alice = createRoom('Alice');
  const bob = createRoom('Bob');

  const first = createTestClient(
    t,
    url,
    getCredentials(alice),
  );

  const second = createTestClient(
    t,
    url,
    getCredentials(bob),
  );

  await Promise.all([
    connectClient(first),
    connectClient(second),
  ]);

  const firstRoom = io.sockets.adapter.rooms.get(
    `room:${alice.room.code}`,
  );

  const secondRoom = io.sockets.adapter.rooms.get(
    `room:${bob.room.code}`,
  );

  assert.equal(firstRoom.size, 1);
  assert.equal(secondRoom.size, 1);
  assert.equal(firstRoom.has(first.id), true);
  assert.equal(firstRoom.has(second.id), false);
  assert.equal(secondRoom.has(second.id), true);
});

test('removes disconnected sockets from communication rooms', {
  timeout: 10000,
}, async (t) => {
  const { io, url } = await startTestServer(t);
  const player = createRoom('Alice');

  const socket = createTestClient(
    t,
    url,
    getCredentials(player),
  );

  await connectClient(socket);

  const serverSocket = io.sockets.sockets.get(socket.id);
  const disconnectPromise = once(serverSocket, 'disconnect');

  socket.disconnect();

  await disconnectPromise;

  assert.equal(
    io.sockets.adapter.rooms.has(
      `room:${player.room.code}`,
    ),
    false,
  );

  assert.throws(
    () => getRoomInfo(player.room.code),
    {
      name: 'RoomError',
      status: 404,
    },
  );
});

test('preserves REST APIs and hides session tokens', {
  timeout: 10000,
}, async (t) => {
  const { url } = await startTestServer(t);

  const healthResponse = await fetch(`${url}/api/health`);
  const health = await healthResponse.json();

  assert.equal(healthResponse.status, 200);
  assert.equal(health.status, 'ok');

  const createResponse = await fetch(`${url}/api/rooms`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      nickname: 'Alice',
    }),
  });

  const created = await createResponse.json();

  assert.equal(createResponse.status, 201);
  assert.match(created.sessionToken, /^[0-9a-f]{64}$/);

  const joinResponse = await fetch(
    `${url}/api/rooms/${created.room.code}/join`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        nickname: 'Bob',
      }),
    },
  );

  const joined = await joinResponse.json();

  assert.equal(joinResponse.status, 200);
  assert.match(joined.sessionToken, /^[0-9a-f]{64}$/);
  assert.notEqual(created.sessionToken, joined.sessionToken);

  const roomResponse = await fetch(
    `${url}/api/rooms/${created.room.code}`,
  );

  const room = await roomResponse.json();

  assert.equal(roomResponse.status, 200);
  assert.equal(room.players.length, 2);

  room.players.forEach((player) => {
    assert.equal('sessionToken' in player, false);
  });

  const socket = createTestClient(
    t,
    url,
    getCredentials(joined),
  );

  await connectClient(socket);

  assert.equal(socket.connected, true);
});

test('configures CORS for the client origin', {
  timeout: 10000,
}, async (t) => {
  const { url } = await startTestServer(t);

  const response = await fetch(`${url}/api/health`, {
    headers: {
      Origin: 'http://localhost:5173',
    },
  });

  assert.equal(
    response.headers.get('access-control-allow-origin'),
    'http://localhost:5173',
  );
});

test('rejects players attempting to impersonate another player', {
  timeout: 10000,
}, async (t) => {
  const { url } = await startTestServer(t);

  const alice = createRoom('Alice');
  const bob = joinRoom(alice.room.code, 'Bob');

  const socket = createTestClient(t, url, {
    ...getCredentials(alice),
    playerId: bob.playerId,
  });

  const errorPromise = once(socket, 'connect_error');

  socket.connect();

  const [error] = await errorPromise;

  assert.equal(error.message, 'Invalid room credentials');
  assert.equal(socket.connected, false);
});

test('broadcasts room updates when a player joins', {
  timeout: 10000,
}, async (t) => {
  const { url } = await startTestServer(t);
  const alice = createRoom('Alice');

  const socket = createTestClient(
    t,
    url,
    getCredentials(alice),
  );

  const initialRoom = await connectWithRoomUpdate(socket);

  assert.equal(initialRoom.players.length, 1);

  const updatePromise = once(socket, 'room:update');

  const response = await fetch(
    `${url}/api/rooms/${alice.room.code}/join`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        nickname: 'Bob',
      }),
    },
  );

  const joined = await response.json();
  const [updatedRoom] = await updatePromise;

  assert.equal(response.status, 200);
  assert.equal(updatedRoom.players.length, 2);
  assert.deepEqual(updatedRoom, joined.room);

  updatedRoom.players.forEach((player) => {
    assert.equal('sessionToken' in player, false);
  });
});

test('allows players to leave and broadcasts room updates', {
  timeout: 10000,
}, async (t) => {
  const { url } = await startTestServer(t);

  const alice = createRoom('Alice');
  const bob = joinRoom(alice.room.code, 'Bob');

  const first = createTestClient(
    t,
    url,
    getCredentials(alice),
  );

  const second = createTestClient(
    t,
    url,
    getCredentials(bob),
  );

  await Promise.all([
    connectWithRoomUpdate(first),
    connectWithRoomUpdate(second),
  ]);

  const updatePromise = once(first, 'room:update');
  const disconnectPromise = once(second, 'disconnect');

  const response = await second
    .timeout(3000)
    .emitWithAck('room:leave');

  const [updatedRoom] = await updatePromise;

  await disconnectPromise;

  assert.deepEqual(response, { ok: true });
  assert.equal(second.connected, false);
  assert.equal(updatedRoom.players.length, 1);
  assert.equal(updatedRoom.players[0].id, alice.playerId);
  assert.deepEqual(
    getRoomInfo(alice.room.code),
    updatedRoom,
  );
});

test('removes disconnected players and broadcasts updates', {
  timeout: 10000,
}, async (t) => {
  const { url } = await startTestServer(t);

  const alice = createRoom('Alice');
  const bob = joinRoom(alice.room.code, 'Bob');

  const first = createTestClient(
    t,
    url,
    getCredentials(alice),
  );

  const second = createTestClient(
    t,
    url,
    getCredentials(bob),
  );

  await Promise.all([
    connectWithRoomUpdate(first),
    connectWithRoomUpdate(second),
  ]);

  const updatePromise = once(first, 'room:update');

  second.disconnect();

  const [updatedRoom] = await updatePromise;

  assert.equal(updatedRoom.players.length, 1);
  assert.equal(updatedRoom.players[0].id, alice.playerId);
  assert.deepEqual(
    getRoomInfo(alice.room.code),
    updatedRoom,
  );
});

test('preserves players with remaining active connections', {
  timeout: 10000,
}, async (t) => {
  const { io, url } = await startTestServer(t);
  const player = createRoom('Alice');

  const first = createTestClient(
    t,
    url,
    getCredentials(player),
  );

  const second = createTestClient(
    t,
    url,
    getCredentials(player),
  );

  await Promise.all([
    connectWithRoomUpdate(first),
    connectWithRoomUpdate(second),
  ]);

  const firstServerSocket = io.sockets.sockets.get(first.id);
  const firstDisconnect = once(
    firstServerSocket,
    'disconnect',
  );

  first.disconnect();

  await firstDisconnect;

  assert.equal(second.connected, true);
  assert.equal(
    getRoomInfo(player.room.code).players.length,
    1,
  );

  const secondServerSocket = io.sockets.sockets.get(second.id);
  const secondDisconnect = once(
    secondServerSocket,
    'disconnect',
  );

  second.disconnect();

  await secondDisconnect;

  assert.throws(
    () => getRoomInfo(player.room.code),
    {
      name: 'RoomError',
      status: 404,
    },
  );
});

test('disconnects all player connections when leaving a room', {
  timeout: 10000,
}, async (t) => {
  const { url } = await startTestServer(t);
  const player = createRoom('Alice');

  const first = createTestClient(
    t,
    url,
    getCredentials(player),
  );

  const second = createTestClient(
    t,
    url,
    getCredentials(player),
  );

  await Promise.all([
    connectWithRoomUpdate(first),
    connectWithRoomUpdate(second),
  ]);

  const firstDisconnect = once(first, 'disconnect');
  const secondDisconnect = once(second, 'disconnect');

  const response = await first
    .timeout(3000)
    .emitWithAck('room:leave');

  await Promise.all([
    firstDisconnect,
    secondDisconnect,
  ]);

  assert.deepEqual(response, { ok: true });
  assert.equal(first.connected, false);
  assert.equal(second.connected, false);

  assert.throws(
    () => getRoomInfo(player.room.code),
    {
      name: 'RoomError',
      status: 404,
    },
  );
});

test('rejects joining an active match through the REST API', {
  timeout: 10000,
}, async (t) => {
  const { url } = await startTestServer(t);
  const { room } = createRoom('Alice');

  setRoomStatus(room.code, 'playing');

  const response = await fetch(
    `${url}/api/rooms/${room.code}/join`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        nickname: 'Bob',
      }),
    },
  );

  const result = await response.json();

  assert.equal(response.status, 409);
  assert.equal(
    result.error,
    'Room is not accepting new players',
  );
  assert.equal(
    getRoomInfo(room.code).players.length,
    1,
  );
});

test('broadcasts player readiness changes to all room members', {
  timeout: 10000,
}, async (t) => {
  const { url } = await startTestServer(t);

  const {
    alice,
    first,
    second,
  } = await createConnectedPlayers(t, url);

  const [firstRoom, secondRoom] = await updateReadyAndWait(
    first,
    true,
    [first, second],
  );

  assert.deepEqual(firstRoom, secondRoom);
  assert.equal(firstRoom.players[0].ready, true);
  assert.equal(firstRoom.players[1].ready, false);
  assert.equal(firstRoom.status, 'waiting');

  firstRoom.players.forEach((player) => {
    assert.equal('sessionToken' in player, false);
  });

  const [updatedRoom, otherRoom] = await updateReadyAndWait(
    first,
    false,
    [first, second],
  );

  assert.deepEqual(updatedRoom, otherRoom);
  assert.equal(updatedRoom.players[0].ready, false);

  assert.deepEqual(
    getRoomInfo(alice.room.code),
    updatedRoom,
  );
});

test('rejects invalid ready status and premature game start', {
  timeout: 10000,
}, async (t) => {
  const { url } = await startTestServer(t);

  const {
    alice,
    first,
  } = await createConnectedPlayers(t, url);

  const invalidReady = await first
    .timeout(3000)
    .emitWithAck('player:ready', 'true');

  assert.deepEqual(invalidReady, {
    ok: false,
    error: 'Ready status must be a boolean',
  });

  const missingReady = await first
    .timeout(3000)
    .emitWithAck('player:ready');

  assert.deepEqual(missingReady, {
    ok: false,
    error: 'Ready status must be a boolean',
  });

  const invalidStart = await first
    .timeout(3000)
    .emitWithAck('game:start');

  assert.deepEqual(invalidStart, {
    ok: false,
    error: 'All players must be ready',
  });

  const room = getRoomInfo(alice.room.code);

  assert.equal(room.status, 'waiting');
  assert.equal(room.players[0].ready, false);
});

test('starts a game and broadcasts consistent game information', {
  timeout: 10000,
}, async (t) => {
  const { url } = await startTestServer(t);

  const {
    alice,
    first,
    second,
  } = await createConnectedPlayers(t, url);

  await updateReadyAndWait(
    first,
    true,
    [first, second],
  );

  await updateReadyAndWait(
    second,
    true,
    [first, second],
  );

  assert.equal(
    getRoomInfo(alice.room.code).status,
    'waiting',
  );

  const firstStarted = once(first, 'game:started');
  const secondStarted = once(second, 'game:started');

  const response = await first
    .timeout(3000)
    .emitWithAck('game:start');

  assert.deepEqual(response, { ok: true });

  const [[firstRoom], [secondRoom]] = await Promise.all([
    firstStarted,
    secondStarted,
  ]);

  assert.deepEqual(firstRoom, secondRoom);
  assert.equal(firstRoom.status, 'playing');
  assert.equal(firstRoom.players.length, 2);
  assert.equal(
    firstRoom.players.every(({ ready }) => ready),
    true,
  );

  assert.deepEqual(
    getRoomInfo(alice.room.code),
    firstRoom,
  );

  const duplicateStart = await second
    .timeout(3000)
    .emitWithAck('game:start');

  assert.deepEqual(duplicateStart, {
    ok: false,
    error: 'Room is not waiting',
  });

  const readyDuringGame = await second
    .timeout(3000)
    .emitWithAck('player:ready', false);

  assert.deepEqual(readyDuringGame, {
    ok: false,
    error: 'Room is not waiting',
  });
});

test('rejects game start when a room member is not connected', {
  timeout: 10000,
}, async (t) => {
  const { url } = await startTestServer(t);

  const alice = createRoom('Alice');
  const bob = joinRoom(alice.room.code, 'Bob');

  const socket = createTestClient(
    t,
    url,
    getCredentials(alice),
  );

  await connectWithRoomUpdate(socket);

  await updateReadyAndWait(socket, true, [socket]);

  setPlayerReady(
    alice.room.code,
    bob.playerId,
    true,
  );

  const response = await socket
    .timeout(3000)
    .emitWithAck('game:start');

  assert.deepEqual(response, {
    ok: false,
    error: 'All players must be connected',
  });

  assert.equal(
    getRoomInfo(alice.room.code).status,
    'waiting',
  );
});

const startConnectedMatch = async (t, url, extraNicknames = []) => {
  const players = await createConnectedPlayers(t, url);
  const { alice, first, second } = players;
  const extraPlayers = extraNicknames.map((name) => joinRoom(alice.room.code, name));
  const extraSockets = extraPlayers.map((player) => (
    createTestClient(t, url, getCredentials(player))
  ));

  await Promise.all(extraSockets.map(connectWithRoomUpdate));

  const recipients = [first, second, ...extraSockets];

  // Each player sends readiness on its own authenticated connection.
  const readyResponses = await Promise.all(recipients.map((socket) => (
    socket.timeout(3000).emitWithAck('player:ready', true)
  )));
  readyResponses.forEach((response) => assert.deepEqual(response, { ok: true }));

  const startedPromises = recipients.map((socket) => once(socket, 'game:started'));

  const response = await first
    .timeout(3000)
    .emitWithAck('game:start');

  assert.deepEqual(response, { ok: true });

  const [[firstRoom], ...otherRooms] = await Promise.all(startedPromises);
  otherRooms.forEach(([room]) => assert.deepEqual(room, firstRoom));

  return {
    ...players,
    extraPlayers,
    extraSockets,
    room: firstRoom,
  };
};

test('broadcasts initial game state and valid player movements', {
  timeout: 10000,
}, async (t) => {
  const { url } = await startTestServer(t);

  const {
    alice,
    bob,
    first,
    second,
    room,
  } = await startConnectedMatch(t, url);

  assert.equal(room.game.tiles.length, 13);
  assert.equal(room.game.players.length, 2);
  assert.deepEqual(room.game.bombs, []);

  assert.deepEqual(room.game.players[0].position, {
    x: -10,
    z: -10,
  });

  assert.deepEqual(room.game.players[1].position, {
    x: 10,
    z: -10,
  });

  const firstMoved = once(first, 'player:moved');
  const secondMoved = once(second, 'player:moved');

  const movement = {
    position: { x: -9.5, z: -10 },
    rotationY: 0,
  };

  const response = await first
    .timeout(3000)
    .emitWithAck('player:move', movement);

  assert.equal(response.ok, true);

  const [[firstUpdate], [secondUpdate]] = await Promise.all([
    firstMoved,
    secondMoved,
  ]);

  assert.deepEqual(firstUpdate, secondUpdate);
  assert.equal(firstUpdate.roomCode, room.code);
  assert.equal(firstUpdate.player.id, alice.playerId);
  assert.deepEqual(firstUpdate.player.position, movement.position);
  assert.equal(firstUpdate.player.rotationY, movement.rotationY);

  const storedRoom = getRoomInfo(room.code);

  assert.deepEqual(
    storedRoom.game.players[0],
    response.player,
  );

  assert.equal(
    storedRoom.game.players[1].id,
    bob.playerId,
  );

  assert.deepEqual(storedRoom.game.players[1].position, {
    x: 10,
    z: -10,
  });
});

test('rejects invalid movement without broadcasting updates', {
  timeout: 10000,
}, async (t) => {
  const { url } = await startTestServer(t);

  const {
    first,
    second,
    room,
  } = await startConnectedMatch(t, url);

  let updateCount = 0;

  first.on('player:moved', () => {
    updateCount += 1;
  });

  const invalidMovements = [
    {
      position: { x: '-10', z: -10 },
      rotationY: 0,
    },
    {
      position: { x: 100, z: 100 },
      rotationY: 0,
    },
    {
      position: { x: -9.1, z: -9.1 },
      rotationY: 0,
    },
  ];

  await invalidMovements.reduce(
    async (previous, movement) => {
      await previous;

      const response = await first
        .timeout(3000)
        .emitWithAck('player:move', movement);

      assert.equal(response.ok, false);

      assert.deepEqual(
        response.player,
        room.game.players[0],
      );
    },
    Promise.resolve(),
  );

  const missingMovement = await first
    .timeout(3000)
    .emitWithAck('player:move');

  assert.equal(missingMovement.ok, false);
  assert.equal(updateCount, 0);

  // Verify the other player can still submit valid updates.
  const validUpdate = once(first, 'player:moved');

  const response = await second
    .timeout(3000)
    .emitWithAck('player:move', {
      position: { x: 10, z: -10 },
      rotationY: 0,
    });

  assert.equal(response.ok, true);

  await validUpdate;

  assert.equal(updateCount, 1);

  assert.deepEqual(
    getRoomInfo(room.code).game.players[0],
    room.game.players[0],
  );
});

test('rejects player movement before the game starts', {
  timeout: 10000,
}, async (t) => {
  const { url } = await startTestServer(t);

  const { first } = await createConnectedPlayers(t, url);

  const response = await first
    .timeout(3000)
    .emitWithAck('player:move', {
      position: { x: -10, z: -10 },
      rotationY: 0,
    });

  assert.deepEqual(response, {
    ok: false,
    error: 'Game is not active',
  });
});

test('isolates player movement updates between matches', {
  timeout: 10000,
}, async (t) => {
  const { url } = await startTestServer(t);

  const firstMatch = await startConnectedMatch(t, url);
  const secondMatch = await startConnectedMatch(t, url);

  const receivedUpdates = [];

  secondMatch.first.on('player:moved', (update) => {
    receivedUpdates.push(update);
  });

  const response = await firstMatch.first
    .timeout(3000)
    .emitWithAck('player:move', {
      position: { x: -9.5, z: -10 },
      rotationY: 0,
    });

  assert.equal(response.ok, true);

  assert.deepEqual(
    getRoomInfo(secondMatch.room.code).game,
    secondMatch.room.game,
  );

  const ownResponse = await secondMatch.first
    .timeout(3000)
    .emitWithAck('player:move', {
      position: { x: -10, z: -10 },
      rotationY: 0,
    });

  assert.equal(ownResponse.ok, true);
  assert.equal(receivedUpdates.length, 1);

  assert.equal(
    receivedUpdates[0].roomCode,
    secondMatch.room.code,
  );
});

test('removes disconnected players from active game state', {
  timeout: 10000,
}, async (t) => {
  const { url } = await startTestServer(t);

  const {
    alice,
    first,
    second,
    room,
  } = await startConnectedMatch(t, url);

  const updatePromise = once(first, 'room:update');
  const finishedPromise = once(first, 'game:finished');

  second.disconnect();

  const [updatedRoom] = await updatePromise;
  const [finishedRoom] = await finishedPromise;

  assert.deepEqual(finishedRoom, updatedRoom);
  assert.equal(finishedRoom.status, 'finished');
  assert.deepEqual(finishedRoom.game.result, {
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

  assert.deepEqual(
    getRoomInfo(room.code),
    updatedRoom,
  );
});

test('removes players who leave an active game', {
  timeout: 10000,
}, async (t) => {
  const { url } = await startTestServer(t);

  const {
    alice,
    first,
    second,
  } = await startConnectedMatch(t, url);

  const updatePromise = once(first, 'room:update');
  const finishedPromise = once(first, 'game:finished');

  const response = await second
    .timeout(3000)
    .emitWithAck('room:leave');

  assert.deepEqual(response, { ok: true });

  const [updatedRoom] = await updatePromise;
  const [finishedRoom] = await finishedPromise;

  assert.deepEqual(finishedRoom, updatedRoom);
  assert.equal(finishedRoom.status, 'finished');
  assert.deepEqual(finishedRoom.game.result, {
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
});

test('synchronizes bomb placement, explosions, and destroyed crates', {
  timeout: 10000,
}, async (t) => {
  const { url } = await startTestServer(t);
  const {
    alice,
    first,
    second,
    room,
  } = await startConnectedMatch(t, url);

  const firstPlaced = once(first, 'bomb:placed');
  const secondPlaced = once(second, 'bomb:placed');
  const firstExploded = once(first, 'bomb:exploded');
  const secondExploded = once(second, 'bomb:exploded');

  const beforePlacement = Date.now();

  const response = await first
    .timeout(3000)
    .emitWithAck('bomb:place');

  assert.equal(response.ok, true);

  const { bomb } = response;

  assert.equal(bomb.playerId, alice.playerId);
  assert.equal(bomb.row, 1);
  assert.equal(bomb.column, 1);
  assert.ok(bomb.detonateAt >= beforePlacement + bombDelay);

  const [[firstUpdate], [secondUpdate]] = await Promise.all([
    firstPlaced,
    secondPlaced,
  ]);

  assert.deepEqual(firstUpdate, {
    roomCode: room.code,
    bomb,
  });
  assert.deepEqual(firstUpdate, secondUpdate);

  const [[firstExplosion], [secondExplosion]] = await Promise.all([
    firstExploded,
    secondExploded,
  ]);

  assert.ok(Date.now() >= bomb.detonateAt);
  assert.deepEqual(firstExplosion, secondExplosion);

  assert.deepEqual(firstExplosion, {
    roomCode: room.code,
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

  const { game } = getRoomInfo(room.code);

  assert.deepEqual(game.bombs, []);
  assert.equal(game.tiles[1][3], tileTypes.EMPTY);
  assert.equal(game.tiles[3][1], tileTypes.EMPTY);
  assert.equal(game.tiles[0][1], tileTypes.WALL);

  const nextBomb = await first
    .timeout(3000)
    .emitWithAck('bomb:place');

  assert.deepEqual(nextBomb, {
    ok: false,
    error: 'Game is not active',
  });
});

test('rejects duplicate bombs and client-controlled placement data', {
  timeout: 10000,
}, async (t) => {
  const { url } = await startTestServer(t);

  const {
    alice,
    bob,
    first,
    second,
    room,
  } = await startConnectedMatch(t, url);

  const firstUpdates = [];
  const secondUpdates = [];

  first.on('bomb:placed', (update) => {
    firstUpdates.push(update);
  });

  second.on('bomb:placed', (update) => {
    secondUpdates.push(update);
  });

  const invalidResponse = await first
    .timeout(3000)
    .emitWithAck('bomb:place', {
      playerId: bob.playerId,
      row: 5,
      column: 5,
      detonateAt: 0,
    });

  assert.deepEqual(invalidResponse, {
    ok: false,
    error: 'Bomb placement does not accept a payload',
  });

  assert.deepEqual(getRoomInfo(room.code).game.bombs, []);

  const accepted = await first
    .timeout(3000)
    .emitWithAck('bomb:place');

  assert.equal(accepted.ok, true);
  assert.equal(accepted.bomb.playerId, alice.playerId);

  const duplicate = await first
    .timeout(3000)
    .emitWithAck('bomb:place');

  assert.deepEqual(duplicate, {
    ok: false,
    error: 'Player already has an active bomb',
  });

  const other = await second
    .timeout(3000)
    .emitWithAck('bomb:place');

  assert.equal(other.ok, true);

  // Wait for a later acknowledgment on the first connection.
  await first.timeout(3000).emitWithAck('player:move', {
    position: { x: -10, z: -10 },
    rotationY: 0,
  });

  assert.deepEqual(firstUpdates, secondUpdates);
  assert.equal(firstUpdates.length, 2);

  assert.deepEqual(
    getRoomInfo(room.code).game.bombs,
    [accepted.bomb, other.bomb],
  );
});

test('rejects bomb placement before the game starts', {
  timeout: 10000,
}, async (t) => {
  const { url } = await startTestServer(t);

  const { first } = await createConnectedPlayers(t, url);

  const response = await first
    .timeout(3000)
    .emitWithAck('bomb:place');

  assert.deepEqual(response, {
    ok: false,
    error: 'Game is not active',
  });
});

test('isolates bomb placement and explosion events between rooms', {
  timeout: 10000,
}, async (t) => {
  const { url } = await startTestServer(t);

  const firstMatch = await startConnectedMatch(t, url);
  const secondMatch = await startConnectedMatch(t, url);

  const otherBombs = [];
  const otherExplosions = [];
  const otherEliminations = [];
  const otherFinishes = [];

  secondMatch.first.on('bomb:placed', (event) => {
    otherBombs.push(event);
  });

  secondMatch.first.on('bomb:exploded', (event) => {
    otherExplosions.push(event);
  });

  secondMatch.first.on('player:eliminated', (event) => otherEliminations.push(event));
  secondMatch.first.on('game:finished', (event) => otherFinishes.push(event));

  const explosionPromise = once(firstMatch.first, 'bomb:exploded');
  const finishedPromise = once(firstMatch.first, 'game:finished');

  const response = await firstMatch.first
    .timeout(3000)
    .emitWithAck('bomb:place');

  assert.equal(response.ok, true);

  const [explosion] = await explosionPromise;
  await finishedPromise;

  assert.equal(explosion.roomCode, firstMatch.room.code);
  assert.equal(explosion.bombId, response.bomb.id);

  // Wait for a later response on the other room's connection.
  const movement = await secondMatch.first
    .timeout(3000)
    .emitWithAck('player:move', {
      position: { x: -10, z: -10 },
      rotationY: -Math.PI / 2,
    });

  assert.equal(movement.ok, true);
  assert.deepEqual(otherBombs, []);
  assert.deepEqual(otherExplosions, []);
  assert.deepEqual(otherEliminations, []);
  assert.deepEqual(otherFinishes, []);

  assert.deepEqual(
    getRoomInfo(secondMatch.room.code).game,
    secondMatch.room.game,
  );
});

test('cancels pending bombs when the owner disconnects and the match ends', {
  timeout: 10000,
}, async (t) => {
  const { url } = await startTestServer(t);

  const {
    bob,
    first,
    second,
    room,
  } = await startConnectedMatch(t, url);

  const placedPromise = once(second, 'bomb:placed');
  const explosions = [];
  second.on('bomb:exploded', (event) => explosions.push(event));

  const response = await first
    .timeout(3000)
    .emitWithAck('bomb:place');

  assert.equal(response.ok, true);

  await placedPromise;

  const updatePromise = once(second, 'room:update');

  first.disconnect();

  const [updatedRoom] = await updatePromise;

  assert.equal(updatedRoom.game.players.length, 1);
  assert.equal(updatedRoom.game.players[0].id, bob.playerId);
  assert.equal(updatedRoom.status, 'finished');
  assert.equal(updatedRoom.game.result.winnerId, bob.playerId);
  assert.deepEqual(updatedRoom.game.bombs, []);

  await delay(bombDelay + 100);
  assert.deepEqual(explosions, []);

  const { game } = getRoomInfo(room.code);

  assert.deepEqual(game.bombs, []);
  assert.equal(game.tiles[1][3], tileTypes.CRATE);
  assert.equal(game.tiles[3][1], tileTypes.CRATE);
});

test('broadcasts the winner and resets all members for a fresh match', {
  timeout: 10000,
}, async (t) => {
  const { url } = await startTestServer(t);
  const {
    alice, bob, first, second, room,
  } = await startConnectedMatch(t, url);
  const recipients = [first, second];
  const order = [];
  ['bomb:exploded', 'player:eliminated', 'room:update', 'game:finished']
    .forEach((event) => second.on(event, () => order.push(event)));

  const eliminated = recipients.map((socket) => once(socket, 'player:eliminated'));
  const updates = recipients.map((socket) => once(socket, 'room:update'));
  const finished = recipients.map((socket) => once(socket, 'game:finished'));

  assert.equal((await first.timeout(3000).emitWithAck('bomb:place')).ok, true);

  const eliminations = await Promise.all(eliminated);
  eliminations.forEach(([event]) => assert.deepEqual(event, {
    roomCode: room.code,
    eliminatedPlayerIds: [alice.playerId],
  }));

  const snapshots = await Promise.all(updates);
  const results = await Promise.all(finished);
  const stored = getRoomInfo(room.code);
  [...snapshots, ...results].forEach(([snapshot]) => assert.deepEqual(snapshot, stored));
  assert.deepEqual(order, [
    'bomb:exploded', 'player:eliminated', 'room:update', 'game:finished',
  ]);
  assert.equal(stored.status, 'finished');
  assert.deepEqual(stored.game.result, {
    type: 'winner', winnerId: bob.playerId, winnerNickname: 'Bob',
  });
  assert.deepEqual(stored.game.players.map(({ alive }) => alive), [false, true]);

  // An eliminated member can return the whole room to the lobby.
  const resetUpdates = recipients.map((socket) => once(socket, 'room:update'));
  assert.deepEqual(await first.timeout(3000).emitWithAck('game:reset'), { ok: true });
  const waitingRooms = await Promise.all(resetUpdates);
  const waiting = getRoomInfo(room.code);
  waitingRooms.forEach(([snapshot]) => assert.deepEqual(snapshot, waiting));
  assert.equal(waiting.status, 'waiting');
  assert.equal('game' in waiting, false);
  assert.equal(waiting.players.length, 2);
  assert.ok(waiting.players.every(({ ready }) => !ready));
  assert.ok(recipients.every((socket) => socket.connected));

  await updateReadyAndWait(first, true, recipients);
  await updateReadyAndWait(second, true, recipients);
  const restarted = recipients.map((socket) => once(socket, 'game:started'));
  assert.deepEqual(await second.timeout(3000).emitWithAck('game:start'), { ok: true });
  const next = getRoomInfo(room.code);
  (await Promise.all(restarted)).forEach(([snapshot]) => assert.deepEqual(snapshot, next));
  assert.equal(next.status, 'playing');
  assert.equal(next.game.result, null);
  assert.deepEqual(next.game.tiles, createMapData());
  assert.deepEqual(next.game.bombs, []);
  assert.ok(next.game.players.every(({ alive }) => alive));
});

test('synchronizes nonterminal eliminations and preserves the final result after departure', {
  timeout: 10000,
}, async (t) => {
  const { url } = await startTestServer(t);
  const {
    alice, first, second, room, extraPlayers, extraSockets,
  } = await startConnectedMatch(t, url, ['Charlie']);
  const [charlie] = extraPlayers;
  const [third] = extraSockets;
  const recipients = [first, second, third];
  const finishes = [];
  first.on('game:finished', (snapshot) => finishes.push(snapshot));
  const eliminations = recipients.map((socket) => once(socket, 'player:eliminated'));
  const updates = recipients.map((socket) => once(socket, 'room:update'));

  assert.equal((await first.timeout(3000).emitWithAck('bomb:place')).ok, true);
  (await Promise.all(eliminations)).forEach(([event]) => assert.deepEqual(event, {
    roomCode: room.code,
    eliminatedPlayerIds: [alice.playerId],
  }));
  const active = getRoomInfo(room.code);
  (await Promise.all(updates)).forEach(([snapshot]) => assert.deepEqual(snapshot, active));
  assert.equal(active.status, 'playing');
  assert.equal(active.game.result, null);
  assert.equal(active.players.length, 3);
  assert.deepEqual(active.game.players.map(({ alive }) => alive), [false, true, true]);
  assert.deepEqual(await first.timeout(3000).emitWithAck('bomb:place'), {
    ok: false, error: 'Player is eliminated',
  });
  const movement = await first.timeout(3000).emitWithAck('player:move', {
    position: { x: -9.5, z: -10 }, rotationY: 0,
  });
  assert.equal(movement.ok, false);
  assert.equal(movement.error, 'Player is eliminated');
  assert.equal(finishes.length, 0);

  const finished = once(first, 'game:finished');
  second.disconnect();
  const [finalRoom] = await finished;
  assert.equal(finalRoom.status, 'finished');
  assert.equal(finalRoom.game.result.winnerId, charlie.playerId);

  const departed = once(first, 'room:update');
  assert.deepEqual(await third.timeout(3000).emitWithAck('room:leave'), { ok: true });
  const [remaining] = await departed;
  assert.deepEqual(remaining.game.result, finalRoom.game.result);
  // A later response ensures earlier broadcasts on this connection were processed.
  await first.timeout(3000).emitWithAck('bomb:place');
  assert.equal(finishes.length, 1);
});

test('rejects premature and payload-bearing reset requests', {
  timeout: 10000,
}, async (t) => {
  const { url } = await startTestServer(t);
  const { first } = await createConnectedPlayers(t, url);
  assert.deepEqual(await first.timeout(3000).emitWithAck('game:reset'), {
    ok: false, error: 'Game is not finished',
  });

  const active = await startConnectedMatch(t, url);
  assert.deepEqual(await active.first.timeout(3000).emitWithAck('game:reset'), {
    ok: false, error: 'Game is not finished',
  });
  assert.deepEqual(await active.first.timeout(3000).emitWithAck('game:reset', {
    roomCode: active.room.code,
  }), {
    ok: false, error: 'Game reset does not accept a payload',
  });
  assert.deepEqual(getRoomInfo(active.room.code), active.room);
});

// Move one world unit at a time, allowing the server to replenish movement credit.
const moveAlong = async (socket, positions) => {
  for (let index = 0; index < positions.length; index += 1) {
    const [x, z] = positions[index];
    // eslint-disable-next-line no-await-in-loop
    await delay(250);
    // eslint-disable-next-line no-await-in-loop
    const result = await socket.timeout(3000).emitWithAck('player:move', {
      position: { x, z }, rotationY: 0,
    });
    assert.equal(result.ok, true, result.error);
  }
};

test('broadcasts a draw when the final two players share an explosion', {
  timeout: 25000,
}, async (t) => {
  const { url } = await startTestServer(t);
  const {
    alice, bob, first, second, room,
  } = await startConnectedMatch(t, url);

  // Clear the crates blocking the top corridor, then escape around the corners.
  await Promise.all([
    moveAlong(first, [[-9, -10], [-8, -10]]),
    moveAlong(second, [[9, -10], [8, -10]]),
  ]);
  const cleared = new Promise((resolve) => {
    const events = [];
    const collect = (event) => {
      events.push(event);
      if (events.length === 2) {
        first.off('bomb:exploded', collect);
        resolve(events);
      }
    };
    first.on('bomb:exploded', collect);
  });
  const bombs = await Promise.all([first, second].map((socket) => (
    socket.timeout(3000).emitWithAck('bomb:place')
  )));
  assert.ok(bombs.every(({ ok }) => ok));
  await Promise.all([
    moveAlong(first, [[-9, -10], [-10, -10], [-10, -9], [-10, -8]]),
    moveAlong(second, [[9, -10], [10, -10], [10, -9], [10, -8]]),
  ]);
  await cleared;
  const active = getRoomInfo(room.code);
  assert.equal(active.status, 'playing');
  assert.ok(active.game.players.every(({ alive }) => alive));
  assert.equal(active.game.tiles[1][3], tileTypes.EMPTY);
  assert.equal(active.game.tiles[1][9], tileTypes.EMPTY);

  // Reach the same empty tile using only validated movement events.
  await Promise.all([
    moveAlong(first, [[-10, -9], [-10, -10], ...Array.from(
      { length: 10 }, (_, index) => [index - 9, -10],
    )]),
    moveAlong(second, [[10, -9], [10, -10], ...Array.from(
      { length: 10 }, (_, index) => [9 - index, -10],
    )]),
  ]);
  const recipients = [first, second];
  const eliminated = recipients.map((socket) => once(socket, 'player:eliminated'));
  const finished = recipients.map((socket) => once(socket, 'game:finished'));
  assert.equal((await first.timeout(3000).emitWithAck('bomb:place')).ok, true);

  (await Promise.all(eliminated)).forEach(([event]) => assert.deepEqual(event, {
    roomCode: room.code,
    eliminatedPlayerIds: [alice.playerId, bob.playerId],
  }));
  const stored = getRoomInfo(room.code);
  (await Promise.all(finished)).forEach(([snapshot]) => assert.deepEqual(snapshot, stored));
  assert.equal(stored.status, 'finished');
  assert.deepEqual(stored.game.result, {
    type: 'draw', winnerId: null, winnerNickname: null,
  });
  assert.ok(stored.game.players.every(({ alive }) => !alive));
});
