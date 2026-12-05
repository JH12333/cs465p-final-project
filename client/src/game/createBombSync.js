const acknowledgmentTimeout = 1000;

const createBombSync = (socket, playerSync) => {
  let isPending = false;
  let isDisposed = false;

  const placeBomb = () => {
    if (isDisposed || !socket.connected || isPending) {
      return false;
    }

    // Synchronize the player's position before requesting bomb placement.
    return playerSync.syncBeforeAction(() => {
      if (isDisposed || !socket.connected || isPending) {
        return;
      }

      isPending = true;

      socket.timeout(acknowledgmentTimeout).emit('bomb:place', () => {
        isPending = false;
      });
    });
  };

  return {
    placeBomb,

    dispose() {
      isDisposed = true;
    },
  };
};

export default createBombSync;
