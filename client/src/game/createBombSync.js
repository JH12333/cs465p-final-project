const acknowledgmentTimeout = 1000;

const createBombSync = (socket, playerSync) => {
  let isPending = false;
  let isDisposed = false;
  let isEnabled = true;
  let syncGeneration = 0;

  const placeBomb = () => {
    if (isDisposed || !isEnabled || !socket.connected || isPending) {
      return false;
    }

    const generation = syncGeneration;

    // Synchronize the player's position before requesting bomb placement.
    return playerSync.syncBeforeAction(() => {
      if (
        isDisposed
        || !isEnabled
        || generation !== syncGeneration
        || !socket.connected
        || isPending
      ) {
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

    setEnabled(enabled) {
      if (isDisposed || isEnabled === enabled) {
        return;
      }

      isEnabled = enabled;
      syncGeneration += 1;
    },

    dispose() {
      isDisposed = true;
    },
  };
};

export default createBombSync;
