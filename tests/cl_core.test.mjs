// node --test tests/cl_core.test.mjs — 콜 현황 계산 코어 (index.html CL-CORE 블록)
import test from 'node:test';
import assert from 'node:assert/strict';
import { CL } from './cl_harness.mjs';

const { clBare, clParseCsv, clRoster, clRosterFor, clCtiCols, clAttCols, clMatch, clActivity, clContractClass, clBizDays, clAddBiz, clRecall, clReason, clSyncKeep, clKeepOnRestore, clSubset, clCodiSig, clFileDay, clMergeRestore, srcDayNum, srcS, clActDays, clFileMaxDay } = CL;
const tok = p => (p ? '#' + p : '');
const plain = x => JSON.parse(JSON.stringify(x));   // vm 쪽 배열은 다른 realm이라 deepEqual(strict)이 거부
const norm = v => String(v == null ? '' : v).replace(/[^0-9]/g, '');

const CTI_H = ['번호', '아이디', '상담원명', '내선번호', '일자', '통화시작', '통화종료', '통화시간', '그룹', '대표번호', '수신자번호', '상태'];
const ctiRow = (name, day, t0, t1, dur, ph, st) => ['1', 'id', name, '1', day, t0, t1, dur, 'g', '02', ph, st];
const ATT_H = ['No', '통화일시', '센터', '코디', 'DB 분류', '내선', '발신번호', '고객명', '전화번호', '사업부', '상담결과', '유효콜', '통화시간', '콜간격', '랜딩스코어', '구매여부', '후처리 콜', '녹취파일명', 'STT'];
const attRow = (name, at, ph, { valid = 'N', buy = 'N', post = 'N', cls = '일반 / 당일', ls = '0.1', dur = '00:00:10' } = {}) =>
  ['1', at, '대전', name, cls, '1', '0212', '고객', ph, '뇌새김영어', '부재중', valid, dur, '', ls, buy, post, 'f.wav', '안녕하세요'];

test('clBare', () => assert.equal(clBare('(R_대전) 홍 길동'), '홍길동'));

test('clParseCsv quoted newline', () =>
  assert.deepEqual(plain(clParseCsv('﻿a,"b\n,c"\r\n1,2')), [['a', 'b\n,c'], ['1', '2']]));

test('clParseCsv escaped quote + trailing newline', () =>
  assert.deepEqual(plain(clParseCsv('a,"x""y"\r\n')), [['a', 'x"y']]));

const RH = ['담당', '그룹', '센터', '팀', '이름'];
test('roster excludes blank 담당 and 송내 10팀', () => {
  const r = clRoster([RH, ['뇌새김영어', 'A그룹', '대전', '5팀', '(R_대전)가'], ['', '', '대전', '5팀', '나'], ['톡이즈', '', '송내', '10팀', '(R_송내)다'], ['톡이즈', '', '송내', '8팀', '(R_송내)라']]);
  assert.deepEqual([...r.codi.keys()].sort(), ['가', '라']);
  assert.equal(r.codi.get('가').label, '(R_대전)가');
  assert.equal(r.codi.get('라').biz, '톡이즈');
  assert.equal(r.codi.get('가').center, '대전');
});

test('duplicate bare names flagged', () => {
  const r = clRoster([RH, ['뇌새김영어', '', '대전', '5팀', '(R_대전)가'], ['제2외국어', '', '당산', '1팀', '(R_당산)가']]);
  assert.deepEqual(plain(r.dup), ['가']);
  assert.equal(r.codi.has('가'), false);   // 한쪽에 몰지 않는다
});

test('roster fallback month', () => {
  const A = { a: 1 }, B = { b: 1 };
  const m = new Map([['202602', A], ['202605', B]]);
  assert.equal(clRosterFor(m, '202604'), A);
  assert.equal(clRosterFor(m, '202601'), A);
  assert.equal(clRosterFor(m, '202606'), B);
  assert.equal(clRosterFor(m, '202605'), B);
  assert.equal(clRosterFor(new Map(), '202605'), null);
});

