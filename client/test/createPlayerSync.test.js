import assert from 'node:assert/strict';
import test from 'node:test';
import createPlayerSync from '../src/game/createPlayerSync.js';

const createFixture = () => {
  const requests = [];
  const camera = {
    position: {
      x: -10,
      y: 1.7,
      z: -10,
      set(x, y, z) {
        Object.assign(this, { x, y, z });
      },
    },
    rotation: { y: 0 },
  };

  const socket = {
    connected: true,
    timeout(milliseconds) {
      return {
        emit(event, movement, acknowledge) {
          requests.push({ milliseconds, event, movement, acknowledge });
        },
      };
    },
  };

  return { camera, socket, requests, sync: createPlayerSync(socket, camera) };
};

test('does not send while stationary or disconnected', () => {
  const { camera, socket, requests, sync } = createFixture();
  sync.update(0);
  socket.connected = false;
  camera.position.x += 0.1;
  sync.update(50);
  assert.equal(requests.length, 0);
});

test('sends only changed movement and limits sends to 50 ms', () => {
  const { camera, requests, sync } = createFixture();
  camera.position.x += 0.1;
  sync.update(0);
  assert.equal(requests[0].event, 'player:move');
  assert.equal(requests[0].milliseconds, 1000);
  assert.deepEqual(requests[0].movement, {
    position: { x: -9.9, z: -10 },
    rotationY: 0,
  });
  requests[0].acknowledge(null, { ok: true });
  camera.position.z += 0.1;
  sync.update(49);
  assert.equal(requests.length, 1);
  sync.update(50);
  assert.equal(requests.length, 2);
  requests[1].acknowledge(null, { ok: true });
  sync.update(100);
  assert.equal(requests.length, 2);
});

test('sends rotation-only changes with normalized yaw', () => {
  const { camera, requests, sync } = createFixture();
  camera.rotation.y = (3 * Math.PI) / 2;
  sync.update(0);
  assert.ok(Math.abs(requests[0].movement.rotationY + Math.PI / 2) < 1e-9);
});

test('waits for acknowledgment and does not rewind on success', () => {
  const { camera, requests, sync } = createFixture();
  camera.position.x = -9.9;
  sync.update(0);
  camera.position.x = -9.8;
  sync.update(100);
  assert.equal(requests.length, 1);
  requests[0].acknowledge(null, {
    ok: true,
    player: { position: { x: -9.9, z: -10 }, rotationY: 0 },
  });
  assert.equal(camera.position.x, -9.8);
  sync.update(100);
  assert.equal(requests.length, 2);
});

test('corrects rejected positions while preserving current mouse look', () => {
  const { camera, requests, sync } = createFixture();
  camera.position.x = 1000;
  camera.rotation.y = 0.2;
  sync.update(0);
  requests[0].acknowledge(null, {
    ok: false,
    player: { position: { x: -10, z: -10 }, rotationY: 0 },
  });
  assert.equal(camera.position.x, -10);
  assert.equal(camera.position.y, 1.7);
  assert.equal(camera.position.z, -10);
  assert.equal(camera.rotation.y, 0.2);
  sync.update(50);
  assert.equal(requests.length, 2);
});

test('retries current movement after timeout or rejection without state', () => {
  const { camera, requests, sync } = createFixture();
  camera.position.x += 0.1;
  sync.update(0);
  requests[0].acknowledge(new Error('timeout'));
  sync.update(50);
  requests[1].acknowledge(null, { ok: false });
  sync.update(100);
  assert.equal(requests.length, 3);
});

test('ignores pending acknowledgments after disposal', () => {
  const { camera, requests, sync } = createFixture();
  camera.position.x = -9.9;
  sync.update(0);
  sync.dispose();
  requests[0].acknowledge(null, {
    ok: false,
    player: { position: { x: -10, z: -10 }, rotationY: 0 },
  });
  assert.equal(camera.position.x, -9.9);
  sync.update(100);
  assert.equal(requests.length, 1);
});

test('runs an action without sending unchanged movement', () => {
  const { requests, sync } = createFixture();
  let calls = 0;

  assert.equal(
    sync.syncBeforeAction(() => {
      calls += 1;
    }),
    true,
  );
  sync.update(0);
  sync.update(50);

  assert.equal(requests.length, 0);
  assert.equal(calls, 1);
});

test('waits for movement acknowledgment before running an action', () => {
  const { camera, requests, sync } = createFixture();
  let calls = 0;

  camera.position.x = -9.9;
  sync.syncBeforeAction(() => {
    calls += 1;
  });
  sync.update(0);

  assert.equal(requests.length, 1);
  assert.equal(calls, 0);

  requests[0].acknowledge(null, { ok: true });

  assert.equal(calls, 1);
});

