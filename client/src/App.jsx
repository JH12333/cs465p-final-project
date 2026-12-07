import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import MainMenu from './components/MainMenu';
import Lobby from './components/Lobby';
import GameOver from './components/GameOver';
import GameScene from './game/GameScene';
import { tileTypes } from './game/mapData';
import { createRoom, joinRoom } from './services/roomApi';
import createSocket from './services/socket';

const roomCodePattern = /^[0-9a-f]{6}$/i;
const actionTimeout = 5000;
const explosionDuration = 500;

const App = function App() {
  const socketRef = useRef(null);
  const [gameSocket, setGameSocket] = useState(null);
  const [session, setSession] = useState(null);
  const [room, setRoom] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isPlayingLocal, setIsPlayingLocal] = useState(false);
  const [isConnected, setIsConnected] = useState(false);
  const [isActionPending, setIsActionPending] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState('');
  const [error, setError] = useState('');

  // Clear the current room session and return to the main menu.
  const endSession = useCallback((message = '') => {
    socketRef.current = null;

    setGameSocket(null);
    setSession(null);
    setRoom(null);
    setIsConnected(false);
    setIsActionPending(false);
    setConnectionStatus('');
    setError(message);
  }, []);

  // Connect to the room and listen for server updates.
  useEffect(() => {
    if (!session) {
      return undefined;
    }

    const socket = createSocket(session);
    socketRef.current = socket;

    const handleConnect = () => {
      if (socketRef.current !== socket) {
        return;
      }

      setGameSocket(socket);
      setIsConnected(true);
      setConnectionStatus('Connected to server');
    };

    const handleDisconnect = () => {
      if (socketRef.current === socket) {
        endSession('Disconnected from server');
      }
    };

    const handleConnectError = (connectionError) => {
      if (socketRef.current === socket) {
        endSession(connectionError.message);
      }
    };

    const handleRoomUpdate = (updatedRoom) => {
      if (socketRef.current !== socket) {
        return;
      }

      if (updatedRoom.code !== session.roomCode) {
        return;
      }

      const isMember = updatedRoom.players.some(
        ({ id }) => id === session.playerId,
      );

      if (!isMember) {
        endSession('You are no longer in the room');
        return;
      }

      const now = performance.now();

      setRoom((currentRoom) => {
        if (
          updatedRoom.status !== 'playing'
          || !updatedRoom.game
          || currentRoom?.code !== updatedRoom.code
          || currentRoom.status !== 'playing'
        ) {
          return updatedRoom;
        }

        return {
          ...updatedRoom,
          game: {
            ...updatedRoom.game,
            explosions: (currentRoom.game?.explosions ?? []).filter(
              ({ receivedAt }) => now - receivedAt < explosionDuration,
            ),
          },
        };
      });
    };

    const handleGameStarted = (updatedRoom) => {
      handleRoomUpdate(updatedRoom);
    };

    const handleGameFinished = (updatedRoom) => {
      handleRoomUpdate(updatedRoom);
    };

    // Merge a single validated movement into the current game snapshot.
    const handlePlayerMoved = ({ roomCode, player }) => {
      if (socketRef.current !== socket || roomCode !== session.roomCode) {
        return;
      }

      setRoom((currentRoom) => {
        if (
          currentRoom?.code !== roomCode
          || currentRoom.status !== 'playing'
          || !currentRoom.game?.players.some(({ id }) => id === player.id)
        ) {
          return currentRoom;
        }

        return {
          ...currentRoom,
          game: {
            ...currentRoom.game,
            players: currentRoom.game.players.map((currentPlayer) => (
              currentPlayer.id === player.id ? player : currentPlayer
            )),
          },
        };
      });
    };

    // Apply authoritative player elimination updates.
    const handlePlayerEliminated = ({
      roomCode,
      eliminatedPlayerIds,
    }) => {
      if (socketRef.current !== socket || roomCode !== session.roomCode) {
        return;
      }

      setRoom((currentRoom) => {
        if (
          currentRoom?.code !== roomCode
          || currentRoom.status !== 'playing'
          || !currentRoom.game
        ) {
          return currentRoom;
        }

        return {
          ...currentRoom,
          game: {
            ...currentRoom.game,
            players: currentRoom.game.players.map((player) => (
              eliminatedPlayerIds.includes(player.id)
                ? { ...player, alive: false }
                : player
            )),
          },
        };
      });
    };

    // Merge an authoritative bomb into the current game snapshot.
    const handleBombPlaced = ({ roomCode, bomb }) => {
      if (socketRef.current !== socket || roomCode !== session.roomCode) {
        return;
      }

      setRoom((currentRoom) => {
        if (
          currentRoom?.code !== roomCode
          || currentRoom.status !== 'playing'
          || !currentRoom.game
        ) {
          return currentRoom;
        }

        const { bombs } = currentRoom.game;

        if (bombs.some(({ id }) => id === bomb.id)) {
          return currentRoom;
        }

        return {
          ...currentRoom,
          game: {
            ...currentRoom.game,
            bombs: [...bombs, bomb],
          },
        };
      });
    };

    // Apply the server's explosion and keep its temporary visual data.
    const handleBombExploded = ({
      roomCode,
      bombId,
      affectedTiles,
      destroyedCrates,
    }) => {
      if (socketRef.current !== socket || roomCode !== session.roomCode) {
        return;
      }

      const receivedAt = performance.now();

      setRoom((currentRoom) => {
        if (
          currentRoom?.code !== roomCode
          || currentRoom.status !== 'playing'
          || !currentRoom.game
        ) {
          return currentRoom;
        }

        const { game } = currentRoom;

        if (!game.bombs.some(({ id }) => id === bombId)) {
          return currentRoom;
        }

        const tiles = game.tiles.map((row) => [...row]);

        destroyedCrates.forEach(({ row, column }) => {
          tiles[row][column] = tileTypes.EMPTY;
        });

        const explosions = (game.explosions ?? []).filter(
          (explosion) => receivedAt - explosion.receivedAt < explosionDuration,
        );

        return {
          ...currentRoom,
          game: {
            ...game,
            tiles,
            bombs: game.bombs.filter(({ id }) => id !== bombId),
            explosions: [
              ...explosions,
              { bombId, affectedTiles, receivedAt },
            ],
          },
        };
      });
    };

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('connect_error', handleConnectError);
    socket.on('room:update', handleRoomUpdate);
    socket.on('game:started', handleGameStarted);
    socket.on('game:finished', handleGameFinished);
    socket.on('player:moved', handlePlayerMoved);
    socket.on('player:eliminated', handlePlayerEliminated);
    socket.on('bomb:placed', handleBombPlaced);
    socket.on('bomb:exploded', handleBombExploded);

    socket.connect();

    return () => {
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('connect_error', handleConnectError);
      socket.off('room:update', handleRoomUpdate);
      socket.off('game:started', handleGameStarted);
      socket.off('game:finished', handleGameFinished);
      socket.off('player:moved', handlePlayerMoved);
      socket.off('player:eliminated', handlePlayerEliminated);
      socket.off('bomb:placed', handleBombPlaced);
      socket.off('bomb:exploded', handleBombExploded);

      if (socketRef.current === socket) {
        socketRef.current = null;
      }

      socket.disconnect();
    };
  }, [session, endSession]);

  // Create or join a room using the existing REST APIs.
  const enterRoom = async (requestRoom) => {
    setIsLoading(true);
    setError('');

    try {
      const result = await requestRoom();

      setRoom(result.room);
      setIsConnected(false);
      setConnectionStatus('Connecting to server...');

      setSession({
        roomCode: result.room.code,
        playerId: result.playerId,
        sessionToken: result.sessionToken,
      });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsLoading(false);
    }
  };

  const validateNickname = (nickname) => {
    if (nickname.length === 0 || nickname.length > 20) {
      setError('Nickname must contain 1 to 20 characters');
      return false;
    }

    return true;
  };

  const handleCreateRoom = async (nickname) => {
    if (!validateNickname(nickname)) {
      return;
    }

    await enterRoom(() => createRoom(nickname));
  };

  const handleJoinRoom = async (roomCode, nickname) => {
    if (!validateNickname(nickname)) {
      return;
    }

    if (!roomCodePattern.test(roomCode)) {
      setError('Room code must contain 6 hexadecimal characters');
      return;
    }

    await enterRoom(() => joinRoom(roomCode, nickname));
  };

  // Send a room action and handle its acknowledgment.
  const sendRoomAction = (eventName, ...args) => {
    const socket = socketRef.current;

    if (!socket?.connected) {
      setError('Not connected to server');
      return;
    }

    if (isActionPending) {
      return;
    }

    setIsActionPending(true);
    setError('');

    socket.timeout(actionTimeout).emit(
      eventName,
      ...args,
      (requestError, response) => {
        if (socketRef.current !== socket) {
          return;
        }

        setIsActionPending(false);

        if (requestError) {
          setError('Server response timed out');
          return;
        }

        if (!response?.ok) {
          setError(response?.error || 'Room operation failed');
          return;
        }

        if (eventName === 'room:leave') {
          endSession();
        }
      },
    );
  };

  const handleReady = (ready) => {
    sendRoomAction('player:ready', ready);
  };

  const handleStartGame = () => {
    sendRoomAction('game:start');
  };

  const handleResetGame = () => {
    sendRoomAction('game:reset');
  };

  const handleLeaveRoom = () => {
    sendRoomAction('room:leave');
  };

  const isPlayingMultiplayer = Boolean(
    session
    && isConnected
    && gameSocket
    && room?.status === 'playing'
    && room.game?.players.some(({ id }) => id === session.playerId),
  );

  const isMatchFinished = Boolean(
    session
    && room?.status === 'finished'
    && room.game?.result,
  );

  if (isPlayingLocal || isPlayingMultiplayer) {
    return (
      <main>
        {isPlayingLocal ? (
          <GameScene key="local" />
        ) : (
          <GameScene
            key={room.code}
            game={room.game}
            socket={gameSocket}
            localPlayerId={session.playerId}
          />
        )}

        <div className="game-title">
          <h1>3D Bomberman</h1>

          <p>
            {isPlayingLocal
              ? 'Local Game Prototype'
              : `Room: ${room.code}`}
          </p>

          {error && (
            <p className="error-message" role="alert">
              {error}
            </p>
          )}
        </div>

        <button
          type="button"
          className="back-to-menu"
          disabled={!isPlayingLocal && (!isConnected || isActionPending)}
          onClick={isPlayingLocal
            ? () => setIsPlayingLocal(false)
            : handleLeaveRoom}
        >
          {isPlayingLocal ? 'Back to Menu' : 'Leave Game'}
        </button>
      </main>
    );
  }

  if (isMatchFinished) {
    return (
      <main>
        <GameOver
          result={room.game.result}
          playerId={session.playerId}
          isConnected={isConnected}
          isActionPending={isActionPending}
          error={error}
          onReturnToLobby={handleResetGame}
          onLeaveRoom={handleLeaveRoom}
        />
      </main>
    );
  }

  if (session && room) {
    return (
      <main>
        <Lobby
          room={room}
          playerId={session.playerId}
          isConnected={isConnected}
          isActionPending={isActionPending}
          connectionStatus={connectionStatus}
          error={error}
          onReady={handleReady}
          onStartGame={handleStartGame}
          onLeaveRoom={handleLeaveRoom}
        />
      </main>
    );
  }

  return (
    <main>
      <MainMenu
        onCreateRoom={handleCreateRoom}
        onJoinRoom={handleJoinRoom}
        onPlayLocal={() => setIsPlayingLocal(true)}
        isLoading={isLoading}
        error={error}
      />
    </main>
  );
};

export default App;
