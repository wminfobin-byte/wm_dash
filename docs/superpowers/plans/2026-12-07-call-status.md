# 콜 현황 탭 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 뇌새김 콜 현황·톡이즈 콜 현황 탭을 지우고, CTI(온피아)·시도내역(maxai)·DB수·신청자관리·명단을 엮은 「콜 현황」 탭 하나를 만든다. CTI·시도내역은 cms_auto가 마감 때 자동으로 받는다.

**Architecture:** cms_auto에 `calls.mjs`(두 사이트 로그인·다운로드 → 공용폴더 CSV)를 만들고 `run.mjs`가 DB수 저장 성공 뒤 부른다. 대시보드는 계산 로직을 `index.html` 안의 표시된 블록(`// ==CL-CORE-BEGIN==` ~ `// ==CL-CORE-END==`, 순수 함수만)에 두고, 테스트는 그 블록을 잘라 `node:vm`으로 돌린다. 저장·동기화는 기존 공용 원본(src*)에 새 타입 3개(`call`·`att`·`clRoster`)를 더한다.

**Tech Stack:** Node 20+ (`node:test`, 전역 `fetch`, 루트 `node_modules/xlsx`), 바닐라 JS 단일 HTML, IndexedDB, Chart.js.

**Spec:** `wm_dash/docs/superpowers/specs/2026-12-07-call-status-design.md` (실행자는 계획과 설계서를 같이 읽을 것)

## Global Constraints

- 공개 싱크 레포(`wm_dash`)에 고객명·전화번호 원문·STT·녹취파일명·발신번호를 절대 싣지 않는다. 전화는 `tzNormPhone` → `phTok` 대체값만.
- 계정 파일 `maxai_account.txt`·`cti_account.txt`(루트, 1줄 아이디·2줄 비밀번호)는 읽기만, 출력·로그·커밋 금지. Claude는 이 파일을 열어보지 않는다.
- 공용폴더 새 폴더·파일 이름에 `신청자관리·일마감·누적·고객관리·명단·근태·그룹·DB수·실계약·취소반영·daily·db` 금지 → 폴더 `콜 CTI`, `콜 시도내역`, 파일 `CTI_YYYY-MM-DD.csv`, `시도내역_YYYY-MM-DD.csv`(월 폴더 `YYYY-MM` 아래).
- 코디 = 그 달 명단에서 담당 ∈ {`뇌새김영어`,`제2외국어`,`톡이즈`} AND NOT (센터 `송내` AND 팀 `10팀`). 이름 = 괄호 뗀 이름.
- 모든 DB·계약 파일 합쳐 고객키 중복 제거.
- 계약 분류: 군자 → IN → `재콜 / 이전` → `일반 / 당일`(분배일=신청일) → `일반 / 이전`. 재콜/당일 없음.
- 영업일 = DB수 파일에 그 분배일 행이 있는 날.
- 계약 기준 토글 기본 = 발생.
- 동기화 = 통화일 최근 92일 이내인 `call`·`att` 파일만. 옛 `cti` 타입은 동기화에서 뺀다(로컬 IDB는 지우지 않음).
- 이 레포 루트(`wm_daily`)는 push 금지. wm_dash만 `git pull --rebase --autostash` 후 push — **사용자가 "배포해줘" 한 뒤에만**.

## Review Focus

1. 자정 넘긴 통화·날짜 경계: CTI 통화시작이 23:59, 시도내역 00:00:30 → ±120초 짝이 하루를 넘어야 함 → Task 3 테스트 `match across midnight`.
2. 같은 달 동명이인 코디: 명단에 같은 괄호 뗀 이름 두 명 → 둘 다 코디면 콜을 한쪽에 몰지 말고 경고 목록에 → Task 2 테스트 `duplicate bare names flagged`.
3. 명단 없는 달의 콜(예: 1월 명단 파일 없음): 가장 가까운 이전 달, 없으면 가장 가까운 다음 달 명단 → Task 2 테스트 `roster fallback month`.
4. 시도내역만 있고 CTI가 없는 날(CTI 다운로드 실패): 그날 시도 수 0으로 보이지 않고 「CTI 없음」 경고 → Task 4 테스트 `missing cti day warns`.
5. 다운로드 중 끊김·로그인 만료로 일부 페이지만 받은 CTI: 화면 총건수와 받은 건수가 다르면 파일을 쓰지 않음 → Task 1 테스트 `partial pages rejected`.