test('cti cols', () => {
  const c = clCtiCols([['일자 : 검색조건'], CTI_H,
    ctiRow('(R_대전)가', '2026-12-07', '09:00:00', '09:01:40', '00:01:40', '010-1234-5678', 'Out 연결'),
    ctiRow('나', '2026-12-07', '09:05:00', '09:05:03', '00:00:00', '01011112222', 'Out 실패'),
    CTI_H,   // 다음 시트 머리글
    ctiRow('나', '2026-12-07', '23:59:50', '00:00:20', '00:00:30', '01011112222', 'Out 연결'),
  ], tok, norm);
  assert.equal(c.n, 3);
  assert.deepEqual([...c.cols.dur], [100, 0, 30]);
  assert.deepEqual([...c.cols.fl], [1, 0, 1]);
  assert.deepEqual([...c.cols.t0], [32400, 32700, 86390]);
  assert.equal(c.cols.t1[2], 86420);   // 자정을 넘긴 종료
  assert.equal(c.cols.day[0], srcDayNum('2026-12-07'));
  assert.equal(srcS(c.cols.ph, 0), '#01012345678');
  assert.equal(srcS(c.cols.name, 0), '(R_대전)가');
});

test('att cols drop pii', () => {
  const a = clAttCols([ATT_H, attRow('(R_대전)가', '2026-12-07 09:00:15', '01012345678', { valid: 'Y', buy: 'Y', ls: '0.12', dur: '00:03:05' }),
    attRow('가', '2026-12-07 10:00:00', '01012345678', { post: 'Y', ls: '' })], tok, norm);
  for (const k of ['stt', 'cust', 'file', 'from']) assert.ok(!(k in a.cols));
  assert.equal(JSON.stringify(a).includes('안녕하세요'), false);
  assert.equal(JSON.stringify(a).includes('f.wav'), false);
  assert.equal(JSON.stringify(a).includes('고객'), false);
  assert.equal(a.cols.fl[0] & 1, 1); assert.equal(a.cols.fl[0] & 2, 2); assert.equal(a.cols.fl[1], 4);
  assert.equal(a.cols.t0[0], 32415);
  assert.equal(a.cols.dur[0], 185);
  assert.ok(Math.abs(a.cols.ls[0] - 0.12) < 1e-6); assert.ok(Number.isNaN(a.cols.ls[1]));
  assert.equal(srcS(a.cols.cls, 0), '일반 / 당일');
  assert.equal(srcS(a.cols.ph, 0), '#01012345678');
});

test('match within 120s same codi same phone', () => {
  const cti = clCtiCols([CTI_H,
    ctiRow('(R_대전)가', '2026-12-07', '09:00:00', '09:00:10', '00:00:10', '01011112222', 'Out 연결'),
    ctiRow('가', '2026-12-07', '10:00:00', '10:00:10', '00:00:10', '01011112222', 'Out 연결'),
    ctiRow('나', '2026-12-07', '11:00:00', '11:00:10', '00:00:10', '01011112222', 'Out 연결'),
  ], tok, norm);
  const att = clAttCols([ATT_H,
    attRow('가', '2026-12-07 09:00:15', '01011112222'),
    attRow('가', '2026-12-07 10:02:10', '01011112222'),
    attRow('다', '2026-12-07 11:00:05', '01011112222'),
  ], tok, norm);
  assert.deepEqual([...clMatch(cti, att)], [0, -1, -1]);
});

test('match pairs each att once, nearest first', () => {
  const cti = clCtiCols([CTI_H,
    ctiRow('가', '2026-12-07', '09:00:00', '09:00:10', '00:00:10', '01011112222', 'Out 실패'),
    ctiRow('가', '2026-12-07', '09:00:40', '09:00:50', '00:00:10', '01011112222', 'Out 연결'),
  ], tok, norm);
  const att = clAttCols([ATT_H, attRow('가', '2026-12-07 09:00:42', '01011112222')], tok, norm);
  assert.deepEqual([...clMatch(cti, att)], [-1, 0]);
});

