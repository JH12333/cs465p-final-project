import {
  BoxGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  SphereGeometry,
} from 'three';
import calculateExplosion from './calculateExplosion';
import { cellSize, getTile, gridToWorld, tileTypes, worldToGrid } from './mapData';

const bombRadius = 0.3;
const bombDelay = 3000;
const explosionRange = 2;
const explosionDuration = 500;
const explosionHeight = 2;

const createBombManager = (scene, gameMap) => {
  let activeBomb = null;

  const networkBombs = new Map();
  const explosionEffects = new Map();

  const explosionGroup = new Group();
  scene.add(explosionGroup);

  // Create shared bomb resources.
  const bombGeometry = new SphereGeometry(bombRadius, 16, 16);
  const bombMaterial = new MeshStandardMaterial({
    color: 0x222222,
    roughness: 0.6,
  });

  // Create shared explosion resources.
  const explosionGeometry = new BoxGeometry(cellSize * 0.9, explosionHeight, cellSize * 0.9);

  const explosionMaterial = new MeshBasicMaterial({
    color: 0xffaa00,
    transparent: true,
    opacity: 0.7,
    depthWrite: false,
  });

  const createBombMesh = (row, column) => {
    const { x, z } = gridToWorld(row, column);
    const mesh = new Mesh(bombGeometry, bombMaterial);

    mesh.position.set(x, bombRadius, z);
    scene.add(mesh);

    return mesh;
  };

  // Create a bomb from the authoritative game state.
  const addBomb = ({ id, row, column }) => {
    if (networkBombs.has(id)) {
      return;
    }

    networkBombs.set(id, createBombMesh(row, column));
  };

  const removeBomb = (id) => {
    const mesh = networkBombs.get(id);

    if (!mesh) {
      return;
    }

    scene.remove(mesh);
    networkBombs.delete(id);
  };

  // Synchronize the rendered bombs with the server snapshot.
  const syncBombs = (bombs) => {
    const bombIds = new Set(bombs.map(({ id }) => id));

    networkBombs.forEach((mesh, id) => {
      if (!bombIds.has(id)) {
        removeBomb(id);
      }
    });

    bombs.forEach(addBomb);
  };

  // Place a bomb at the center of the player's current tile.
  const placeBomb = (position) => {
    if (activeBomb !== null) {
      return false;
    }

    const { row, column } = worldToGrid(position.x, position.z);

    if (getTile(gameMap.tiles, row, column) !== tileTypes.EMPTY) {
      return false;
    }

    const mesh = createBombMesh(row, column);

    activeBomb = {
      row,
      column,
      mesh,
      detonateAt: performance.now() + bombDelay,
    };

    return true;
  };

  // Render each explosion with an independent lifetime.
  const showExplosion = (affectedTiles, time = performance.now(), id = Symbol('explosion')) => {
    const endsAt = time + explosionDuration;

    if (explosionEffects.has(id) || performance.now() >= endsAt) {
      return;
    }

    const group = new Group();

    affectedTiles.forEach(({ row, column }) => {
      const { x, z } = gridToWorld(row, column);
      const effect = new Mesh(explosionGeometry, explosionMaterial);

      effect.position.set(x, explosionHeight / 2, z);
      group.add(effect);
    });

    explosionGroup.add(group);

    explosionEffects.set(id, {
      group,
      endsAt,
    });
  };

  // Detonate the active bomb in local mode.
  const explode = (time) => {
    const { row, column, mesh } = activeBomb;

    scene.remove(mesh);
    activeBomb = null;

    const { affectedTiles, destroyedCrates } = calculateExplosion(
      gameMap.tiles,
      row,
      column,
      explosionRange,
    );

    destroyedCrates.forEach((crate) => {
      gameMap.destroyCrate(crate.row, crate.column);
    });

    showExplosion(affectedTiles, time);
  };

  const animateBomb = (mesh, time) => {
    const scale = 1 + Math.sin(time / 100) * 0.1;

    mesh.scale.setScalar(scale);
    mesh.position.y = bombRadius * scale;
  };

  return {
    placeBomb,
    syncBombs,
    showExplosion,

    update(time) {
      // Remove expired explosion effects.
      explosionEffects.forEach(({ group, endsAt }, id) => {
        if (time >= endsAt) {
          explosionGroup.remove(group);
          group.clear();
          explosionEffects.delete(id);
        }
      });

      // Animate server-controlled bombs.
      networkBombs.forEach((mesh) => {
        animateBomb(mesh, time);
      });

      if (activeBomb === null) {
        return;
      }

      if (time >= activeBomb.detonateAt) {
        explode(time);
        return;
      }

      animateBomb(activeBomb.mesh, time);
    },

    dispose() {
      if (activeBomb !== null) {
        scene.remove(activeBomb.mesh);
        activeBomb = null;
      }

      networkBombs.forEach((mesh) => {
        scene.remove(mesh);
      });

      networkBombs.clear();

      explosionEffects.forEach(({ group }) => {
        group.clear();
      });

      explosionEffects.clear();

      scene.remove(explosionGroup);
      explosionGroup.clear();

      bombGeometry.dispose();
      bombMaterial.dispose();

      explosionGeometry.dispose();
      explosionMaterial.dispose();
    },
  };
};

export default createBombManager;