---

### Task 1: cms_auto 통화 자동 다운로드 (`calls.mjs`)

**Files:**
- Create: `cms_auto/calls.mjs`
- Create: `cms_auto/calls.test.mjs`
- Modify: `cms_auto/paths.mjs` (SUB에 `cti: '콜 CTI'`, `att: '콜 시도내역'`, MONTHLY에 둘 다 추가)

**Interfaces:**
- Produces:
  - `readAccount(file: string) -> {id: string, pw: string}` (빈 줄·`아이디를 이 줄에` 자리표시면 throw `계정 파일을 채워 주세요: <파일명>` — 값은 메시지에 넣지 않음)
  - `class Maxai { login(): Promise<void>; downloadCsv(sdate, edate): Promise<Buffer> }` — `POST https://stats.maxai.co.kr/login` form `userid,password,saveid=`, 쿠키 저장 → `GET /statistics/recall_wm_attempt_excel_count?sdate&edate&PLACE=&USER_KEY=` 후 `GET /statistics/recall_wm_attempt_excel_download?…`. 응답이 HTML 로그인 페이지면 throw.
  - `class Onpia { login(): Promise<void>; fetchDay(date): Promise<{rows: object[], total: number}> }` — `POST http://210.102.22.2:8090/auth/login` JSON `{id,password}`(tenant_id는 로그인 화면 `/js/pages/login.js` 흐름을 따라 필요하면 `fetchSiteList` 결과의 tenantIdx), 쿠키 저장 → `GET /report/group/ob-detail?start_date=D&end_date=D&status=0&page=N&size=10000&tenant_idx=2&groups=&excel=true&log=false&tenant_type=1` 를 total을 채울 때까지.
  - `CTI_HEADERS = ['번호','아이디','상담원명','내선번호','일자','통화시작','통화종료','통화시간','그룹','대표번호','수신자번호','상태']` 와 `ctiRowsToCsv(rows: object[]) -> string` (UTF-8 BOM, JSON 필드 → 위 머리글 매핑은 온피아 `/js/pages/` 걸은전화상세 페이지 스크립트의 엑셀 열 정의에서 찾는다)
  - `assertComplete(rows.length, total)` — 다르면 throw `CTI 일부만 받음 N/M`
  - `callPaths(date) -> {cti: string, att: string}` (RAW_ROOT 기준 월 폴더)
  - `downloadCalls(date, {only?: ('cti'|'att')[]}) -> Promise<{cti:{ok,file?,rows?,error?}, att:{…}}>` — 각자 독립 실패, `writeAtomic`(run.mjs와 같은 방식: `.part` 후 rename), 3회 재시도(20초 간격), `run.log`에 `[통화]` 접두 로그.
  - CLI: `node cms_auto/calls.mjs --date D` / `--from A --to B` (하루씩, 이미 있는 파일은 건너뜀, `--force`면 덮어씀) / `--only cti|att`.

- [ ] **Step 1: 실패하는 테스트** — `calls.test.mjs`
```js
test('readAccount rejects placeholder', () => { /* 임시 파일에 '아이디를 이 줄에\n비밀번호를 이 줄에' → throws /채워 주세요/ */ });
test('callPaths', () => assert.deepEqual(callPaths('2026-12-07', 'R'), { cti: path.join('R','콜 CTI','2026-12','CTI_2026-12-07.csv'), att: path.join('R','콜 시도내역','2026-12','시도내역_2026-12-07.csv') }));
test('ctiRowsToCsv header + BOM', () => { const s = ctiRowsToCsv([]); assert.equal(s.charCodeAt(0), 0xFEFF); assert.equal(s.slice(1).split('\r\n')[0], CTI_HEADERS.join(',')); });
test('partial pages rejected', () => assert.throws(() => assertComplete(19999, 24573), /일부만/));
test('file names avoid scan words', () => { for (const p of Object.values(callPaths('2026-12-07','R'))) assert.doesNotMatch(p, /신청자관리|일마감|누적|고객관리|명단|근태|그룹|DB수|실계약|취소반영|daily/i); });
```
`callPaths(date, root = RAW_ROOT)` 두 번째 인자 허용.