test('match across midnight', () => {
  const cti = clCtiCols([CTI_H, ctiRow('가', '2026-12-07', '23:59:30', '23:59:59', '00:00:29', '01011112222', 'Out 연결')], tok, norm);
  const att = clAttCols([ATT_H, attRow('가', '2026-12-08 00:00:20', '01011112222')], tok, norm);
  assert.deepEqual([...clMatch(cti, att)], [0]);
});

test('empty phone never matches', () => {
  const cti = clCtiCols([CTI_H, ctiRow('가', '2026-12-07', '09:00:00', '09:00:10', '00:00:10', '', 'Out 실패')], tok, norm);
  const att = clAttCols([ATT_H, attRow('가', '2026-12-07 09:00:05', '')], tok, norm);
  assert.deepEqual([...clMatch(cti, att)], [-1]);
});

// ── Task 4: 코디별 활동 ──
const D7 = srcDayNum('2026-12-07'), D8 = srcDayNum('2026-12-08');
const ROS = clRoster([RH, ['뇌새김영어', '', '대전', '5팀', '(R_대전)가'], ['톡이즈', '', '송내', '8팀', '(R_송내)나']]);
const dayOf = (ctiRows, attRows, day) => {
  const cti = ctiRows ? clCtiCols([CTI_H, ...ctiRows], tok, norm) : null;
  const att = attRows ? clAttCols([ATT_H, ...attRows], tok, norm) : null;
  return { day, cti, att, match: cti && att ? clMatch(cti, att) : (cti ? new Int32Array(cti.n).fill(-1) : null) };
};
const act = (days, extra = {}) => clActivity({ days, rosterFor: () => ROS, dbIdx: { byCodiDay: new Map() }, start: D7, end: D8, filter: {}, ...extra });
const c7 = (name, t0, t1, dur, ph, st = 'Out 연결') => ctiRow(name, '2026-12-07', t0, t1, dur, ph, st);

test('activity tiers', () => {
  const r = act([dayOf([c7('가', '09:00:00', '09:03:20', '00:03:20', '0101'), c7('가', '10:00:00', '10:05:20', '00:05:20', '0102'), c7('가', '11:00:00', '11:11:40', '00:11:40', '0103')], null, D7)]);
  const g = r.rows.find(x => x.codi === '가');
  assert.deepEqual([g.tries, g.m3, g.m5, g.m10], [3, 3, 2, 1]);
  assert.equal(g.talk, 200 + 320 + 700);
  assert.equal(g.hours[9] + g.hours[10] + g.hours[11], 3);
  assert.equal(g.label, '(R_대전)가'); assert.equal(g.biz, '뇌새김영어'); assert.equal(g.center, '대전');
  assert.equal(r.total.tries, 3);
});

test('valid from att only', () => {
  const r = act([dayOf(
    [c7('가', '09:00:00', '09:01:00', '00:01:00', '0101'), c7('가', '10:00:00', '10:02:00', '00:02:00', '0102')],
    [attRow('가', '2026-12-07 09:00:05', '0101', { valid: 'Y', buy: 'Y', cls: '재콜 / 이전' })], D7)]);
  const g = r.rows.find(x => x.codi === '가');
  assert.equal(g.valid, 1); assert.equal(g.outside, 1); assert.equal(g.conn, 2); assert.equal(g.buyCalls, 0);   // 시도내역 구매여부는 안 씀 (일마감 기준)
  assert.equal(g.byCls['재콜 / 이전'], 1); assert.equal(g.byCls['CMS 밖'], 1);
});

test('gap same day only', () => {
  const r = act([
    dayOf([c7('가', '09:00:00', '09:00:30', '00:00:30', '0101'), c7('가', '09:01:00', '09:01:10', '00:00:10', '0102')], null, D7),
    dayOf([ctiRow('가', '2026-12-08', '09:00:00', '09:00:10', '00:00:10', '0103', 'Out 연결')], null, D8)]);
  const g = r.rows.find(x => x.codi === '가');
  assert.equal(g.gapN, 1); assert.equal(g.gapSum, 30);
});

