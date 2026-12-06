import assert from 'node:assert/strict';
import test from 'node:test';
import createBombSync from '../src/game/createBombSync.js';

const createFixture = () => {
  const requests = [];
  let pendingAction = null;

  const socket = {
    connected: true,
    timeout(milliseconds) {
      return {
        emit(event, ...args) {
          requests.push({ milliseconds, event, args });
        },
      };
    },
  };

  const playerSync = {
    syncBeforeAction(action) {
      if (pendingAction) {
        return false;
      }

      pendingAction = action;
      return true;
    },
  };

  const confirmMovement = () => {
    const action = pendingAction;
    pendingAction = null;
    action?.();
  };

  const rejectMovement = () => {
    pendingAction = null;
  };

  return {
    socket,
    requests,
    confirmMovement,
    rejectMovement,
    sync: createBombSync(socket, playerSync),
  };
};

test('waits for movement synchronization and sends no payload', () => {
  const { requests, confirmMovement, sync } = createFixture();

  assert.equal(sync.placeBomb(), true);
  assert.equal(requests.length, 0);

  confirmMovement();

  assert.equal(requests.length, 1);
  assert.equal(requests[0].event, 'bomb:place');
  assert.equal(requests[0].milliseconds, 1000);
  assert.equal(requests[0].args.length, 1);
  assert.equal(typeof requests[0].args[0], 'function');
});

test('rejects duplicate queued and pending requests', () => {
  const { requests, confirmMovement, sync } = createFixture();

  assert.equal(sync.placeBomb(), true);
  assert.equal(sync.placeBomb(), false);

  confirmMovement();

  assert.equal(sync.placeBomb(), false);
  assert.equal(requests.length, 1);

  requests[0].args[0](null, { ok: true });

  assert.equal(sync.placeBomb(), true);
  confirmMovement();
  assert.equal(requests.length, 2);
});

test('allows another request after rejection or timeout', () => {
  const { requests, confirmMovement, sync } = createFixture();

  sync.placeBomb();
  confirmMovement();
  requests[0].args[0](null, { ok: false });

  assert.equal(sync.placeBomb(), true);
  confirmMovement();
  requests[1].args[0](new Error('timeout'));

  assert.equal(requests.length, 2);
  assert.equal(sync.placeBomb(), true);
  confirmMovement();
  assert.equal(requests.length, 3);
});

test('allows another action after movement synchronization fails', () => {
  const { requests, confirmMovement, rejectMovement, sync } = createFixture();

  sync.placeBomb();
  rejectMovement();

  assert.equal(requests.length, 0);
  assert.equal(sync.placeBomb(), true);
  confirmMovement();
  assert.equal(requests.length, 1);
});

test('does not send while disconnected', () => {
  const { socket, requests, confirmMovement, sync } = createFixture();

  socket.connected = false;
  assert.equal(sync.placeBomb(), false);

  socket.connected = true;
  sync.placeBomb();
  socket.connected = false;
  confirmMovement();

  assert.equal(requests.length, 0);
});

test('does not send a queued request after disposal', () => {
  const { requests, confirmMovement, sync } = createFixture();

  sync.placeBomb();
  sync.dispose();
  confirmMovement();

  assert.equal(requests.length, 0);
  assert.equal(sync.placeBomb(), false);
});

test('does not allow new requests after disposal and acknowledgment', () => {
  const { requests, confirmMovement, sync } = createFixture();

  sync.placeBomb();
  confirmMovement();
  sync.dispose();
  requests[0].args[0](null, { ok: true });

  assert.equal(sync.placeBomb(), false);
  assert.equal(requests.length, 1);
});

test('rejects bomb placement while disabled', () => {
  const { requests, confirmMovement, sync } = createFixture();

  sync.setEnabled(false);

  assert.equal(sync.placeBomb(), false);
  confirmMovement();
  assert.equal(requests.length, 0);
});

test('does not send queued bomb placement after disabling', () => {
  const { requests, confirmMovement, sync } = createFixture();

  assert.equal(sync.placeBomb(), true);
  sync.setEnabled(false);
  confirmMovement();

  assert.equal(requests.length, 0);
  assert.equal(sync.placeBomb(), false);
});

test('ignores stale queued actions after re-enabling', () => {
  const { requests, confirmMovement, sync } = createFixture();

  assert.equal(sync.placeBomb(), true);
  sync.setEnabled(false);
  sync.setEnabled(true);
  confirmMovement();

  assert.equal(requests.length, 0);
  assert.equal(sync.placeBomb(), true);
  confirmMovement();
  assert.equal(requests.length, 1);
});

test('keeps pending requests until acknowledgment after disabling', () => {
  const { requests, confirmMovement, sync } = createFixture();

  assert.equal(sync.placeBomb(), true);
  confirmMovement();
  sync.setEnabled(false);
  sync.setEnabled(true);

  assert.equal(sync.placeBomb(), false);
  assert.equal(requests.length, 1);

  requests[0].args[0](null, { ok: true });

  assert.equal(sync.placeBomb(), true);
  confirmMovement();
  assert.equal(requests.length, 2);
});

test('cannot re-enable disposed bomb synchronization', () => {
  const { requests, confirmMovement, sync } = createFixture();

  sync.setEnabled(false);
  sync.dispose();
  sync.setEnabled(true);

  assert.equal(sync.placeBomb(), false);
  confirmMovement();
  assert.equal(requests.length, 0);
});