- [ ] **Step 2:** `node --test cms_auto/calls.test.mjs` → FAIL (모듈 없음)
- [ ] **Step 3:** `calls.mjs`·`paths.mjs` 구현. CSV 필드 이스케이프(쉼표·따옴표·줄바꿈). 시도내역은 받은 바이트 그대로 저장(STT 포함).
- [ ] **Step 4:** `node --test cms_auto/calls.test.mjs` → PASS
- [ ] **Step 5: 실서버 확인 (사용자가 계정 파일을 채운 뒤)** — `node cms_auto/calls.mjs --date 2026-12-07 --force`. 기대: 두 파일 생성, 로그에 CTI 행 수 = 온피아 화면 「전체 N건」(12/7 하루 전체), 시도내역 CSV 첫 줄 머리글 = `No,통화일시,센터,코디,"DB 분류",…,STT`. 계정 파일이 비어 있으면 사용자에게 채워 달라고 하고 멈춘다.
- [ ] **Step 6: 구매여부 소급 확인** — `--from 2026-12-01 --to 2026-12-04 --only att` 를 오늘 한 번 받고(다른 폴더로 복사 보관), 이 작업 마지막(Task 7)에 다시 받아 같은 콜의 구매여부 Y 수를 비교해 사용자에게 보고. 바뀌면 `downloadCalls`가 매번 최근 7일 시도내역을 다시 받도록 바꾼다.
- [ ] **Step 7: 커밋** (루트 레포 로컬 커밋만, push 금지) `git add cms_auto/calls.mjs cms_auto/calls.test.mjs cms_auto/paths.mjs && git commit -m "feat(cms_auto): CTI·시도내역 자동 다운로드"`

### Task 2: 마감 연결 + 백필

**Files:**
- Modify: `cms_auto/run.mjs` (`runAll` 끝)
- Test: `cms_auto/calls.test.mjs`

**Interfaces:**
- Consumes: `downloadCalls(date)` (Task 1)
- Produces: `afterDb(results, date, dl = downloadCalls) -> Promise<void>` — `results.db?.ok`일 때만 `results.calls = await dl(date)`(throw는 잡아서 `{ok:false,error}`), `runAll`의 성공 판정(exitCode)에는 `calls`를 넣지 않는다.

- [ ] **Step 1: 테스트** — `afterDb skips when db failed`(dl 호출 0회), `afterDb records calls failure without throwing`(dl이 throw → `results.calls.ok === false`).
- [ ] **Step 2:** FAIL 확인 → **Step 3:** `run.mjs`에 `afterDb` export + `runAll` 마지막 `log('끝…')` 앞에서 호출 → **Step 4:** PASS
- [ ] **Step 5: 백필** — `node cms_auto/calls.mjs --from 2026-01-02 --to <어제>` (백그라운드). 기대: 날짜별 파일, 실패한 날 목록이 로그 끝에 요약. 실패일만 다시 실행.
- [ ] **Step 6: 커밋** (로컬만)

### Task 3: 대시보드 계산 코어 — 파싱·명단·짝짓기

**Files:**
- Modify: `wm_dash/index.html` — 공용 원본 절(`srcCtiCols` 근처) 뒤에 `// ==CL-CORE-BEGIN==` / `// ==CL-CORE-END==` 블록 새로 (DOM·IDB·전역 상태 접근 금지, `srcStrCol`·`srcDayNum`·`srcDay`만 인자로 받지 말고 블록 안에서 같은 이름이 있으면 그대로 사용 — 테스트 하네스가 이 셋을 블록 앞에 함께 잘라 넣는다)
- Create: `wm_dash/tests/cl_harness.mjs` (index.html에서 `function srcStrCol`·`srcDayNum`·`srcDay`·`srcS` 정의와 CL-CORE 블록을 문자열로 잘라 `vm.runInNewContext`, 결과 객체 export)
- Create: `wm_dash/tests/cl_core.test.mjs`

