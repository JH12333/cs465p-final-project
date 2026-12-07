import { Vector2, Vector3 } from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';

const moveSpeed = 5;
const movementKeys = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD']);

const createPlayerControls = (camera, domElement, onLockChange, playerCollision, onPlaceBomb) => {
  const controls = new PointerLockControls(camera, domElement);
  const pressedKeys = new Set();
  const movement = new Vector2();
  const rightDirection = new Vector3();
  const forwardDirection = new Vector3();
  const displacement = new Vector3();

  let isEnabled = true;

  const handleKeyDown = (event) => {
    if (!isEnabled || !controls.isLocked) {
      return;
    }

    if (event.code === 'Space') {
      event.preventDefault();

      if (!event.repeat) {
        onPlaceBomb();
      }

      return;
    }

    if (!movementKeys.has(event.code)) {
      return;
    }

    event.preventDefault();
    pressedKeys.add(event.code);
  };

  const handleKeyUp = (event) => {
    if (!movementKeys.has(event.code)) {
      return;
    }

    if (isEnabled && controls.isLocked) {
      event.preventDefault();
    }

    pressedKeys.delete(event.code);
  };

  const handleCanvasClick = () => {
    if (isEnabled && !controls.isLocked) {
      controls.lock();
    }
  };

  const handleLock = () => {
    pressedKeys.clear();

    // Reject a pending pointer lock request after controls are disabled.
    if (!isEnabled) {
      controls.unlock();
      return;
    }

    onLockChange(true);
  };

  const handleUnlock = () => {
    // Prevent held keys from continuing movement after the mouse is released.
    pressedKeys.clear();
    onLockChange(false);
  };

  const handleWindowBlur = () => {
    // Keyup events may be missed when the browser loses focus.
    pressedKeys.clear();
  };

  domElement.addEventListener('click', handleCanvasClick);
  window.addEventListener('keydown', handleKeyDown);
  window.addEventListener('keyup', handleKeyUp);
  window.addEventListener('blur', handleWindowBlur);
  controls.addEventListener('lock', handleLock);
  controls.addEventListener('unlock', handleUnlock);

  return {
    update(deltaTime) {
      if (!isEnabled || !controls.isLocked) {
        return;
      }

      movement.set(
        Number(pressedKeys.has('KeyD')) - Number(pressedKeys.has('KeyA')),
        Number(pressedKeys.has('KeyW')) - Number(pressedKeys.has('KeyS')),
      );

      if (movement.lengthSq() === 0) {
        return;
      }

      // Normalize diagonal input to keep movement speed consistent.
      movement.normalize().multiplyScalar(moveSpeed * deltaTime);

      // Calculate movement directions on the XZ plane.
      camera.updateMatrix();

      rightDirection.setFromMatrixColumn(camera.matrix, 0);
      forwardDirection.crossVectors(camera.up, rightDirection);

      // Convert local movement into world-space displacement.
      displacement
        .copy(rightDirection)
        .multiplyScalar(movement.x)
        .addScaledVector(forwardDirection, movement.y);

      // Resolve movement against map obstacles.
      const nextPosition = playerCollision.move(camera.position, displacement.x, displacement.z);

      camera.position.set(nextPosition.x, camera.position.y, nextPosition.z);
    },

    setEnabled(enabled) {
      if (isEnabled === enabled) {
        return;
      }

      isEnabled = enabled;
      controls.enabled = enabled;

      if (!isEnabled) {
        pressedKeys.clear();

        if (domElement.ownerDocument.pointerLockElement === domElement) {
          controls.unlock();
        }

        onLockChange(false);
      }
    },

    dispose() {
      // Remove all listeners so remounting the scene does not duplicate input.
      domElement.removeEventListener('click', handleCanvasClick);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleWindowBlur);
      controls.removeEventListener('lock', handleLock);
      controls.removeEventListener('unlock', handleUnlock);

      isEnabled = false;
      controls.enabled = false;
      pressedKeys.clear();

      if (domElement.ownerDocument.pointerLockElement === domElement) {
        controls.unlock();
      }

      controls.dispose();
    },
  };
};

export default createPlayerControls;
