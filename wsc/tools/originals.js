// 기출 원본 폴더(전국기능경기대회) 찾기 — 원본이 있는 PC에서만 쓰는 도구(extract·doctables·grading·hosts·exam_*·cards)가 부른다.
//   1) 환경변수 WSC_ORIGINALS  2) wsc 폴더에서 위로 올라가며 "<상위>/전국기능경기대회"  3) 바탕화면/전국기능경기대회
// 저장소 폴더가 2027_WSC(예전) → SIT/wsc(2026-12-14 통합, 2026-12-15 이름 ITNSA/wsc)로 한 단계 깊어져서 '../../전국기능경기대회' 고정 경로 대신 이것을 쓴다.
// 원본은 읽기 전용 — 이 경로 아래에 쓰는 것은 기록 폴더(2027 WSC/)뿐이다.
'use strict';
const fs = require('fs'), path = require('path'), os = require('os');
const NAME = '전국기능경기대회';
function originals() {
  if (process.env.WSC_ORIGINALS) return path.resolve(process.env.WSC_ORIGINALS);
  for (let d = path.resolve(__dirname, '..'); ; d = path.dirname(d)) {
    const p = path.join(d, NAME);
    if (fs.existsSync(p)) return p;
    if (path.dirname(d) === d) break;
  }
  return path.join(os.homedir(), 'Desktop', NAME);
}
module.exports = originals;
