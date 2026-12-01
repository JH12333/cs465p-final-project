import { useState } from 'react';
import PlayerList from './PlayerList';

const minPlayers = 2;

const Lobby = function Lobby({
  room,
  playerId,
  isConnected,
  isActionPending,
  connectionStatus,
  error,
  onReady,
  onStartGame,
  onLeaveRoom,
}) {
  const [copyMessage, setCopyMessage] = useState('');

  const currentPlayer = room.players.find(
    ({ id }) => id === playerId,
  );

  const isReady = currentPlayer?.ready === true;
  const isWaiting = room.status === 'waiting';

  const hasEnoughPlayers = room.players.length >= minPlayers;

  const allPlayersReady = room.players.every(
    ({ ready }) => ready === true,
  );

  const canUseRoomActions = isConnected
    && !isActionPending
    && Boolean(currentPlayer);

  const canStartGame = canUseRoomActions
    && isWaiting
    && hasEnoughPlayers
    && allPlayersReady;

  const getLobbyMessage = () => {
    if (!isConnected) {
      return 'Connecting to server...';
    }

    if (isActionPending) {
      return 'Processing request...';
    }

    if (!hasEnoughPlayers) {
      return 'At least two players are required';
    }

    if (!allPlayersReady) {
      return 'Waiting for all players to be ready...';
    }

    return 'All players are ready';
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(room.code);
      setCopyMessage('Room code copied');
    } catch {
      setCopyMessage('Unable to copy room code');
    }
  };

  return (
    <section className="menu-page">
      <div className="menu-card lobby-card">
        <header className="menu-header">
          <h1>Multiplayer Lobby</h1>
          <p>Invite your friends to join the room</p>
        </header>

        <div className="room-code-panel">
          <div>
            <span className="room-code-label">Room Code</span>
            <strong className="room-code">{room.code}</strong>
          </div>

          <button
            type="button"
            className="copy-button"
            onClick={handleCopy}
          >
            Copy
          </button>
        </div>

        {copyMessage && (
          <p className="status-message" role="status">
            {copyMessage}
          </p>
        )}

        <PlayerList
          players={room.players}
          playerId={playerId}
        />

        <div className="lobby-actions">
          <button
            type="button"
            className="primary-button"
            disabled={!canUseRoomActions || !isWaiting}
            onClick={() => onReady(!isReady)}
          >
            {isReady ? 'Unready' : 'Ready'}
          </button>

          <button
            type="button"
            className="primary-button"
            disabled={!canStartGame}
            onClick={onStartGame}
          >
            Start Game
          </button>

          <button
            type="button"
            className="leave-button"
            disabled={!canUseRoomActions}
            onClick={onLeaveRoom}
          >
            Leave Room
          </button>
        </div>

        <p className="status-message" role="status">
          {getLobbyMessage()}
        </p>

        <p className="status-message">
          {connectionStatus}
        </p>

        {error && (
          <p className="error-message" role="alert">
            {error}
          </p>
        )}
      </div>
    </section>
  );
};

export default Lobby;