test('filters non-codi out', () => {
  const r = act([dayOf([c7('가', '09:00:00', '09:00:30', '00:00:30', '0101'), c7('외부인', '09:00:00', '09:00:30', '00:00:30', '0101'), c7('(R_송내)나', '09:00:00', '09:00:30', '00:00:30', '0109')], null, D7)]);
  assert.equal(r.total.tries, 2);
  assert.deepEqual(plain(r.rows.map(x => x.codi).sort()), ['가', '나']);
  const f = act([dayOf([c7('가', '09:00:00', '09:00:30', '00:00:30', '0101'), c7('나', '09:00:00', '09:00:30', '00:00:30', '0109')], null, D7)], { filter: { biz: new Set(['톡이즈']) } });
  assert.equal(f.total.tries, 1); assert.deepEqual(plain(f.rows.map(x => x.codi)), ['나']);
});

test('idle db', () => {
  const byCodiDay = new Map([['가', [{ d: D7, phones: ['#0101'] }, { d: D7, phones: ['#0102', '#0103'] }, { d: D7, phones: ['#0104'] }]]]);
  const r = act([dayOf([c7('가', '09:00:00', '09:00:30', '00:00:30', '0103')], null, D7)], { dbIdx: { byCodiDay } });
  assert.equal(r.rows.find(x => x.codi === '가').idle, 2);
  assert.equal(r.total.idle, 2);
});

test('call before distribution does not count as called', () => {
  const byCodiDay = new Map([['가', [{ d: D8, phones: ['#0101'] }]]]);
  const r = act([dayOf([c7('가', '09:00:00', '09:00:30', '00:00:30', '0101')], null, D7)], { dbIdx: { byCodiDay } });
  assert.equal(r.total.idle, 1);
});

test('missing cti day warns', () => {
  const r = act([dayOf(null, [attRow('가', '2026-12-08 09:00:05', '0101')], D8)]);
  assert.ok(r.warns.some(w => w.includes('12/08') && w.includes('CTI 없음')));
  assert.equal(r.total.tries, 0);
});

test('missing att day warns', () => {
  // CTI는 있는데 시도내역이 없으면 유효 0·CMS 밖 100%로 보인다 → 경고 (최종 리뷰 2026-12-07)
  const r = act([dayOf([c7('가', '09:00:00', '09:00:30', '00:00:30', '0101')], null, D7)]);
  assert.ok(r.warns.some(w => w.includes('12/07') && w.includes('시도내역 없음')));
  assert.equal(r.total.tries, 1);
});

test('daily breakdown per codi', () => {
  const r = act([dayOf([c7('가', '09:00:00', '09:03:20', '00:03:20', '0101')], null, D7),
    dayOf([ctiRow('가', '2026-12-08', '09:00:00', '09:00:10', '00:00:10', '0103', 'Out 실패')], null, D8)]);
  const g = r.rows.find(x => x.codi === '가');
  assert.equal(g.byDay.get(D7).tries, 1); assert.equal(g.byDay.get(D7).m3, 1); assert.equal(g.byDay.get(D8).tries, 1);
});

// ── Task 5: 계약 분류·영업일·재콜 ──
test('contract class', () => {
  assert.equal(clContractClass({ mgr: '(R_군자)x', ci: 0, cr: 0, d: 5, dd: 5 }), '군자');
  assert.equal(clContractClass({ mgr: 'a', ci: 1, cr: 1, d: 5, dd: 5 }), 'IN');
  assert.equal(clContractClass({ mgr: 'a', ci: 0, cr: 1, d: 5, dd: 5 }), '재콜 / 이전');
  assert.equal(clContractClass({ mgr: 'a', ci: 0, cr: 0, d: 5, dd: 5 }), '일반 / 당일');
  assert.equal(clContractClass({ mgr: 'a', ci: 0, cr: 0, d: 6, dd: 5 }), '일반 / 이전');
  assert.equal(clContractClass({ mgr: 'a', ci: 0, cr: 0, d: 6, dd: '' }), '일반 / 이전');
});

