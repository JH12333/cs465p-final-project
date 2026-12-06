import { randomBytes, randomUUID } from 'node:crypto';
import { detonateGameBomb, placeGameBomb } from './bombStore.js';
import {
  createGameState,
  removeGamePlayer,
  serializeGameState,
  updateGamePlayer,
} from './gameStore.js';
import { determineMatchResult, eliminatePlayers } from './matchStore.js';

const rooms = new Map();
const minPlayersPerRoom = 2;
const maxPlayersPerRoom = 4;
const maxNicknameLength = 20;
const roomCodePattern = /^[0-9a-f]{6}$/i;

export class RoomError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'RoomError';
    this.status = status;
  }
}

const validateNickname = (nickname) => {
  if (typeof nickname !== 'string') {
    throw new RoomError('Nickname is required');
  }

  const trimmedNickname = nickname.trim();

  if (
    trimmedNickname.length === 0
    || trimmedNickname.length > maxNicknameLength
  ) {
    throw new RoomError('Nickname must contain 1 to 20 characters');
  }

  return trimmedNickname;
};

const generateRoomCode = () => {
  let code;

  do {
    code = randomBytes(3).toString('hex').toUpperCase();
  } while (rooms.has(code));

  return code;
};

const serializeRoom = ({
  code,
  status,
  players,
  game,
}) => ({
  code,
  status,
  players: players.map(({ id, nickname, ready }) => ({
    id,
    nickname,
    ready,
  })),
  ...(game ? { game: serializeGameState(game) } : {}),
});

const findRoom = (code) => {
  if (typeof code !== 'string' || !roomCodePattern.test(code)) {
    throw new RoomError('Invalid room code');
  }

  const room = rooms.get(code.toUpperCase());

  if (!room) {
    throw new RoomError('Room not found', 404);
  }

  return room;
};

const clearBombTimers = (room) => {
  room.bombTimers.forEach((timer) => clearTimeout(timer));
  room.bombTimers.clear();
};

const finishMatchIfNeeded = (room) => {
  if (room.status !== 'playing' || !room.game) {
    return;
  }

  const result = determineMatchResult(room.game);

  if (!result) {
    return;
  }

  room.game.result = result;
  room.status = 'finished';
  clearBombTimers(room);
  room.game.bombs.length = 0;
};

const scheduleBomb = (room, bomb, onExploded) => {
  const game = room.game;
  const { id, detonateAt } = bomb;

  const detonate = () => {
    if (
      rooms.get(room.code) !== room
      || room.game !== game
      || room.status !== 'playing'
    ) {
      return;
    }

    const now = Date.now();

    if (now < detonateAt) {
      room.bombTimers.set(id, setTimeout(detonate, detonateAt - now));
      return;
    }

    room.bombTimers.delete(id);

    const explosion = detonateGameBomb(game, id, now);

    if (explosion) {
      const eliminatedPlayerIds = eliminatePlayers(game, explosion.affectedTiles);
      finishMatchIfNeeded(room);

      onExploded?.(
        { roomCode: room.code, ...explosion },
        serializeRoom(room),
        eliminatedPlayerIds,
      );
    }
  };

  room.bombTimers.set(
    id,
    setTimeout(detonate, Math.max(0, detonateAt - Date.now())),
  );
};

const createPlayer = (nickname) => ({
  id: randomUUID(),
  nickname,
  sessionToken: randomBytes(32).toString('hex'),
  ready: false,
});

export const createRoom = (nickname) => {
  const name = validateNickname(nickname);
  const player = createPlayer(name);

  const room = {
    code: generateRoomCode(),
    status: 'waiting',
    players: [player],
    game: null,
    bombTimers: new Map(),
  };

  rooms.set(room.code, room);

  return {
    playerId: player.id,
    sessionToken: player.sessionToken,
    room: serializeRoom(room),
  };
};

export const getRoomInfo = (code) => serializeRoom(findRoom(code));

export const joinRoom = (code, nickname) => {
  const name = validateNickname(nickname);
  const room = findRoom(code);

  if (room.status !== 'waiting') {
    throw new RoomError('Room is not accepting new players', 409);
  }

  if (room.players.length >= maxPlayersPerRoom) {
    throw new RoomError('Room is full', 409);
  }

  const player = createPlayer(name);

  room.players.push(player);

  return {
    playerId: player.id,
    sessionToken: player.sessionToken,
    room: serializeRoom(room),
  };
};

