// The single-connection wrapper: transactions must never interleave.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { dist, scratchDir } = require('../helpers');
const { db } = require(dist('db/database'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const count = async () => (await db.get('SELECT COUNT(*) n FROM t')).n;

test.before(async () => {
  await db.open(path.join(scratchDir('db'), 'test.db'));
  await db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, label TEXT NOT NULL)');
});
test.after(() => db.close());
test.beforeEach(() => db.exec('DELETE FROM t'));

test('insertMany splits big inserts into chunks', async () => {
  const rows = Array.from({ length: 1234 }, (_, i) => [i + 1, `row ${i}`]);
  assert.equal(await db.insertMany('t', ['id', 'label'], rows), 1234);
  assert.equal(await count(), 1234);
});

test('a failing transaction leaves nothing behind', async () => {
  await assert.rejects(
    db.tx(async () => {
      await db.run(`INSERT INTO t (id, label) VALUES (1, 'a')`);
      throw new Error('boom');
    }),
    /boom/
  );
  assert.equal(await count(), 0);
});

test('nested transactions join the outer one', async () => {
  await db.tx(async () => {
    await db.run(`INSERT INTO t (id, label) VALUES (1, 'outer')`);
    await db.tx(() => db.run(`INSERT INTO t (id, label) VALUES (2, 'inner')`));
  });
  assert.equal(await count(), 2);
});

test('other callers wait for a running transaction', async () => {
  const slow = db.tx(async () => {
    await db.run(`INSERT INTO t (id, label) VALUES (1, 'first')`);
    await sleep(40);
    await db.run(`INSERT INTO t (id, label) VALUES (2, 'second')`);
  });
  await sleep(5);
  // Issued mid-transaction: must see both rows or neither, never one.
  const seen = await count();
  await slow;
  assert.equal(seen, 2);
});

test("a rollback never swallows another caller's rows", async () => {
  const failing = db.tx(async () => {
    await db.run(`INSERT INTO t (id, label) VALUES (1, 'doomed')`);
    await sleep(30);
    throw new Error('rollback');
  });
  await sleep(5);
  const rows = Array.from({ length: 10 }, (_, i) => [100 + i, 'kept']);
  const insert = db.insertMany('t', ['id', 'label'], rows);
  await assert.rejects(failing, /rollback/);
  await insert;
  assert.equal(await count(), 10);
});

test('batch is all-or-nothing', async () => {
  await assert.rejects(
    db.batch(`INSERT INTO t (id, label) VALUES (?, ?)`, [
      [1, 'ok'],
      [2, 'ok'],
      [3, null], // NOT NULL violation
    ])
  );
  assert.equal(await count(), 0);
});