// 2026-12-05 = 토요일
const SAT = srcDayNum('2026-12-05'), FRI = SAT - 1, MON = SAT + 2, SUN = SAT + 1;
test('biz days include worked saturday', () => {
  const biz = clBizDays([MON, FRI, SAT, FRI, 0]);
  assert.deepEqual([...biz], [FRI, SAT, MON]);
  assert.equal(clAddBiz(biz, FRI, 1), SAT);
  assert.equal(clAddBiz(biz, FRI, 2), MON);
  assert.equal(clAddBiz(biz, SUN, 0), MON);          // 영업일 아니면 다음 영업일부터
  assert.equal(clAddBiz(biz, MON + 1, -2), SAT);     // 데이터 다음날(내일) − 2영업일
  assert.equal(clAddBiz(biz, MON, 5), 0);            // 데이터 밖 = 0
});

// 연속 영업일 D0..D0+20
const D0 = srcDayNum('2026-11-02');
const BIZ = clBizDays(Array.from({ length: 21 }, (_, i) => D0 + i));
const mkDb = rows => ({ k: rows.map(r => r.k), d: Int32Array.from(rows.map(r => r.d)), rcl: Uint8Array.from(rows.map(r => r.rcl)), codi: rows.map(r => r.codi || '가'), ph: rows.map(r => r.ph || ['#' + r.k]), se: Int8Array.from(rows.map(r => r.se ?? 1)) });
const codiBiz = c => (c === '가' ? '뇌새김영어' : c === '나' ? '톡이즈' : null);
const row6 = (out, biz, stage) => out.find(r => r.biz === biz && r.stage === stage);

test('recall occ vs cohort', () => {
  const db = mkDb(Array.from({ length: 10 }, (_, i) => ({ k: 'r' + i, d: D0, rcl: 1 })));
  const conts = new Map([['r0', { d: D0 + 1, cls: '재콜 / 이전' }], ['r1', { d: D0 + 7, cls: '재콜 / 이전' }]]);
  const base = { db, conts, callsByPh: new Map([['#r0', Int32Array.from([D0, D0 + 1, D0 + 6])]]), biz: BIZ, codiBiz, weeks: 4 };
  const occ = clRecall({ ...base, end: D0 + 3, mode: 'occ' });
  assert.equal(occ.length, 6);
  const o = row6(occ, '뇌새김영어', 1);
  assert.deepEqual([o.db, o.ct, o.calls], [10, 1, 2]);
  const unfinished = row6(clRecall({ ...base, end: D0 + 3, mode: 'cohort' }), '뇌새김영어', 1);
  assert.equal(unfinished.db, 0);
  const done = row6(clRecall({ ...base, end: D0 + 8, mode: 'cohort' }), '뇌새김영어', 1);
  assert.deepEqual([done.db, done.ct, done.calls], [10, 2, 3]);
  assert.equal(done.range[1], D0 + 3);   // 끝난 묶음 = end − 5영업일까지
});

test('compare uses 일반/이전 contracts of new DB only', () => {
  const db = mkDb([{ k: 'n1', d: D0, rcl: 0 }, { k: 'n2', d: D0, rcl: 0 }, { k: 'n3', d: D0, rcl: 0 }]);
  const conts = new Map([['n1', { d: D0, cls: '일반 / 당일' }], ['n2', { d: D0 + 2, cls: '일반 / 이전' }]]);
  const r = row6(clRecall({ db, conts, callsByPh: new Map([['#n2', Int32Array.from([D0, D0 + 2])]]), biz: BIZ, codiBiz, end: D0 + 3, weeks: 4, mode: 'occ' }), '뇌새김영어', 1);
  assert.deepEqual([r.cmp.db, r.cmp.ct, r.cmp.calls], [3, 1, 1]);   // 분배 당일 콜은 비교 콜에서 뺌
});

