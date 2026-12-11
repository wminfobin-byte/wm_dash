// node --test — 피벗 취소 판정 = WM 취소율 탭 기준 (pvCdFull / pvDailyReturned)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
// 최상위 선언 하나를 중괄호 짝으로 잘라낸다
function grab(sig) {
  const a = html.indexOf(sig); assert.ok(a >= 0, sig + ' 없음');
  let i = html.indexOf('{', a), depth = 0;
  for (; i < html.length; i++) { const c = html[i]; if (c === '{') depth++; else if (c === '}' && --depth === 0) break; }
  return html.slice(a, i + 1);
}
const code = ['const CD_APP=' + grab('const CD_APP=').slice('const CD_APP='.length) + ';',
  grab('function str('), grab('function parseDate('), grab('function pvCdFull('), grab('function pvDailyReturned(')].join('\n');
const ctx = {}; vm.createContext(ctx);
vm.runInContext(code + ';this.pvCdFull=pvCdFull;this.pvDailyReturned=pvDailyReturned;', ctx);
const row = (k, rt) => { const r = []; r[3] = k; r[42] = rt || ''; return r; };

test('full-period files: later upload wins, return date becomes ISO', () => {
  const old = { uploadTime: 1, data: [[], row('A', '2026-11-20'), row('B')] };
  const neu = { uploadTime: 2, data: [[], row('A'), row('C', '2026-12-05 10:00:00')] };
  const f = ctx.pvCdFull([neu, old]);
  assert.deepEqual([...f.has].sort(), ['A', 'B', 'C']);
  assert.equal(f.rt.has('A'), false);            // 나중 파일에서 반품일이 비면 취소 아님 (취소율 탭과 같음)
  assert.equal(f.rt.get('C'), '2026-12-05');
});
test('daily contract returned in its latest daily row is excluded', () => {
  const d1 = { uploadTime: 1, rows: [{ k: 'A', rt: '' }, { k: 'B', rt: '2026-12-01' }] };
  const d2 = { uploadTime: 2, rows: [{ k: 'A', rt: '2026-12-02' }, { k: 'B', rt: '' }] };
  assert.deepEqual([...ctx.pvDailyReturned([d2, d1])], ['A']);
});
