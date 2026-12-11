// node --test — 공용 원본 동기화 열 인코딩 왕복 (srcEncCol/srcDecCol)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const a = html.indexOf('const SRC_TA='), b = html.indexOf('const SRC_META_KEYS=');
const ctx = { btoa: s => Buffer.from(s, 'binary').toString('base64'), atob: s => Buffer.from(s, 'base64').toString('binary') };
vm.createContext(ctx);
vm.runInContext(html.slice(a, b) + ';this.enc=srcEncCol;this.dec=srcDecCol;', ctx);

test('float32 column survives sync round trip', () => {
  // 시도내역 랜딩스코어(ls)가 Float32Array라 SRC_TA에 없으면 받는 PC 동기화 전체가 실패했다 (2026-12-08)
  const src = Float32Array.from([0.15, 0.02, 0]);
  const out = ctx.dec(JSON.parse(JSON.stringify(ctx.enc(src))));
  assert.equal(out.constructor.name, 'Float32Array');
  assert.deepEqual(Array.from(out), Array.from(src));
});
test('empty float32 column decodes', () => {
  assert.equal(ctx.dec(ctx.enc(new Float32Array(0))).length, 0);
});
