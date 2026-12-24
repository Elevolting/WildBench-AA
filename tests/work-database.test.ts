import assert from "node:assert/strict";
import { test } from "node:test";
import { connect, readSnapshot, readTransaction, writeTransaction } from "../src/backend/work-library/database";

test("a failed SQLite commit rolls back the whole operation and releases the connection", t => {
  const db = connect(":memory:", { readOnly: false });
  t.after(() => db.close());
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE revisions (version INTEGER PRIMARY KEY) STRICT;
    CREATE TABLE receipts (version INTEGER REFERENCES revisions(version) DEFERRABLE INITIALLY DEFERRED) STRICT`);
  const save = () => writeTransaction(db, () => {
    db.exec("INSERT INTO revisions VALUES (1); INSERT INTO receipts VALUES (2)");
    assert.equal(readSnapshot(db, () => db.prepare("SELECT version FROM revisions").get()?.version), 1);
  });
  assert.throws(save, /FOREIGN KEY constraint failed/);
  assert.equal(db.isTransaction, false);
  assert.equal(db.prepare("SELECT version FROM revisions").get(), undefined);
  assert.equal(db.prepare("SELECT version FROM receipts").get(), undefined);
  writeTransaction(db, () => db.exec("INSERT INTO revisions VALUES (2); INSERT INTO receipts VALUES (2)"));
  assert.equal(readTransaction(db, () => db.prepare("SELECT version FROM receipts").get()?.version), 2);
});

test("failed snapshot reads preserve the original error and leave transaction ownership with the caller", t => {
  const db = connect(":memory:", { readOnly: false });
  t.after(() => db.close());
  const error = new TypeError("Malformed receipt");
  const rejectReceipt = (): never => { throw error; };
  assert.throws(() => readTransaction(db, rejectReceipt), issue => issue === error);
  assert.equal(db.isTransaction, false);
  writeTransaction(db, () => {
    assert.throws(() => readSnapshot(db, rejectReceipt), issue => issue === error);
    assert.equal(db.isTransaction, true);
  });
  assert.equal(db.isTransaction, false);
});