**Interfaces:**
- Produces (CL-CORE 블록, 전역 함수):
  - `clBare(name: string) -> string` — 괄호 내용·공백 제거
  - `clParseCsv(text: string) -> string[][]` — BOM 제거, 따옴표 안 쉼표·줄바꿈(STT) 처리
  - `clCtiCols(aoa: string[][], tok: (normPhone)=>string, norm: (raw)=>string) -> {n, cols:{name:StrCol, ph:StrCol, day:Int32Array, t0:Int32Array /*초 단위 하루 안*/, t1:Int32Array, dur:Int32Array, fl:Uint8Array /*1=연결*/}}` — 머리글 이름으로 열 찾기(`상담원명`,`일자`,`통화시작`,`통화종료`,`통화시간`,`수신자번호`,`상태`), `상태`에 `연결` 포함이면 fl|=1
  - `clAttCols(aoa, tok, norm) -> {n, cols:{name, cls /*DB 분류*/, res /*상담결과*/, ph: StrCol, day, t0, dur, ls: Float32Array, fl: Uint8Array /*1=유효콜Y 2=구매Y 4=후처리Y*/}}` — 고객명·발신번호·녹취파일명·STT·센터·사업부·내선·콜간격은 읽지 않는다
  - `clRoster(rows: any[][] /*명단 AOA, 첫 행 머리글*/) -> {codi: Map<bare,{biz,center,team,label}>, dup: string[]}` — label = 명단 이름 원문(`(R_대전)홍길동`)
  - `clRosterFor(rosters: Map<'YYYYMM', ReturnType<clRoster>>, ym) -> ReturnType<clRoster>|null`
  - `clMatch(cti, att) -> Int32Array` (CTI 행마다 짝 att 행 번호, 없으면 -1) — 같은 bare 이름 + 같은 ph 코드 + |절대초 차| ≤ 120 중 최소, att 행은 한 번만 짝

- [ ] **Step 1: 하네스 + 실패 테스트** (`cl_core.test.mjs`, `node:test`)
```js
test('clBare', () => assert.equal(clBare('(R_대전) 홍 길동'), '홍길동'));
test('clParseCsv quoted newline', () => assert.deepEqual(clParseCsv('﻿a,"b\n,c"\r\n1,2'), [['a','b\n,c'],['1','2']]));
test('roster excludes blank 담당 and 송내 10팀', () => { const r = clRoster([['담당','그룹','센터','팀','이름'],['뇌새김영어','A그룹','대전','5팀','(R_대전)가'],['','','대전','5팀','나'],['톡이즈','','송내','10팀','(R_송내)다'],['톡이즈','','송내','8팀','(R_송내)라']]); assert.deepEqual([...r.codi.keys()].sort(), ['가','라']); assert.equal(r.codi.get('가').label, '(R_대전)가'); });
test('duplicate bare names flagged', () => { const r = clRoster([['담당','그룹','센터','팀','이름'],['뇌새김영어','','대전','5팀','(R_대전)가'],['제2외국어','','당산','1팀','(R_당산)가']]); assert.deepEqual(r.dup, ['가']); });
test('roster fallback month', () => { const m = new Map([['202602', A], ['202605', B]]); assert.equal(clRosterFor(m,'202604'), A); assert.equal(clRosterFor(m,'202601'), A); assert.equal(clRosterFor(m,'202606'), B); });
test('cti cols', () => { /* 머리글 + 2행: 연결 00:01:40 / 실패 → dur [100,0], fl [1,0], t0 = 시:분:초 → 초 */ });
test('att cols drop pii', () => { const a = clAttCols(aoaWithSTT, t=>'#'+t, s=>s); assert.ok(!('stt' in a.cols) && !('cust' in a.cols)); assert.equal(a.cols.fl[0] & 1, 1); });
test('match within 120s same codi same phone', () => { /* CTI 3행(15초 차 짝, 130초 차 안 짝, 다른 코디 안 짝) → [0,-1,-1] */ });
test('match across midnight', () => { /* CTI 12/07 23:59:30, att 12/08 00:00:20 → 짝 */ });
```
- [ ] **Step 2:** `node --test wm_dash/tests/cl_core.test.mjs` → FAIL
- [ ] **Step 3:** CL-CORE 블록에 위 함수 구현
- [ ] **Step 4:** PASS
- [ ] **Step 5: 실파일 대조** — 바탕화면 `20261207155147_그룹_걸은전화상세.xlsx`(시트를 AOA로) + `WM_시도내역_2026-12-07_2026-12-07.csv` + 12월 명단으로 1회성 스크립트(scratchpad, 커밋 안 함): 15:49:33까지 코디 CTI 13,379 / 시도내역 12,353, 시도내역의 짝 비율 ≥ 99%. 숫자만 출력(이름·번호 출력 금지).
- [ ] **Step 6: 커밋** `git add index.html tests/ && git commit -m "feat(cl): 콜 현황 코어 — 파싱·명단·짝짓기"`

