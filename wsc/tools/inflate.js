// 생성기 HTML 하나(4.4MB 이하)에 기출 데이터를 다 담으려고 압축해 넣은 것을 화면에서 푸는 작은 함수(raw deflate, 바로 끝나는 동기 방식)
// 브라우저의 DecompressionStream은 비동기라 화면 시작 순서가 바뀌므로 쓰지 않는다. 빌드(random_task.js --build)가 압축 → 풀기 결과를 원본과 비교한다
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WSCInflate = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const LB = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258], LX = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  const DB = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577], DX = DB.map((_, i) => Math.max(0, (i >> 1) - 1));
  const ORD = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
  const tree = lens => { // 길이 → 정준 허프만 표(count: 길이별 개수, sym: 길이·값 순서의 값)
    const count = new Uint16Array(16), off = new Uint16Array(16), sym = new Uint16Array(lens.length);
    for (const l of lens) count[l]++;
    count[0] = 0;
    for (let i = 1; i < 16; i++) off[i] = off[i - 1] + count[i - 1];
    lens.forEach((l, i) => { if (l) sym[off[l]++] = i; });
    return { count, sym };
  };
  // src = 압축한 바이트, size = 풀었을 때 크기
  function inflate(src, size) {
    const out = new Uint8Array(size); let p = 0, o = 0, buf = 0, n = 0;
    const bits = k => { while (n < k) { buf |= src[p++] << n; n += 8; } const v = buf & ((1 << k) - 1); buf >>>= k; n -= k; return v; };
    const sym = t => { let code = 0, first = 0, i = 0; for (let l = 1; l < 16; l++) { code |= bits(1); const c = t.count[l]; if (code - first < c) return t.sym[i + code - first]; i += c; first = (first + c) << 1; code <<= 1; } throw new Error('압축 데이터가 깨졌습니다'); };
    const fixedL = tree(Array.from({ length: 288 }, (_, i) => i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8)), fixedD = tree(new Array(30).fill(5));
    for (let last = 0; !last;) {
      last = bits(1); const type = bits(2); let L = fixedL, D = fixedD;
      if (type === 0) { buf = n = 0; const len = src[p] | src[p + 1] << 8; p += 4; out.set(src.subarray(p, p + len), o); p += len; o += len; continue; }
      if (type === 2) {
        const nl = bits(5) + 257, nd = bits(5) + 1, nc = bits(4) + 4, cl = new Array(19).fill(0), lens = [];
        for (let i = 0; i < nc; i++) cl[ORD[i]] = bits(3);
        const C = tree(cl);
        while (lens.length < nl + nd) { const s = sym(C); if (s < 16) lens.push(s); else { const v = s === 16 ? lens[lens.length - 1] : 0; for (let k = s === 16 ? 3 + bits(2) : s === 17 ? 3 + bits(3) : 11 + bits(7); k--;) lens.push(v); } }
        L = tree(lens.slice(0, nl)); D = tree(lens.slice(nl));
      }
      for (let s; (s = sym(L)) !== 256;) {
        if (s < 256) { out[o++] = s; continue; }
        const len = LB[s - 257] + bits(LX[s - 257]), d = sym(D), dist = DB[d] + bits(DX[d]);
        for (let k = 0; k < len; k++, o++) out[o] = out[o - dist];
      }
    }
    return out;
  }
  const b64 = s => { const t = atob(s), u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); return u; };
  return { inflate, json: (s, size) => JSON.parse(new TextDecoder().decode(inflate(b64(s), size))) };
});