export const leaveRoom = (code, playerId) => {
  const room = findRoom(code);

  const playerIndex = room.players.findIndex(
    ({ id }) => id === playerId,
  );

  if (playerIndex === -1) {
    throw new RoomError('Player not found', 404);
  }

  if (room.game) {
    removeGamePlayer(room.game, playerId);
  }

  room.players.splice(playerIndex, 1);

  if (room.players.length === 0) {
    clearBombTimers(room);
    rooms.delete(room.code);

    return null;
  }

  finishMatchIfNeeded(room);

  return serializeRoom(room);
};

export const setRoomStatus = (code, status) => {
  const room = findRoom(code);

  if (!['waiting', 'playing'].includes(status)) {
    throw new RoomError('Invalid room status');
  }

  if (status === 'waiting') {
    clearBombTimers(room);
    room.game = null;

    room.players.forEach((player) => {
      player.ready = false;
    });
  }

  room.status = status;

  return serializeRoom(room);
};

export const resetGame = (code, playerId) => {
  const room = findRoom(code);

  if (!room.players.some(({ id }) => id === playerId)) {
    throw new RoomError('Player not found', 404);
  }

  if (room.status !== 'finished') {
    throw new RoomError('Game is not finished', 409);
  }

  return setRoomStatus(room.code, 'waiting');
};

export const setPlayerReady = (code, playerId, ready) => {
  const room = findRoom(code);

  if (room.status !== 'waiting') {
    throw new RoomError('Room is not waiting', 409);
  }

  if (typeof ready !== 'boolean') {
    throw new RoomError('Ready status must be a boolean');
  }

  const player = room.players.find(
    ({ id }) => id === playerId,
  );

  if (!player) {
    throw new RoomError('Player not found', 404);
  }

  player.ready = ready;

  return serializeRoom(room);
};

export const startGame = (
  code,
  playerId,
  connectedPlayerIds,
) => {
  const room = findRoom(code);

  if (!room.players.some(({ id }) => id === playerId)) {
    throw new RoomError('Player not found', 404);
  }

  if (room.status !== 'waiting') {
    throw new RoomError('Room is not waiting', 409);
  }

  if (room.players.length < minPlayersPerRoom) {
    throw new RoomError('At least two players are required', 409);
  }

  if (!room.players.every(({ ready }) => ready)) {
    throw new RoomError('All players must be ready', 409);
  }

  if (
    !room.players.every(
      ({ id }) => connectedPlayerIds.includes(id),
    )
  ) {
    throw new RoomError('All players must be connected', 409);
  }

  room.game = createGameState(room.players);
  room.status = 'playing';

  return serializeRoom(room);
};

export const updatePlayerMovement = (
  code,
  playerId,
  movement,
) => {
  const room = findRoom(code);

  if (!room.players.some(({ id }) => id === playerId)) {
    throw new RoomError('Player not found', 404);
  }

  if (room.status !== 'playing' || !room.game) {
    throw new RoomError('Game is not active', 409);
  }

  return updateGamePlayer(
    room.game,
    playerId,
    movement,
  );
};

export const placePlayerBomb = (code, playerId, onExploded) => {
  const room = findRoom(code);

  if (!room.players.some(({ id }) => id === playerId)) {
    throw new RoomError('Player not found', 404);
  }

  if (room.status !== 'playing' || !room.game) {
    throw new RoomError('Game is not active', 409);
  }

  const result = placeGameBomb(room.game, playerId);

  if (result.ok) {
    scheduleBomb(room, result.bomb, onExploded);
  }

  return result;
};

export const authenticatePlayer = (
  code,
  playerId,
  sessionToken,
) => {
  const room = findRoom(code);

  const player = room.players.find(
    ({ id }) => id === playerId,
  );

  if (
    !player
    || typeof sessionToken !== 'string'
    || player.sessionToken !== sessionToken
  ) {
    throw new RoomError('Invalid room credentials', 401);
  }

  return {
    roomCode: room.code,
    playerId: player.id,
  };
};
