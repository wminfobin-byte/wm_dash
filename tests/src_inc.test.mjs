// node --test — 공용 원본 동기화: 바뀐 그룹만 받기 (srcSyncId / srcPlanGroups / srcRestorePlan)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const a = html.indexOf('// ==SRC-INC-BEGIN=='), b = html.indexOf('// ==SRC-INC-END==');
const ctx = {};
vm.createContext(ctx);
vm.runInContext(html.slice(a, b) + ';this.id=srcSyncId;this.plan=srcPlanGroups;this.rplan=srcRestorePlan;', ctx);
const J = x => JSON.parse(JSON.stringify(x));

const F = (type, name, t, n, extra) => Object.assign({ type, fileName: name, fileHash: name + '|1', uploadTime: t, n, pv: 1 }, extra || {});

test('id changes when upload time, rows or parser version differ', () => {
  const f = F('db', 'a.xlsx', 10, 5);
  assert.equal(ctx.id(f), ctx.id(F('db', 'a.xlsx', 10, 5)));
  assert.notEqual(ctx.id(f), ctx.id(F('db', 'a.xlsx', 11, 5)));
  assert.notEqual(ctx.id(f), ctx.id(F('db', 'a.xlsx', 10, 6)));
  assert.notEqual(ctx.id(f), ctx.id(Object.assign(F('db', 'a.xlsx', 10, 5), { pv: 2 })));
  assert.notEqual(ctx.id(F('call', 'c.csv', 1, 1, { rs: 'x' })), ctx.id(F('call', 'c.csv', 1, 1, { rs: 'y' })));
});

test('groups whose files are all local are skipped, others fetched', () => {
  const slices = [
    { key: 'src', seq: 0, ids: ['A', 'B'] },
    { key: 'src', seq: 1, ids: ['C'] },
    { key: 'src', seq: 2, ids: ['D', 'E'] },
    { key: 'cd', seq: 0 },
  ];
  const p = ctx.plan(slices, new Set(['A', 'B', 'D']));
  assert.ok(p);
  assert.deepEqual(J([...p.skip]), [0]);
  assert.deepEqual(J([...p.keep].sort()), ['A', 'B']);
});

test('no plan when any group lacks ids (old manifest)', () => {
  const p = ctx.plan([{ key: 'src', seq: 0, ids: ['A'] }, { key: 'src', seq: 1 }], new Set(['A']));
  assert.equal(p, null);
});

test('restore plan keeps local objects, adds new, deletes the rest', () => {
  const A = F('db', 'a', 1, 1), B = F('db', 'b', 1, 1), OLD = F('db', 'old', 1, 1);
  const idOf = f => f.fileName;
  const NEW = F('db', 'new', 2, 1);
  const r = ctx.rplan([A, B, OLD], new Set(['a', 'b']), [NEW], idOf, () => false, () => false);
  assert.ok(r.target.includes(A) && r.target.includes(B) && r.target.includes(NEW));
  assert.deepEqual(J(r.del.map(f => f.fileName)), ['old']);
  assert.deepEqual(J(r.add.map(f => f.fileName)), ['new']);
});

test('restore plan: local-only call file (loc) is kept and wins over remote copy', () => {
  const LOC = F('call', 'CTI_2026-12-01.csv', 5, 10, { loc: 1 });
  const REM = F('call', 'CTI_2026-12-01.csv', 3, 8);
  const keepOn = f => f.type === 'call' && !!f.loc;
  const r = ctx.rplan([LOC], new Set(), [REM], f => f.fileName + f.uploadTime, keepOn, () => false);
  assert.equal(r.target.length, 1); assert.equal(r.target[0], LOC);
  assert.equal(r.add.length, 0);
  assert.equal(r.del.length, 0);
});

test('restore plan drops misfiled files even if remote has them', () => {
  const BAD = F('contDaily', '당일계약_1.xlsx', 1, 1);
  const r = ctx.rplan([], new Set(), [BAD], f => f.fileName, () => false, f => /당일계약/.test(f.fileName));
  assert.equal(r.target.length, 0);
  assert.equal(r.add.length, 0);
});

test('restore plan removes a duplicate local copy of the same file', () => {
  const A1 = F('db', 'a', 1, 1), A2 = F('db', 'a', 1, 1);
  const r = ctx.rplan([A1, A2], new Set([ctx.id(A1)]), [], ctx.id, () => false, () => false);
  assert.equal(r.target.length, 1);
  assert.equal(r.del.length, 1);
});