test('preserves the requested position while waiting for earlier movement', () => {
  const { camera, requests, sync } = createFixture();
  let calls = 0;

  camera.position.x = -9.9;
  sync.update(0);

  camera.position.x = -9.8;
  sync.syncBeforeAction(() => {
    calls += 1;
  });

  camera.position.x = -9.7;
  sync.update(50);

  assert.equal(requests.length, 1);

  requests[0].acknowledge(null, { ok: true });

  sync.update(49);
  assert.equal(requests.length, 1);

  sync.update(50);
  assert.equal(requests.length, 2);
  assert.equal(requests[1].movement.position.x, -9.8);
  assert.equal(calls, 0);

  requests[1].acknowledge(null, { ok: true });

  assert.equal(calls, 1);

  sync.update(100);

  assert.equal(requests[2].movement.position.x, -9.7);
});

test('rejects duplicate queued actions', () => {
  const { camera, requests, sync } = createFixture();
  let calls = 0;

  camera.position.x = -9.9;

  assert.equal(
    sync.syncBeforeAction(() => {
      calls += 1;
    }),
    true,
  );

  sync.update(0);

  assert.equal(
    sync.syncBeforeAction(() => {
      calls += 1;
    }),
    false,
  );

  requests[0].acknowledge(null, { ok: true });

  assert.equal(calls, 1);
});

test('cancels queued actions when movement is rejected or times out', () => {
  const { camera, requests, sync } = createFixture();
  let calls = 0;

  camera.position.x = -9.9;
  sync.syncBeforeAction(() => {
    calls += 1;
  });
  sync.update(0);

  requests[0].acknowledge(null, { ok: false });

  sync.update(50);
  requests[1].acknowledge(null, { ok: true });

  assert.equal(calls, 0);

  camera.position.x = -9.8;
  sync.syncBeforeAction(() => {
    calls += 1;
  });
  sync.update(100);

  requests[2].acknowledge(new Error('timeout'));

  sync.update(150);
  requests[3].acknowledge(null, { ok: true });

  assert.equal(calls, 0);
});

test('cancels queued actions when disconnected or disposed', () => {
  const { camera, socket, requests, sync } = createFixture();
  let calls = 0;

  camera.position.x = -9.9;
  sync.syncBeforeAction(() => {
    calls += 1;
  });
  sync.update(0);

  socket.connected = false;
  sync.update(50);

  requests[0].acknowledge(null, { ok: true });

  assert.equal(calls, 0);
  assert.equal(
    sync.syncBeforeAction(() => {
      calls += 1;
    }),
    false,
  );

  socket.connected = true;
  sync.syncBeforeAction(() => {
    calls += 1;
  });
  sync.update(100);
  sync.dispose();

  requests[1].acknowledge(null, { ok: true });

  assert.equal(calls, 0);
  assert.equal(
    sync.syncBeforeAction(() => {
      calls += 1;
    }),
    false,
  );
});

test('stops movement and cancels queued actions when disabled', () => {
  const { camera, requests, sync } = createFixture();
  let calls = 0;

  camera.position.x = -9.9;
  sync.syncBeforeAction(() => {
    calls += 1;
  });

  sync.setEnabled(false);
  sync.update(0);

  assert.equal(requests.length, 0);
  assert.equal(calls, 0);
  assert.equal(
    sync.syncBeforeAction(() => {}),
    false,
  );

  sync.setEnabled(true);
  sync.update(50);
  requests[0].acknowledge(null, { ok: true });

  assert.equal(calls, 0);
});

test('does not run pending actions after disabling during movement', () => {
  const { camera, requests, sync } = createFixture();
  let calls = 0;

  camera.position.x = -9.9;
  sync.syncBeforeAction(() => {
    calls += 1;
  });
  sync.update(0);

  sync.setEnabled(false);
  requests[0].acknowledge(null, { ok: true });
  sync.update(50);

  assert.equal(requests.length, 1);
  assert.equal(calls, 0);
});

test('ignores position corrections while disabled', () => {
  const { camera, requests, sync } = createFixture();

  camera.position.x = -9.9;
  sync.update(0);
  sync.setEnabled(false);

  requests[0].acknowledge(null, {
    ok: false,
    player: { position: { x: -10, z: -10 }, rotationY: 0 },
  });

  assert.equal(camera.position.x, -9.9);
});

test('ignores stale acknowledgments after re-enabling synchronization', () => {
  const { camera, requests, sync } = createFixture();
  let calls = 0;

  camera.position.x = -9.9;
  sync.update(0);
  sync.setEnabled(false);
  sync.setEnabled(true);

  sync.syncBeforeAction(() => {
    calls += 1;
  });

  requests[0].acknowledge(null, {
    ok: false,
    player: { position: { x: -10, z: -10 }, rotationY: 0 },
  });

  assert.equal(camera.position.x, -9.9);

  sync.update(50);

  assert.equal(requests.length, 2);

  requests[1].acknowledge(null, { ok: true });

  assert.equal(calls, 1);
});