test('due estimate', () => {
  const end = D0 + 12, X = BIZ[BIZ.indexOf(end) + 1] ?? end + 1;
  const dd = clAddBiz(BIZ, end + 1, -10);
  assert.equal(dd, D0 + 3);
  const db = mkDb(Array.from({ length: 5 }, (_, i) => ({ k: 'n' + i, d: dd, rcl: 0 })).concat([{ k: 'x', d: dd, rcl: 0, codi: '나' }]));
  const out = clRecall({ db, conts: new Map([['n0', { d: dd + 1, cls: '일반 / 이전' }]]), callsByPh: new Map(), biz: BIZ, codiBiz, end, weeks: 4, mode: 'occ' });
  assert.equal(row6(out, '뇌새김영어', 1).due, 4);
  assert.equal(row6(out, '톡이즈', 1).due, 1);
  assert.equal(row6(out, '제2외국어', 1).due, 0);
});

test('reason uses previous stage features', () => {
  const db = mkDb([{ k: 'n1', d: D0, rcl: 0, ph: ['#p'] , se: 2 }, { k: 'r1', d: D0 + 10, rcl: 1, ph: ['#p'], se: 4 }, { k: 'r2', d: D0 + 10, rcl: 1, ph: ['#q'] }]);
  const callsByPh = new Map([['#p', Int32Array.from([D0, D0 + 1, D0 + 2, D0 + 3, D0 + 10])]]);
  const attByPh = new Map([['#p', [{ day: D0, t0: 100, ls: 0.12, res: '부재중', valid: 0 }, { day: D0 + 3, t0: 100, ls: 0.12, res: '통화거절', valid: 1 }, { day: D0 + 10, t0: 100, ls: 0.3, res: '부재중', valid: 1 }]]]);
  const base = { db, conts: new Map([['r1', { d: D0 + 11, cls: '재콜 / 이전' }]]), callsByPh, attByPh, biz: BIZ, codiBiz, end: D0 + 12, weeks: 4, mode: 'occ', stage: 1 };
  const t = clReason({ ...base, by: 'tries' });
  const k34 = t.find(x => x.key === '3~4번'), k0 = t.find(x => x.key === '직전 DB 없음');
  assert.deepEqual([k34.db, k34.reached, k34.ct, k34.calls], [1, 1, 1, 1]);
  assert.equal(k0.db, 1);
  assert.equal(clReason({ ...base, by: 'se' }).find(x => x.key === '2계열').db, 1);   // 직전(신규) DB 계열
  assert.equal(clReason({ ...base, by: 'ls' }).find(x => x.key === '0.1~0.15').db, 1);
  assert.equal(clReason({ ...base, by: 'last' }).find(x => x.key === '통화거절').db, 1);
});

// ── Task 6: 저장·동기화 ──
test('enc skips old call files', () => {
  const today = srcDayNum('2026-12-07');
  const f = (type, dmax) => ({ type, dmax });
  assert.equal(clSyncKeep(f('call', '2026-09-06'), today), true);    // 오늘 − 92일
  assert.equal(clSyncKeep(f('call', '2026-09-05'), today), false);   // 93일 전
  assert.equal(clSyncKeep(f('att', '2026-12-01'), today), true);
  assert.equal(clSyncKeep(f('att', '2026-01-02'), today), false);
  assert.equal(clSyncKeep(f('cti', '2026-12-06'), today), false);    // 옛 CTI 타입은 올리지 않음
  assert.equal(clSyncKeep(f('clRoster', '2026-01-31'), today), true);
  assert.equal(clSyncKeep(f('db', '2025-01-01'), today), true);
});

test('restore keeps local-only call files and old cti', () => {
  assert.equal(clKeepOnRestore({ type: 'cti' }), true);
  assert.equal(clKeepOnRestore({ type: 'call', loc: 1 }), true);    // 이 PC가 공용폴더에서 읽은 것
  assert.equal(clKeepOnRestore({ type: 'att', loc: 1 }), true);
  assert.equal(clKeepOnRestore({ type: 'call' }), false);           // 동기화로 받은 것 → 서버 기준으로 정리
  assert.equal(clKeepOnRestore({ type: 'db', loc: 1 }), false);
});

