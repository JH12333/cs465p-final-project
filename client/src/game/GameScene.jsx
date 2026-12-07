import { useEffect, useRef, useState } from 'react';
import {
  AmbientLight,
  Color,
  DirectionalLight,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
} from 'three';
import createBombManager from './createBombManager';
import createBombSync from './createBombSync';
import createGameMap from './createGameMap';
import createPlayerCollision from './createPlayerCollision';
import createPlayerControls from './createPlayerControls';
import createPlayerSync from './createPlayerSync';
import createRemotePlayers from './createRemotePlayers';
import {
  gridSize,
  gridToWorld,
  spawnPoints,
  tileTypes,
} from './mapData';

const emptyPlayerStates = [];
const playerColors = [0x397bd1, 0xdf6659, 0x65ad79, 0xdcb34b];

const GameScene = function GameScene({
  spawnPoint = spawnPoints[0],
  remotePlayerStates = emptyPlayerStates,
  localPlayerId = null,
  game = null,
  socket = null,
}) {
  const containerRef = useRef(null);
  const remotePlayersRef = useRef(null);
  const gameSystemsRef = useRef(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [initialGame] = useState(() => game);

  const { row: spawnRow, column: spawnColumn } = spawnPoint;
  const bombs = game?.bombs;
  const tiles = game?.tiles;
  const explosions = game?.explosions;

  const canPlay = !game || game.players.some(
    ({ id, alive }) => id === localPlayerId && alive === true,
  );

  useEffect(() => {
    const container = containerRef.current;

    // Create the scene
    const scene = new Scene();
    scene.background = new Color(0x87ceeb);

    // Create the perspective camera
    const camera = new PerspectiveCamera(
      75,
      container.clientWidth / container.clientHeight,
      0.1,
      1000,
    );

    // Use the server-assigned position and yaw in multiplayer mode.
    const localPlayer = initialGame?.players.find(({ id }) => id === localPlayerId);

    if (localPlayer) {
      const { position, rotationY } = localPlayer;
      camera.position.set(position.x, 1.7, position.z);
      camera.rotation.set(0, rotationY, 0, 'YXZ');
    } else {
      const { x, z } = gridToWorld(spawnRow, spawnColumn);
      const facingDirection = spawnColumn < gridSize / 2 ? 1 : -1;
      camera.position.set(x, 1.7, z);
      camera.lookAt(x + facingDirection, 1.7, z);
    }

    // Create the WebGL renderer
    const renderer = new WebGLRenderer({
      antialias: true,
    });

    renderer.setSize(container.clientWidth, container.clientHeight);

    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

    container.appendChild(renderer.domElement);

    // Create the grid-based game map.
    const gameMap = createGameMap(scene, initialGame?.tiles);

    // Create collision detection using the current map data.
    const playerCollision = createPlayerCollision(gameMap.tiles);

    // Manage bomb rendering in both local and multiplayer modes.
    const bombManager = createBombManager(scene, gameMap);

    // Create the remote player rendering system.
    const remotePlayers = createRemotePlayers(scene);
    remotePlayersRef.current = remotePlayers;

    const playerSync = localPlayer && socket
      ? createPlayerSync(socket, camera)
      : null;

    const bombSync = playerSync
      ? createBombSync(socket, playerSync)
      : null;

    // Keep pointer lock and keyboard state separate from scene rendering.
    const playerControls = createPlayerControls(
      camera,
      renderer.domElement,
      setIsPlaying,
      playerCollision,
      () => {
        if (initialGame) {
          bombSync?.placeBomb();
        } else {
          bombManager.placeBomb(camera.position);
        }
      },
    );

    gameSystemsRef.current = {
      gameMap,
      bombManager,
      playerControls,
      playerSync,
      bombSync,
    };

    // Add ambient lighting
    const ambientLight = new AmbientLight(0xffffff, 1.2);

    scene.add(ambientLight);

    // Add directional lighting
    const sunlight = new DirectionalLight(0xffffff, 2);

    sunlight.position.set(5, 10, 5);

    scene.add(sunlight);

    // Handle container resizing
    const handleResize = () => {
      const { clientWidth, clientHeight } = container;

      if (clientWidth === 0 || clientHeight === 0) {
        return;
      }

      camera.aspect = clientWidth / clientHeight;
      camera.updateProjectionMatrix();

      renderer.setSize(clientWidth, clientHeight);
    };

    window.addEventListener('resize', handleResize);

    // Start the animation loop
    let animationId;
    let previousTime = null;

    const maxFrameGap = 0.25;

    const animate = (time) => {
      const deltaTime = previousTime === null ? 0 : (time - previousTime) / 1000;
      previousTime = time;

      // Skip unusually large gaps to prevent sudden movement.
      if (deltaTime <= maxFrameGap) {
        playerControls.update(deltaTime);
        remotePlayers.update(deltaTime);
      }

      playerSync?.update(time);
      bombManager.update(time);

      renderer.render(scene, camera);
      animationId = requestAnimationFrame(animate);
    };

    animationId = requestAnimationFrame(animate);

    // Clean up when the component unmounts
    return () => {
      cancelAnimationFrame(animationId);

      // Remove pointer lock and keyboard listeners before releasing the renderer.
      playerControls.dispose();

      bombSync?.dispose();
      playerSync?.dispose();

      window.removeEventListener('resize', handleResize);

      remotePlayersRef.current = null;
      remotePlayers.dispose();

      gameSystemsRef.current = null;

      bombManager.dispose();
      gameMap.dispose();

      renderer.dispose();

      container.removeChild(renderer.domElement);
    };
  }, [initialGame, localPlayerId, socket, spawnRow, spawnColumn]);

  // Enable input and network actions only for active players.
  useEffect(() => {
    const gameSystems = gameSystemsRef.current;

    if (!gameSystems) {
      return;
    }

    const { playerControls, playerSync, bombSync } = gameSystems;

    playerControls.setEnabled(canPlay);
    playerSync?.setEnabled(canPlay);
    bombSync?.setEnabled(canPlay);
  }, [canPlay, initialGame, localPlayerId, socket, spawnRow, spawnColumn]);

  // Update remote player models without recreating the game scene.
  useEffect(() => {
    // Adapt the server's rotationY field to the existing rendering interface.
    const playerStates = game ? game.players.map((player, index) => ({
      ...player,
      rotation: player.rotationY,
      color: playerColors[index % playerColors.length],
    })) : remotePlayerStates;

    remotePlayersRef.current?.setPlayers(playerStates, localPlayerId);
  }, [
    game,
    remotePlayerStates,
    localPlayerId,
    socket,
    spawnRow,
    spawnColumn,
  ]);

  // Synchronize server-authoritative bombs and map changes.
  useEffect(() => {
    const gameSystems = gameSystemsRef.current;

    if (!gameSystems || !tiles) {
      return;
    }

    const { gameMap, bombManager } = gameSystems;

    bombManager.syncBombs(bombs ?? []);

    // Remove crates destroyed on the server.
    tiles.forEach((row, rowIndex) => {
      row.forEach((tile, columnIndex) => {
        if (
          tile === tileTypes.EMPTY
          && gameMap.tiles[rowIndex][columnIndex] === tileTypes.CRATE
        ) {
          gameMap.destroyCrate(rowIndex, columnIndex);
        }
      });
    });

    // Render explosions using the server-calculated affected tiles.
    (explosions ?? []).forEach((explosion) => {
      bombManager.showExplosion(
        explosion.affectedTiles,
        explosion.receivedAt,
        explosion.bombId,
      );
    });
  }, [
    bombs,
    tiles,
    explosions,
    initialGame,
    localPlayerId,
    socket,
    spawnRow,
    spawnColumn,
  ]);

  return (
    <div
      ref={containerRef}
      className={`game-scene${isPlaying && canPlay ? ' is-playing' : ''}`}
    >
      {!canPlay && (
        <div className="controls-hint eliminated-overlay" role="status">
          <p>You Have Been Eliminated</p>
          <p>Waiting for the match to finish...</p>
        </div>
      )}

      {canPlay && !isPlaying && (
        <div className="controls-hint">
          <p>Click to play</p>
          <p>WASD: Move | Mouse: Look around | Esc: Unlock</p>
          <p>Space: Place bomb</p>
        </div>
      )}
    </div>
  );
};

export default GameScene;
