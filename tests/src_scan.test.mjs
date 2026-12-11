// node --test — 공용폴더 스캔 타입 판별 (spDetectType / srcMisfiled)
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
const line = sig => { const a = html.indexOf(sig); assert.ok(a >= 0, sig + ' 없음'); return html.slice(a, html.indexOf('\n', a)); };
vm.runInContext([line('const SP_NOT_SOURCE='), grab('function spDetectType('), grab('function srcMisfiled(')].join('\n') + ';this.d=spDetectType;this.m=srcMisfiled;', ctx);

test('afternoon same-day contract folder is not daily contracts', () => {
  // '오후분배 당일계약' 폴더(13:58 중간본·톡이즈 신용보류)가 '계약' 보조 판별로 일마감에 섞였다 (2026-12-08)
  assert.equal(ctx.d('오후분배 당일계약', ''), null);
  assert.equal(ctx.d('오후분배 당일계약', '당일계약_261208.xlsx'), null);
  assert.equal(ctx.d('2026-12', '톡이즈_신용보류_261208.xlsx'), null);
});
test('real daily and cumulative files still detected', () => {
  assert.equal(ctx.d('1-5 신청자관리(일마감)', ''), 'contDaily');
  assert.equal(ctx.d('1-5 신청자관리(일마감)', '신청자관리_261207.xlsx'), 'contDaily');
  assert.equal(ctx.d('1-5 신청자관리(월간누적)', ''), 'contCum');
  assert.equal(ctx.d('1-2 고객관리 DB수', ''), 'db');
});
test('misfiled records are recognized for cleanup', () => {
  assert.equal(ctx.m({ type: 'contDaily', fileName: '당일계약_261208.xlsx' }), true);
  assert.equal(ctx.m({ type: 'contDaily', fileName: '톡이즈_신용보류_261203.xlsx' }), true);
  assert.equal(ctx.m({ type: 'contDaily', fileName: '신청자관리_261207.xlsx' }), false);
  assert.equal(ctx.m({ type: 'db', fileName: 'WM_고객관리_2026-12-07.xlsx' }), false);
});
