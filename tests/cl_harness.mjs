// 콜 현황 계산 코어 테스트 하네스: index.html에서 열 헬퍼 4개 + CL-CORE 블록을 잘라 vm에서 돌린다.
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HTML = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'index.html'), 'utf8');

function cutLine(re) {   // 한 줄 정의
  const m = HTML.match(re);
  if (!m) throw new Error('하네스: 정의를 못 찾음 ' + re);
  return m[0];
}
function cutFn(name) {   // 여러 줄 함수: 줄 머리 'function name(' 부터 줄 머리 '}' 까지
  const i = HTML.indexOf('\nfunction ' + name + '(');
  if (i < 0) throw new Error('하네스: 함수를 못 찾음 ' + name);
  const line = HTML.slice(i + 1, HTML.indexOf('\n', i + 1));
  if (/}\s*$/.test(line) && (line.match(/{/g) || []).length === (line.match(/}/g) || []).length) return line;
  const j = HTML.indexOf('\n}', i + 1);
  return HTML.slice(i + 1, j + 2);
}
const b = HTML.indexOf('// ==CL-CORE-BEGIN==');
const e = HTML.indexOf('// ==CL-CORE-END==');
if (b < 0 || e < 0) throw new Error('하네스: CL-CORE 블록이 없음');

const src = [
  cutFn('srcDayNum'),
  cutLine(/^const _srcDayStr=.*$/m),
  cutFn('srcDay'),
  cutFn('srcStrCol'),
  cutFn('srcS'),
  HTML.slice(b, e),
].join('\n');

const ctx = { ArrayBuffer, Map, Set, Uint8Array, Uint16Array, Uint32Array, Int8Array, Int32Array, Float32Array, Float64Array, Math, Date, String, Number, Array, Object, JSON, isFinite, parseInt, parseFloat, NaN, Infinity };
vm.createContext(ctx);
vm.runInContext(src + '\n;globalThis.__cl={' + [...HTML.slice(b, e).matchAll(/^function (\w+)\(/gm)].map(m => m[1]).concat(['srcDayNum', 'srcDay', 'srcS', 'srcStrCol']).join(',') + '};', ctx);
export const CL = ctx.__cl;
