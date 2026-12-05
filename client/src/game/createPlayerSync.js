const updateInterval = 50;
const acknowledgmentTimeout = 1000;

const createPlayerSync = (socket, camera) => {
  let lastSendTime = -Infinity;
  let isPending = false;
  let isDisposed = false;
  let pendingAction = null;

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

  const completeAction = (action) => {
    if (!action || pendingAction !== action) {
      return;
    }

    pendingAction = null;

    if (socket.connected) {
      action.run();
    }
  };

  const sendMovement = (time, movement, action) => {
    lastSendTime = time;
    lastSentMovement = movement;
    isPending = true;

    socket.timeout(acknowledgmentTimeout).emit('player:move', movement, (error, response) => {
      if (isDisposed) {
        return;
      }

      isPending = false;

      if (error || !response?.ok) {
        pendingAction = null;

        if (!error && response?.player) {
          correctPosition(response.player);
        } else {
          lastSentMovement = null;
        }

        return;
      }

      completeAction(action);
    });
  };

  return {
    update(time) {
      if (isDisposed) {
        return;
      }

      if (!socket.connected) {
        pendingAction = null;
        lastSentMovement = null;
        return;
      }

      if (isPending) {
        return;
      }

      const action = pendingAction;
      const movement = action ? action.movement : getMovement();

      if (!hasMovementChanged(movement)) {
        completeAction(action);
        return;
      }

      if (time - lastSendTime < updateInterval) {
        return;
      }

      sendMovement(time, movement, action);
    },

    // Capture the position at the time the player requests an action.
    syncBeforeAction(action) {
      if (isDisposed || !socket.connected || pendingAction) {
        return false;
      }

      pendingAction = {
        movement: getMovement(),
        run: action,
      };

      return true;
    },

    dispose() {
      isDisposed = true;
      pendingAction = null;
    },
  };
};

export default createPlayerSync;