### Task 4: 계산 코어 — 코디별 활동(①④)

**Files:** Modify `wm_dash/index.html`(CL-CORE), Test `wm_dash/tests/cl_core.test.mjs`

**Interfaces:**
- Consumes: Task 3 함수
- Produces: `clActivity({days: [{day, cti, att, match}], rosterFor: (ym)=>roster, dbIdx, start, end, filter:{biz?:Set, center?:Set, codi?:Set}}) -> {total: Act, rows: (Act & {codi, label, biz, center})[], warns: string[]}`
  - `Act = {tries, conn, valid, m3, m5, m10, talk /*초, CTI dur 합*/, gapSum, gapN, outside /*짝 없는 CTI*/, idle /*아직 안 건 DB*/, hours: Int32Array(24), byCls: Record<string, number> /*시도내역 DB 분류별 시도, 짝 없음 = 'CMS 밖'*/, buyCalls}`
  - 유효 = 짝 att의 fl&1. 3/5/10분 = CTI dur ≥ 180/300/600. 콜간격 = 같은 코디·같은 날 다음 통화 t0 − 이번 t1(0 이상만).
  - `dbIdx: {byCodiDay: Map<bare, Array<{d:number, phones:string[]}>>}` — 안 건 DB = 기간 안 분배 DB 중 그 코디가 d 이후 그 phones 중 하나로 CTI 콜 0건.
  - 시도내역이 있는데 CTI가 없는 날 → warns에 `MM/DD CTI 없음`.

- [ ] **Step 1: 테스트** — `activity tiers`(dur 200→m3만, 320→m3·m5, 700→셋 다), `valid from att only`(짝 없는 연결 콜은 valid 0, outside 1), `gap same day only`, `filters non-codi out`(명단에 없는 상담원 콜 제외), `idle db`(분배 3건 중 1건만 통화 → idle 2), `missing cti day warns`.
- [ ] **Step 2:** FAIL → **Step 3:** 구현 → **Step 4:** PASS
- [ ] **Step 5: 커밋**

### Task 5: 계산 코어 — 계약 분류·영업일·재콜(②③)

**Files:** Modify `wm_dash/index.html`(CL-CORE), Test `wm_dash/tests/cl_core.test.mjs`

