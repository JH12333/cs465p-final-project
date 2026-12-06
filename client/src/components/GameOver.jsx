const GameOver = function GameOver({
  result,
  playerId,
  isConnected,
  isActionPending,
  error,
  onReturnToLobby,
  onLeaveRoom,
}) {
  const isDraw = result.type === 'draw';
  const isWinner = result.winnerId === playerId;

  const canUseRoomActions = isConnected && !isActionPending;

  const getResultTitle = () => {
    if (isDraw) {
      return 'Draw!';
    }

    if (isWinner) {
      return 'You Win!';
    }

    return 'You Lose!';
  };

  const getResultMessage = () => {
    if (isDraw) {
      return 'No players survived.';
    }

    if (isWinner) {
      return 'You are the last surviving player.';
    }

    return `Winner: ${result.winnerNickname}`;
  };

  return (
    <section className="menu-page">
      <div className="menu-card">
        <header className="menu-header">
          <h1>{getResultTitle()}</h1>
          <p>{getResultMessage()}</p>
        </header>

        <div className="lobby-actions">
          <button
            type="button"
            className="primary-button"
            disabled={!canUseRoomActions}
            onClick={onReturnToLobby}
          >
            Return to Lobby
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

        {isActionPending && (
          <p className="status-message" role="status">
            Processing request...
          </p>
        )}

        {error && (
          <p className="error-message" role="alert">
            {error}
          </p>
        )}
      </div>
    </section>
  );
};

export default GameOver;
