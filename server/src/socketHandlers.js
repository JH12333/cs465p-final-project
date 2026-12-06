import {
  authenticatePlayer,
  getRoomInfo,
  leaveRoom,
  placePlayerBomb,
  resetGame,
  RoomError,
  setPlayerReady,
  startGame,
  updatePlayerMovement,
} from './roomStore.js';

const sendAcknowledgment = (acknowledge, response) => {
  if (typeof acknowledge === 'function') {
    acknowledge(response);
  }
};

const handleRoomError = (error, acknowledge) => {
  if (error instanceof RoomError) {
    sendAcknowledgment(acknowledge, {
      ok: false,
      error: error.message,
    });

    return;
  }

  process.stderr.write(`${error.stack ?? error}\n`);

  sendAcknowledgment(acknowledge, {
    ok: false,
    error: 'Internal server error',
  });
};

const registerSocketHandlers = (io) => {
  const playerSockets = new Map();

  const broadcastRoom = (room) => {
    if (room) {
      io.to(`room:${room.code}`).emit('room:update', room);
    }
  };

  const broadcastMatchFinished = (room) => {
    if (room?.status === 'finished') {
      io.to(`room:${room.code}`).emit('game:finished', room);
    }
  };

  const broadcastDeparture = (room, wasPlaying) => {
    broadcastRoom(room);

    if (wasPlaying) {
      broadcastMatchFinished(room);
    }
  };

  const broadcastExplosion = (explosion, updatedRoom, eliminatedPlayerIds) => {
    const target = io.to(`room:${explosion.roomCode}`);

    target.emit('bomb:exploded', explosion);

    if (eliminatedPlayerIds.length > 0) {
      target.emit('player:eliminated', {
        roomCode: explosion.roomCode,
        eliminatedPlayerIds,
      });
    }

    if (eliminatedPlayerIds.length > 0 || updatedRoom.status === 'finished') {
      broadcastRoom(updatedRoom);
    }

    broadcastMatchFinished(updatedRoom);
  };

  io.use((socket, next) => {
    const {
      roomCode,
      playerId,
      sessionToken,
    } = socket.handshake.auth ?? {};

    try {
      const player = authenticatePlayer(
        roomCode,
        playerId,
        sessionToken,
      );

      Object.assign(socket.data, {
        roomCode: player.roomCode,
        playerId: player.playerId,
      });

      return next();
    } catch {
      return next(new Error('Invalid room credentials'));
    }
  });

  io.on('connection', (socket) => {
    const { roomCode, playerId } = socket.data;

    let room;

    try {
      room = getRoomInfo(roomCode);
    } catch (error) {
      if (!(error instanceof RoomError)) {
        throw error;
      }

      socket.disconnect();
      return;
    }

    if (!room.players.some(({ id }) => id === playerId)) {
      socket.disconnect();
      return;
    }

    const sockets = playerSockets.get(playerId) ?? new Set();

    sockets.add(socket);
    playerSockets.set(playerId, sockets);

    socket.join(`room:${roomCode}`);
    socket.emit('room:update', room);

    process.stdout.write(
      `Player ${playerId} connected to room ${roomCode}\n`,
    );

    socket.on('player:ready', (ready, acknowledge) => {
      const callback = typeof ready === 'function'
        ? ready
        : acknowledge;

      try {
        const updatedRoom = setPlayerReady(
          roomCode,
          playerId,
          ready,
        );

        broadcastRoom(updatedRoom);

        sendAcknowledgment(callback, {
          ok: true,
        });
      } catch (error) {
        handleRoomError(error, callback);
      }
    });

    socket.on('game:start', (acknowledge) => {
      try {
        const connectedPlayerIds = Array.from(
          playerSockets.keys(),
        );

        const updatedRoom = startGame(
          roomCode,
          playerId,
          connectedPlayerIds,
        );

        broadcastRoom(updatedRoom);

        io.to(`room:${roomCode}`).emit(
          'game:started',
          updatedRoom,
        );

        sendAcknowledgment(acknowledge, {
          ok: true,
        });
      } catch (error) {
        handleRoomError(error, acknowledge);
      }
    });

    socket.on('player:move', (movement, acknowledge) => {
      const callback = typeof movement === 'function'
        ? movement
        : acknowledge;

      try {
        const result = updatePlayerMovement(
          roomCode,
          playerId,
          movement,
        );

        if (!result.ok) {
          sendAcknowledgment(callback, result);
          return;
        }

        io.to(`room:${roomCode}`).emit('player:moved', {
          roomCode,
          player: result.player,
        });

        sendAcknowledgment(callback, result);
      } catch (error) {
        handleRoomError(error, callback);
      }
    });

    socket.on('bomb:place', (...args) => {
      const acknowledge = args[args.length - 1];
      const payloadCount = typeof acknowledge === 'function'
        ? args.length - 1
        : args.length;

      if (payloadCount !== 0) {
        sendAcknowledgment(acknowledge, {
          ok: false,
          error: 'Bomb placement does not accept a payload',
        });
        return;
      }

      try {
        const result = placePlayerBomb(roomCode, playerId, broadcastExplosion);

        if (!result.ok) {
          sendAcknowledgment(acknowledge, result);
          return;
        }

        io.to(`room:${roomCode}`).emit('bomb:placed', {
          roomCode,
          bomb: result.bomb,
        });

        sendAcknowledgment(acknowledge, result);
      } catch (error) {
        handleRoomError(error, acknowledge);
      }
    });

    socket.on('game:reset', (...args) => {
      const acknowledge = args[args.length - 1];
      const payloadCount = typeof acknowledge === 'function'
        ? args.length - 1
        : args.length;

      if (payloadCount !== 0) {
        sendAcknowledgment(acknowledge, {
          ok: false,
          error: 'Game reset does not accept a payload',
        });
        return;
      }

      try {
        const updatedRoom = resetGame(roomCode, playerId);

        broadcastRoom(updatedRoom);
        sendAcknowledgment(acknowledge, { ok: true });
      } catch (error) {
        handleRoomError(error, acknowledge);
      }
    });

    socket.on('room:leave', (acknowledge) => {
      const activeSockets = playerSockets.get(playerId);

      if (!activeSockets?.has(socket)) {
        if (typeof acknowledge === 'function') {
          acknowledge({
            ok: false,
            error: 'Player is not in the room',
          });
        }

        return;
      }

      const wasPlaying = getRoomInfo(roomCode).status === 'playing';
      const updatedRoom = leaveRoom(roomCode, playerId);

      playerSockets.delete(playerId);

      if (typeof acknowledge === 'function') {
        acknowledge({ ok: true });
      }

      activeSockets.forEach((activeSocket) => {
        activeSocket.disconnect();
      });

      broadcastDeparture(updatedRoom, wasPlaying);
    });

    socket.on('disconnect', (reason) => {
      process.stdout.write(
        `Player ${playerId} disconnected: ${reason}\n`,
      );

      const activeSockets = playerSockets.get(playerId);

      if (
        !activeSockets
        || !activeSockets.delete(socket)
        || activeSockets.size > 0
      ) {
        return;
      }

      playerSockets.delete(playerId);

      const wasPlaying = getRoomInfo(roomCode).status === 'playing';
      const updatedRoom = leaveRoom(roomCode, playerId);

      broadcastDeparture(updatedRoom, wasPlaying);
    });
  });
};

export default registerSocketHandlers;