**Interfaces:**
- Produces:
  - `clContractClass(c: {mgr, ci, cr, d, dd}) -> '군자'|'IN'|'재콜 / 이전'|'일반 / 당일'|'일반 / 이전'` (spParseCont 행 필드)
  - `clBizDays(dbDays: Iterable<number>) -> Int32Array` (정렬·중복 제거), `clAddBiz(biz, d, n) -> number` (biz에 d가 없으면 d 이후 첫 영업일부터 셈)
  - `clRecall({db: {k:string[], d:Int32Array, rcl:Uint8Array, codi:string[], ph:string[][]}, conts: Map<k, {d, cls}>, callsByPh: Map<ph, Int32Array /*통화일*/>, biz, codiBiz: (codi, d)=>biz|null, end, weeks=4, mode:'occ'|'cohort'}) -> Array<{biz, stage:1|2, due:number /*회수 대상 추정*/, db, ct, calls, range:[s,e], cmp:{db, ct, calls}, cap:{idlePer, triesPer}}>` — 6행(영어·제2·톡이즈 × 재콜·재재콜). 규칙은 설계서 6.1 「기준 토글」·「회수 대상」 그대로(재콜 +10, 재재콜 +5, 코호트 끝난 묶음 = 재콜·재재콜 +5, 이전 DB +10, 비교 이전 DB는 `일반 / 이전` 계약만).
  - `clReason({...같은 입력, stage, by:'se'|'tries'|'ls'|'last', attByPh}) -> Array<{key, db, reached, ct, calls}>` — 특징 = 직전 단계 DB(같은 번호, 분배일이 앞선 가장 늦은 DB)에 건 콜 기준, 결과 = 이 단계.

- [ ] **Step 1: 테스트**
```js
test('contract class', () => { assert.equal(clContractClass({mgr:'(R_군자)x',ci:0,cr:0,d:5,dd:5}), '군자'); assert.equal(clContractClass({mgr:'a',ci:1,cr:1,d:5,dd:5}), 'IN'); assert.equal(clContractClass({mgr:'a',ci:0,cr:1,d:5,dd:5}), '재콜 / 이전'); assert.equal(clContractClass({mgr:'a',ci:0,cr:0,d:5,dd:5}), '일반 / 당일'); assert.equal(clContractClass({mgr:'a',ci:0,cr:0,d:6,dd:5}), '일반 / 이전'); });
test('biz days include worked saturday', () => { /* DB 분배일에 토요일 포함 → clAddBiz가 그 토요일을 셈 */ });
test('recall occ vs cohort', () => { /* 재콜 DB 10건(분배 D), 계약 2건(D+1, D+7) — occ 기간 [D,D+3] → ct 1 / cohort, 묶음이 끝났으면 ct 2, 덜 끝났으면 묶음 제외 */ });
test('due estimate', () => { /* 다음 영업일 X: 분배일 = X−10영업일인 신규 DB 5건 중 계약 1건 → 재콜 due 4 */ });
test('reason uses previous stage features', () => { /* 신규 때 4번 건 번호의 재콜 DB → by tries 키 '3~4번' */ });
```
시도횟수 구간 키: `1~2번`·`3~4번`·`5번 이상`·`0번`. 랜딩스코어 구간: `<0.05`·`0.05~0.1`·`0.1~0.15`·`≥0.15`·`미상`.
- [ ] **Step 2:** FAIL → **Step 3:** 구현 → **Step 4:** PASS
- [ ] **Step 5: 커밋**

### Task 6: 저장·스캔·동기화 연결

**Files:** Modify `wm_dash/index.html` (src* 절, 동기화 업로드 `srcEncFile` 경로)

**Interfaces:**
- Consumes: `clCtiCols`, `clAttCols`, `clRoster`, `clParseCsv` (Task 3), 기존 `tzNormPhone`·`phTok`·`srcMkRec`·`srcLocked`·`wmScanGate`·`spDirHandle`
- Produces:
  - src 타입 `call`(CTI)·`att`(시도내역)·`clRoster`(달별 명단 행 `rows`, `ym`) — `srcIngestFile`에 분기. fileHash = name|size, 같은 이름은 교체.
  - `clScanFolder(request: boolean) -> Promise<{added:number}>` — 공용폴더 `콜 CTI/*/`, `콜 시도내역/*/`, `2-8 그룹표기엑셀/WM_근태보고_그룹_YYYYMM.xls`(202601~, mtime 바뀌면 교체). `wmScanGate` 경유.
  - `srcEncFile`: `type==='cti'` 파일은 null(업로드 제외), `call`·`att`는 통화일 최대값이 오늘−92일보다 이전이면 null. 복원 쪽은 null 항목 건너뜀. 받은 PC는 복원 때 92일 지난 `call`·`att`를 지운다(공용폴더 접근 가능 PC는 스캔으로 다시 생김).
  - `srcTouched()`에 `clModel=null` 추가.