test('subset keeps only marked rows in every column', () => {
  const cti = clCtiCols([CTI_H,
    c7('가', '09:00:00', '09:00:10', '00:00:10', '0101'), c7('외부', '09:01:00', '09:01:10', '00:00:20', '0102'), c7('가', '09:02:00', '09:02:30', '00:00:30', '0103')], tok, norm);
  const s = clSubset(cti, i => clBare(srcS(cti.cols.name, i)) === '가');
  assert.equal(s.n, 2);
  assert.deepEqual([...s.cols.dur], [10, 30]);
  assert.deepEqual([0, 1].map(i => srcS(s.cols.ph, i)), ['#0101', '#0103']);
  assert.equal(s.cols.name.dict.includes('외부'), false);   // 사전도 줄인다
  assert.ok(s.cols.t0 instanceof cti.cols.t0.constructor);
});

test('codi signature changes when roster coordinators change', () => {
  const a = clCodiSig(ROS), b = clCodiSig(clRoster([RH, ['뇌새김영어', '', '대전', '5팀', '(R_대전)가']]));
  assert.notEqual(a, b);
  assert.equal(a, clCodiSig(clRoster([RH, ['톡이즈', '', '송내', '8팀', '(R_송내)나'], ['뇌새김영어', '', '대전', '5팀', '(R_대전)가']])));
  assert.equal(clCodiSig(null), '');
});

test('file day from name', () => {
  assert.equal(clFileDay('CTI_2026-12-07.csv'), srcDayNum('2026-12-07'));
  assert.equal(clFileDay('시도내역_2026-01-02.csv'), srcDayNum('2026-01-02'));
  assert.equal(clFileDay('WM_시도내역_2026-12-07_2026-12-07.csv'), srcDayNum('2026-12-07'));
  assert.equal(clFileDay('x.csv'), 0);
});

test('restore merge prefers this PC copy of the same call file', () => {
  const remote = [{ type: 'db', fileHash: 'a|1' }, { type: 'call', fileName: 'CTI_2026-12-07.csv', fileHash: 'CTI_2026-12-07.csv|10' }, { type: 'att', fileName: '시도내역_2026-12-07.csv', fileHash: '시도내역_2026-12-07.csv|5' }];
  const kept = [{ type: 'call', fileName: 'CTI_2026-12-07.csv', fileHash: 'CTI_2026-12-07.csv|12', loc: 1 }, { type: 'call', fileName: 'CTI_2026-01-02.csv', fileHash: 'CTI_2026-01-02.csv|9', loc: 1 }, { type: 'cti', fileHash: 'x|1' }];
  const m = clMergeRestore(remote, kept);
  assert.equal(m.length, 5);
  const c7s = m.filter(f => f.fileName === 'CTI_2026-12-07.csv');
  assert.equal(c7s.length, 1); assert.equal(c7s[0].loc, 1);
  assert.ok(m.some(f => f.type === 'cti') && m.some(f => f.type === 'att') && m.some(f => f.fileName === 'CTI_2026-01-02.csv'));
});

// ── 최종 리뷰 수정 ──
test('idle uses calls after the period end', () => {
  // '지난 달'을 고르면 말일 분배 DB를 다음 달 1일에 처음 건 경우도 '이미 건 DB' (Task 4 Ruling)
  const byCodiDay = new Map([['가', [{ d: D7, phones: ['#0101'] }]]]);
  const list = [dayOf([c7('가', '09:00:00', '09:00:30', '00:00:30', '0109')], null, D7),
    dayOf([ctiRow('가', '2026-12-08', '09:00:00', '09:00:10', '00:00:10', '0101', 'Out 연결')], null, D8)];
  const days = clActDays(list, D7);
  assert.equal(days.length, 2);
  const r = act(days, { dbIdx: { byCodiDay }, end: D7 });
  assert.equal(r.total.idle, 0);
  assert.equal(r.total.tries, 1);
  assert.equal(clActDays(list, D8).length, 1);
});
test('call file with no rows keeps its day from the name', () => {
  // 명단으로 거른 뒤 0행이어도 날짜가 있어야 '다시 거르기'·동기화·CTI 있음 판정이 된다
  assert.equal(clFileMaxDay({ type: 'call', fileName: 'CTI_2026-12-07.csv', cols: { day: new Int32Array(0) }, n: 0 }), D7);
  assert.equal(clFileMaxDay({ type: 'att', fileName: '시도내역_2026-12-07.csv', cols: { day: new Int32Array([D8]) }, n: 1 }), D8);
});
test('sync keeps a recent call file whose dmax is empty', () => {
  const td = srcDayNum('2026-12-08');
  assert.equal(clSyncKeep({ type: 'call', dmax: '', fileName: 'CTI_2026-12-07.csv' }, td), true);
});

