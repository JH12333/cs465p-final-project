const updateInterval = 50;
const acknowledgmentTimeout = 1000;

const createPlayerSync = (socket, camera) => {
  let lastSendTime = -Infinity;
  let isPending = false;
  let isDisposed = false;

  // The multiplayer camera uses YXZ rotation order, like PointerLockControls.
  const getMovement = () => {
    const { x, z } = camera.position;
    const yaw = camera.rotation.y;

    return {
      position: { x, z },
      rotationY: Math.atan2(Math.sin(yaw), Math.cos(yaw)),
    };
  };

  let lastSentMovement = getMovement();

  const hasMovementChanged = (movement) => (
    !lastSentMovement
    || movement.position.x !== lastSentMovement.position.x
    || movement.position.z !== lastSentMovement.position.z
    || movement.rotationY !== lastSentMovement.rotationY
  );

  // Restore the authoritative position without interrupting mouse look.
  const correctPosition = (player) => {
    camera.position.set(player.position.x, camera.position.y, player.position.z);

    lastSentMovement = {
      position: { ...player.position },
      rotationY: player.rotationY,
    };
  };

  return {
    update(time) {
      if (isDisposed || !socket.connected || isPending || time - lastSendTime < updateInterval) {
        return;
      }

      const movement = getMovement();

      if (!hasMovementChanged(movement)) {
        return;
      }

      lastSendTime = time;
      lastSentMovement = movement;
      isPending = true;

      socket.timeout(acknowledgmentTimeout).emit(
        'player:move',
        movement,
        (error, response) => {
          if (isDisposed) {
            return;
          }

          isPending = false;

          if (error) {
            lastSentMovement = null;
            return;
          }

          if (!response?.ok) {
            if (response?.player) {
              correctPosition(response.player);
            } else {
              lastSentMovement = null;
            }
          }
        },
      );
    },

    dispose() {
      isDisposed = true;
    },
  };
};

export default createPlayerSync;
