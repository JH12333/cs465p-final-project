import { Group, Quaternion, Vector3 } from 'three';
import createPlayerModel from './createPlayerModel';

const interpolationSpeed = 10;
const rotationAxis = new Vector3(0, 1, 0);

const createRemotePlayers = (scene) => {
  const players = new Map();
  const playerGroup = new Group();

  scene.add(playerGroup);

  // Create a remote player at its initial position.
  const addPlayer = (playerState) => {
    const { id, nickname, position, rotation, color } = playerState;

    const playerModel = createPlayerModel(nickname, color);

    const targetPosition = new Vector3(position.x, 0, position.z);

    const targetRotation = new Quaternion();

    targetRotation.setFromAxisAngle(rotationAxis, rotation);

    playerModel.model.position.copy(targetPosition);
    playerModel.model.quaternion.copy(targetRotation);

    playerGroup.add(playerModel.model);

    players.set(id, {
      playerModel,
      targetPosition,
      targetRotation,
    });
  };

  // Update the target position and rotation of an existing player.
  const updatePlayer = (playerState) => {
    const { id, position, rotation } = playerState;
    const player = players.get(id);

    if (!player) {
      addPlayer(playerState);
      return;
    }

    player.targetPosition.set(position.x, 0, position.z);
    player.targetRotation.setFromAxisAngle(rotationAxis, rotation);
  };

  // Remove a player and release its rendering resources.
  const removePlayer = (playerId) => {
    const player = players.get(playerId);

    if (!player) {
      return;
    }

    player.playerModel.dispose();
    players.delete(playerId);
  };

  // Synchronize the models with a complete player state snapshot.
  const setPlayers = (playerStates, localPlayerId) => {
    const activePlayerIds = new Set();

    playerStates.forEach((playerState) => {
      if (playerState.id === localPlayerId || playerState.alive === false) {
        return;
      }

      activePlayerIds.add(playerState.id);
      updatePlayer(playerState);
    });

    players.forEach((player, playerId) => {
      if (!activePlayerIds.has(playerId)) {
        removePlayer(playerId);
      }
    });
  };

  return {
    setPlayers,
    removePlayer,

    update(deltaTime) {
      const alpha = 1 - Math.exp(-interpolationSpeed * deltaTime);

      players.forEach((player) => {
        const { playerModel, targetPosition, targetRotation } = player;

        playerModel.model.position.lerp(targetPosition, alpha);
        playerModel.model.quaternion.slerp(targetRotation, alpha);
      });
    },

    dispose() {
      players.forEach(({ playerModel }) => {
        playerModel.dispose();
      });

      players.clear();

      scene.remove(playerGroup);
      playerGroup.clear();
    },
  };
};

export default createRemotePlayers;