test('onclick argument survives quotes in a codi name', () => {
  // 이름에 ' 나 " 가 있어도 onclick이 깨지지 않아야 한다 (최종 리뷰 2026-12-07)
  const dec = a => a.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  for (const name of ["오'해피", 'a"b', 'x\y', '<김>&']) {
    const attr = CL.clJsArg(name);
    assert.doesNotMatch(attr, /"/);
    assert.equal(new Function('return ' + dec(attr))(), name);
  }
});

test('buy phones from daily contracts', () => {
  const m = CL.clBuyPhones([{ k: 'K1', d: D7 }, { k: 'K1', d: D8 }, { k: 'K2', d: D7 }, { k: 'K9', d: D7 }],
    new Map([['K1', ['#a', '#b']], ['K2', ['#c']]]));
  assert.deepEqual([...m.get('#a')].sort(), [D7, D8]);
  assert.deepEqual([...m.get('#c')], [D7]);
  assert.equal(m.has('K9'), false); assert.equal(m.size, 3);
});

test('contract calls come from daily contracts, not att buy flag', () => {
  // 시도내역 구매여부는 그날 나중 계약에 따라 소급해서 바뀐다(12/7 실측 96건 N→Y) → 일마감 신청일 = 통화일로 판정 (2026-12-08)
  const p1 = tok(norm('0101')), p2 = tok(norm('0102'));
  const buyPh = new Map([[p1, new Set([D7])], [p2, new Set([D8])]]);
  const r = act([dayOf(
    [c7('가', '09:00:00', '09:01:00', '00:01:00', '0101'), c7('가', '10:00:00', '10:01:00', '00:01:00', '0101'), c7('가', '11:00:00', '11:01:00', '00:01:00', '0102')],
    [attRow('가', '2026-12-07 11:00:05', '0102', { buy: 'Y' })], D7)], { dbIdx: { byCodiDay: new Map(), buyPh } });
  assert.equal(r.rows.find(x => x.codi === '가').buyCalls, 2);
  assert.equal(r.total.buyCalls, 2);
});

test('call file settles after its day ends or after 8 days', () => {
  // 그날 받은 파일은 하루 중간까지만 있음 → 같은 이름 전체본이 오면 다시 읽어야 함. 다 찬 파일은 다시 열지 않는다 (2026-12-08)
  const T = srcDayNum('2026-12-08');
  const f = (name, mt) => ({ type: 'call', fileName: name, mtime: mt ? Date.parse(mt) : 0 });
  assert.equal(CL.clCallSettled(f('CTI_2026-12-07.csv', '2026-12-07T18:10:00+09:00'), T), false);
  assert.equal(CL.clCallSettled(f('CTI_2026-12-07.csv', '2026-12-08T00:00:00+09:00'), T), true);
  assert.equal(CL.clCallSettled(f('CTI_2026-12-07.csv', 0), T), false);                 // 수정시각 모름(동기화본)
  assert.equal(CL.clCallSettled(f('CTI_2026-11-30.csv', 0), T), true);                  // 8일 지남 — cms_auto도 다시 안 받음
  assert.equal(CL.clCallSettled(f('CTI_2026-12-01.csv', '2026-12-01T18:00:00+09:00'), T), false);   // 7일 전 — 아직 다시 받을 수 있음
});
