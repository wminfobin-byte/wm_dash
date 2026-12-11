// node --test — 공유 레포가 비어 매니페스트가 404면 「아직 올라온 것 없음」(empty), 그 밖의 실패는 empty가 아니다.
//   2026-12-11 공유 레포를 새로 시작한 뒤 첫 업로드 전에 자동 받기가 아주 옛 형식 길로 빠져 「동기화 데이터가 없습니다」 오류로 보였다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const fn = html.match(/async function fetchSyncCtx\(\)\{[\s\S]*?\r?\n\}\r?\n/);

function load(manifestStatus, apiOk = true) {
  const ctx = {
    SYNC_REPO: 'o/r', SYNC_MANIFEST: 'sync_manifest.json', Date, Object, Array, Set, JSON,
    fetch: async url => /api\.github\.com/.test(url)
      ? { ok: apiOk, json: async () => ({ sha: 'abc' }) }
      : { ok: manifestStatus === 200, status: manifestStatus, json: async () => ({ v: 3, ts: 5, slices: [] }) },
  };
  vm.createContext(ctx);
  vm.runInContext(fn[0], ctx);
  return ctx.fetchSyncCtx();
}

test('fetchSyncCtx: 매니페스트 404면 empty', async () => {
  assert.ok(fn, 'fetchSyncCtx를 찾아야 함');
  const c = await load(404);
  assert.equal(c.manifest, null);
  assert.equal(c.empty, true);
});

test('fetchSyncCtx: 500 등 다른 실패는 empty가 아니다, 있으면 empty 아님', async () => {
  assert.equal((await load(500)).empty, false);
  const ok = await load(200);
  assert.equal(ok.empty, false);
  assert.equal(ok.ts, 5);
});

test('자동 받기: ctx.empty면 받기 전에 끝낸다(오류로 두지 않는다)', () => {
  const i = html.indexOf('const ctx=await fetchSyncCtx();'), j = html.indexOf('const payload=await fetchSyncPayload(onProg, ctx', i);
  assert.ok(i > 0 && j > i);
  assert.match(html.slice(i, j), /if\(ctx\.empty\)\{[^}]*wmSyncSetDownloadStatus\('ok'/);
});

// QA M-2: 커밋 고정(commits API)을 못 했는데 404면 레포 이름이 틀렸거나 비공개일 수 있다 → empty로 숨기지 않는다
test('fetchSyncCtx: 커밋 고정 못 하고 404면 empty가 아니다(설정 오류를 가리지 않게)', async () => {
  assert.equal((await load(404, false)).empty, false);
});
