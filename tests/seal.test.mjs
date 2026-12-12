// node --test — 동기화 파일 잠금(wmSeal/wmUnseal). index.html의 ==WMSEAL-START==~==WMSEAL-END== 구간만 떼어 시험.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const block = html.match(/\/\/ ==WMSEAL-START==[\s\S]*?\/\/ ==WMSEAL-END==/);
const KEY_A = Buffer.alloc(64, 1).toString('base64');
const KEY_B = Buffer.alloc(64, 2).toString('base64');
const URL_A = Buffer.alloc(32, 3).toString('base64url');
const URL_B = Buffer.alloc(32, 4).toString('base64url');

function load(key = KEY_A, url = URL_A, hash = '') {
  assert.ok(block, 'index.html에 ==WMSEAL-START==~==WMSEAL-END== 구간이 있어야 함');
  const ls = new Map(key ? [['wm_phk', key]] : []);
  if (url) ls.set('wm_dash_share_key', url);
  const ctx = {
    crypto: globalThis.crypto, TextEncoder, Uint8Array, Error, Promise, Object, String, atob, btoa,
    localStorage: { getItem: k => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: k => ls.delete(k) },
    location: { hash },
    WM_PHK_LS: 'wm_phk',
    _b64d: b => new Uint8Array(Buffer.from(b, 'base64')),
  };
  vm.createContext(ctx);
  vm.runInContext(block[0].replace(/^const /gm, 'var ').replace(/^let /gm, 'var '), ctx);
  return { ctx, ls };
}
const bytes = s => new Uint8Array(Buffer.from(s));

test('잠근 파일은 WDS2로 시작하고 원문이 안 보이며 같은 열쇠로 풀린다', async () => {
  const { ctx } = load();
  const plain = bytes('PK-zip 코디 홍길동 성과 12건');
  const sealed = await ctx.wmSeal(plain);
  assert.deepEqual([...sealed.slice(0, 4)], [0x57, 0x44, 0x53, 0x32]);
  assert.ok(!Buffer.from(sealed).includes(Buffer.from('코디')));
  assert.deepEqual(Buffer.from(await ctx.wmUnseal(sealed)), Buffer.from(plain));
});

test('같은 내용은 항상 같은 바이트(안 바뀐 탭 건너뛰기 유지), 다른 내용은 다른 바이트', async () => {
  const { ctx } = load();
  const a1 = await ctx.wmSeal(bytes('same'));
  const a2 = await ctx.wmSeal(bytes('same'));
  const b = await ctx.wmSeal(bytes('diff'));
  assert.deepEqual(Buffer.from(a1), Buffer.from(a2));
  assert.notDeepEqual(Buffer.from(a1.slice(4, 16)), Buffer.from(b.slice(4, 16)));
});

test('잠그지 않은 예전 파일은 그대로 돌려준다', async () => {
  const { ctx } = load();
  const old = bytes('PK\u0003\u0004 old zip');
  assert.equal(await ctx.wmUnseal(old), old);
});

test('열쇠가 없으면 잠그지 않고 멈춘다(원문 업로드 방지)', async () => {
  const { ctx } = load(null);
  await assert.rejects(() => ctx.wmSeal(bytes('x')), /다시 로그인/);
  const u = load(KEY_A, null);
  await assert.rejects(() => u.ctx.wmSeal(bytes('x')), /주소 열쇠가 없습니다/);
});

test('열쇠가 다르면 풀지 못하고 다시 로그인하라고 알린다', async () => {
  const a = load(KEY_A), b = load(KEY_B);
  const sealed = await a.ctx.wmSeal(bytes('x'));
  await assert.rejects(() => b.ctx.wmUnseal(sealed), /다시 로그인/);
});

test('이 PC 열쇠가 바뀌면 새 열쇠로 다시 만든다', async () => {
  const { ctx, ls } = load(KEY_A);
  const s1 = await ctx.wmSeal(bytes('x'));
  ls.set('wm_phk', KEY_B);
  const s2 = await ctx.wmSeal(bytes('x'));
  assert.notDeepEqual(Buffer.from(s1), Buffer.from(s2));
  await assert.rejects(() => ctx.wmUnseal(s1), /다시 로그인/);
});