- [ ] **Step 1:** 하네스 테스트 `enc skips old call files`(srcEncFile이 블록 밖이라면 판정 함수 `clSyncKeep(f, todayNum) -> boolean`을 CL-CORE에 두고 테스트) — 92일 경계 양쪽, `cti` 타입 false.
- [ ] **Step 2–4:** FAIL → 구현 → PASS
- [ ] **Step 5: 브라우저 확인** — 로컬 `npx http-server -p 8082`, 사용자가 로그인한 크롬 탭에서 콜 현황 탭 스캔 후 콘솔 `srcFiles.filter(f=>['call','att','clRoster'].includes(f.type)).length` > 0, 동기화 페이로드 미리보기에 전화 원문 0건(`/\b01\d{8,9}\b/` 검색).
- [ ] **Step 6: 커밋**

### Task 7: 콜 현황 화면 + 옛 탭 삭제

**Files:** Modify `wm_dash/index.html`, `wm_dash/CLAUDE.md`

**Interfaces:**
- Consumes: Task 3–6 전부
- Produces: 탭 `call-status`(라벨 「콜 현황」), 페이지 `#page-call-status`, 헤더 `headerRight-call-status`(공용폴더 새로고침 = `clScanFolder(true)`, 동기화, 로그아웃), `clOnShow()`, `clModel`, `clRender()`. AUTH info_bin·admin `tabs`에 추가, `SRC_TABS`·`srcRefreshCurrentTab` 맵에 등록.

- [ ] **Step 1: 화면** — 설계서 6장 순서(① ③ ② ④), 필터(기간·빠른기간·사업부·센터·코디 멀티·계약 기준 [발생|분배 코호트] 기본 발생), ③ 표 6행 + 실제 분배일 범위 표기 + 「추정」 표기, ② 보기 칩 4개 + 재콜/재재콜, ④ 합계 행 맨 위·머리 클릭 정렬(`pdSortTable` 재사용)·코디 ▶ 일자별/DB 분류별 펼침·「CMS 밖 콜 N건 포함」 각주, 92일보다 앞 기간 선택 시 안내. 스타일은 `#page-call-status` 범위 CSS.
- [ ] **Step 2: 옛 탭 삭제** — `nc*`·`tz*` 탭·페이지·헤더·CSS·JS 제거. 지우기 전 `grep`으로 다른 곳에서 쓰는 함수 확인: `tzNormPhone`, `ncRecallLevel`(공용 db 파서), `tzParseCti`(옛 cti 이관용 — 이관 경로째 정리 가능하면 정리) 등은 남기거나 공용 절로 옮긴다. `SRC_TABS`·`srcTouched`·`srcRefreshCurrentTab`·`applyAuth` 로더·AUTH 탭 목록에서 `talkis-perf`·`naesaegim-call` 제거. 남은 참조 0건 확인: `grep -an "ncOnShow\|tzOnShow\|naesaegim-call\|talkis-perf" index.html` → 출력 없음.
- [ ] **Step 3: 검증** — 스크립트 문법(`new Function` 루프, 앞선 작업과 같은 방식), `node --test wm_dash/tests/` PASS, 로컬 서버에서 12/7 하루로 ④ 합계 시도 = Task 3 Step 5 숫자(같은 시각까지면 13,379, 하루 전체면 CTI 다운로드 로그의 코디 건수와 일치)·콘솔 에러 0.
- [ ] **Step 4: CLAUDE.md** — nc·tz 절을 「콜 현황 탭 (cl*)」 절로 교체(데이터 출처, 코디 판정, 지표 출처 표, 계약 분류, 토글, 동기화 92일, cms_auto `calls.mjs`·`afterDb`). 루트 CLAUDE.md 프로젝트 표에 `cms_auto/calls.mjs` 한 줄.
- [ ] **Step 5: Task 1 Step 6 소급 확인 결과를 사용자에게 보고.**
- [ ] **Step 6: 커밋** → 사용자에게 결과 보고 후 "배포해줘"를 받으면 배포.
