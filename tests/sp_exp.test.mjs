// node --test — 계열별성과 기대 계약률 (spExpDefaults / spExpRate)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
function grab(sig) {
  const a = html.indexOf(sig); assert.ok(a >= 0, sig + ' 없음');
  let i = html.indexOf('{', a), depth = 0;
  for (; i < html.length; i++) { const c = html[i]; if (c === '{') depth++; else if (c === '}' && --depth === 0) break; }
  return html.slice(a, i + 1);
}
const ctx = {}; vm.createContext(ctx);
vm.runInContext([grab('function spExpDefaults('), grab('function spExpRate(')].join('\n') + ';this.D=spExpDefaults;this.R=spExpRate;', ctx);
const T = ['뇌새김영어', '제2외국어', '톡이즈'];
const recs = (team, se, day, n) => Array.from({ length: n }, () => ({ team, se, day }));

test('defaults use the last 3 complete months before the latest month', () => {
  const db = [...recs('뇌새김영어', 0, '2026-08-10', 100), ...recs('뇌새김영어', 0, '2026-09-10', 100),
    ...recs('뇌새김영어', 0, '2026-10-10', 100), ...recs('뇌새김영어', 0, '2026-11-10', 100), ...recs('뇌새김영어', 0, '2026-12-03', 100)];
  const gross = [...recs('뇌새김영어', 0, '2026-08-11', 50), ...recs('뇌새김영어', 0, '2026-11-11', 30), ...recs('뇌새김영어', 0, '2026-12-04', 90)];
  const d = ctx.D(db, gross, [], '2026-12-07', 6, T);
  assert.equal(JSON.stringify(d.months), JSON.stringify(['2026-09', '2026-10', '2026-11']));   // 12월(진행 중)·8월(4개월 전) 제외
  assert.equal(d.rate.gross['뇌새김영어'][0], 30 / 300);
});
test('small cells fall back to all teams pooled for that series', () => {
  const db = [...recs('뇌새김영어', 1, '2026-11-01', 200), ...recs('톡이즈', 1, '2026-11-01', 10), ...recs('톡이즈', 2, '2026-11-01', 100)];
  const gross = [...recs('뇌새김영어', 1, '2026-11-02', 20), ...recs('톡이즈', 1, '2026-11-02', 4), ...recs('톡이즈', 2, '2026-11-02', 5)];
  const d = ctx.D(db, gross, [], '2026-12-07', 6, T);
  assert.equal(d.rate.gross['톡이즈'][1], 24 / 210);   // 톡이즈 1계열 DB 10건 < 30 → 3사업부 합산
  assert.equal(d.rate.gross['톡이즈'][2], 5 / 100);
  assert.ok(d.small.gross['톡이즈'][1]);
});
test('series with no sample anywhere falls back to the team overall rate', () => {
  const db = [...recs('톡이즈', 2, '2026-11-01', 100), ...recs('톡이즈', 6, '2026-11-01', 5)];
  const gross = recs('톡이즈', 2, '2026-11-02', 10);
  const d = ctx.D(db, gross, [], '2026-12-07', 7, T);
  assert.equal(d.rate.gross['톡이즈'][6], 10 / 105);
});
test('override wins over default, per version and basis', () => {
  const def = { rate: { gross: { '톡이즈': [0.1, 0.2] }, net: { '톡이즈': [0.05, 0.1] } } };
  const ovr = { ml: { gross: { '톡이즈': { 1: 0.3 } } } };
  assert.equal(ctx.R(def, ovr, 'ml', 'gross', '톡이즈', 1), 0.3);
  assert.equal(ctx.R(def, ovr, 'c', 'gross', '톡이즈', 1), 0.2);
  assert.equal(ctx.R(def, ovr, 'ml', 'net', '톡이즈', 1), 0.1);
  assert.equal(ctx.R(def, ovr, 'ml', 'gross', '없는팀', 1), 0);
});