test('업로드는 압축본을 잠가서 올리고, 받기(v3·v2)는 풀어서 읽는다', () => {
  const up = html.slice(html.indexOf('async function _doSyncUpload('), html.indexOf('async function fetchSyncCtx('));
  assert.match(up, /const comp=await wmSeal\(await zip\.generateAsync\(/);
  const down = html.slice(html.indexOf('async function fetchSyncPayload('), html.indexOf('function doSyncDownloadManual('));
  assert.equal((down.match(/JSZip\.loadAsync\(await wmUnseal\(buf\)\)/g) || []).length, 2);
});

test('동기화 데이터는 사이트 레포가 아닌 wm_dash_share에 둔다', () => {
  assert.match(html, /const SYNC_REPO='wminfobin-byte\/wm_dash_share';/);
});

test('잠긴 매니페스트(v3)를 받기 전에 열쇠부터 확인한다(큰 파일을 받고 나서 실패하지 않게)', () => {
  const down = html.slice(html.indexOf('async function fetchSyncPayload('), html.indexOf('function doSyncDownloadManual('));
  const v3 = down.indexOf('if(manifest.v===3');
  const firstRead = down.indexOf('readParts(', v3);
  const keyCheck = down.indexOf('await wmSealKeys()', v3);
  assert.ok(keyCheck > v3 && keyCheck < firstRead);
});

test('풀 때 큰 사본을 만들지 않는다(subarray)', () => {
  assert.match(block[0], /b\.subarray\(4,16\)/);
  assert.match(block[0], /b\.subarray\(16\)/);
});

test('로그인 열쇠가 같아도 주소 열쇠가 다르면 못 푼다', async () => {
  const a = load(KEY_A, URL_A), b = load(KEY_A, URL_B);
  const sealed = await a.ctx.wmSeal(bytes('x'));
  await assert.rejects(() => b.ctx.wmUnseal(sealed), /풀지 못했습니다/);
});

test('주소 열쇠가 같아도 로그인 열쇠가 다르면 못 푼다', async () => {
  const a = load(KEY_A, URL_A), b = load(KEY_B, URL_A);
  const sealed = await a.ctx.wmSeal(bytes('x'));
  await assert.rejects(() => b.ctx.wmUnseal(sealed), /풀지 못했습니다/);
});

test('주소 열쇠가 없으면 잠긴 파일을 풀지 않고 열쇠 주소로 열라고 알린다', async () => {
  const a = load(KEY_A, URL_A), b = load(KEY_A, null);
  const sealed = await a.ctx.wmSeal(bytes('x'));
  await assert.rejects(() => b.ctx.wmUnseal(sealed), /#k=/);
  await assert.rejects(() => b.ctx.wmSealKeys(), /주소 열쇠가 없습니다/);
});

test('#k= 주소로 열면 열쇠를 저장하고, 다음엔 주소에 없어도 쓴다', async () => {
  const first = load(KEY_A, null, '#k=' + URL_A);
  assert.equal(first.ctx.wmDashKey(), URL_A);
  assert.equal(first.ls.get('wm_dash_share_key'), URL_A);
  const sealed = await first.ctx.wmSeal(bytes('x'));
  const later = load(KEY_A, URL_A, '');
  assert.deepEqual(Buffer.from(await later.ctx.wmUnseal(sealed)), Buffer.from('x'));
  assert.equal(load(KEY_A, null, '#k=short').ctx.wmDashKey(), null);
});

test('예전 WDS1(로그인 열쇠만)은 읽기만 된다', async () => {
  const te = new TextEncoder(), raw = Buffer.from(KEY_A, 'base64');
  const ikm = await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveKey']);
  const salt = te.encode('wm_dash sync');
  const aes = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: te.encode('aes v1') }, ikm, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  const iv = new Uint8Array(12).fill(7);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aes, bytes('old')));
  const v1 = new Uint8Array(16 + ct.length); v1.set([0x57, 0x44, 0x53, 0x31]); v1.set(iv, 4); v1.set(ct, 16);
  const { ctx } = load(KEY_A, URL_A);
  assert.deepEqual(Buffer.from(await ctx.wmUnseal(v1)), Buffer.from('old'));
  const again = await ctx.wmSeal(bytes('old'));
  assert.equal(again[3], 0x32);
});

test('주소 열쇠가 없으면 자동 받기·주기 확인·자동 올리기가 시도하지 않고 안내만 띄운다', () => {
  for (const name of ['async function wmSyncPullNow(', 'async function wmSyncPoll(', 'async function _wmAutoPush(']) {
    const i = html.indexOf(name);
    assert.ok(i > 0, name);
    const head = html.slice(i, i + 400);
    assert.match(head, /if\(!wmDashKey\(\)\)\{wmDashKeyNotice\(\);return/, name);
  }
  assert.match(html, /if\(!wmDashKey\(\)\)wmDashKeyNotice\(\);\s*\/\/[^\n]*\n\s*else await autoSyncDownload\(\{prog:true\}\);/);
});

test('주소의 열쇠는 저장 뒤 주소창에서 지운다', () => {
  const i = html.indexOf('function wmDashKeyCapture(');
  const body = html.slice(i, html.indexOf("window.addEventListener('hashchange',wmDashKeyCapture);"));
  assert.match(body, /history\.replaceState\(null,'',location\.pathname\+location\.search\)/);
  assert.ok(body.indexOf('wmDashKey();') < body.indexOf('replaceState'));
});
