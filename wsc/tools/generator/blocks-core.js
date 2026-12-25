// 서비스×난이도 블록 공용 로직 — Node(tools/blocks.js CLI·random_task.js --block)와 생성기 화면(서비스 블록 탭)이 같은 코드를 쓴다
//   render(block, 난이도 이름, seed, override, rng) → { block, total, minutes, files: { 과제지.md, 모범답안.md, 채점스크립트.txt, 채점기준표.md } }
//   block = tools/blocks/<서비스>.js 의 { params, build }, rng = gen-core rng(mulberry32)
//   sha256b64: 순수 JS SHA-256(base64) — 화면에는 Node crypto가 없어서 DNS 블록 TSIG 비밀값을 이걸로 만든다(Node crypto와 같은 값)
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./cmd-help'));
  else root.WSCBlocksCore = factory(root.WSCCmdHelp);
})(typeof self !== 'undefined' ? self : this, function (CH) {
  'use strict';
  const LEVELS = { 하: 1, 중: 2, 상: 3 };
  const GA = ['가', '나', '다', '라', '마', '바'];

  function render(mod, levelName, seed, override, rng) {
    const level = LEVELS[levelName];
    if (!level) throw new Error('--level 은 하, 중, 상 중 하나');
    const block = mod.build(mod.params(rng(seed), override), level);
    const total = block.sections.reduce((s, x) => s + x.checks.reduce((a, c) => a + c.pts, 0), 0);
    const minutes = block.sections.reduce((s, x) => s + x.minutes, 0);
    const title = `${block.name} 연습 과제 (난이도 ${levelName}, seed ${seed})`;

    const cover = `<table class="cover keep"><tbody><tr><td>직 종 명</td><td>IT네트워크시스템</td><td>과 제 명</td><td>Linux Environments</td><td>과제번호</td><td>제${block.section}과제</td></tr></tbody></table>`;
    const task = [`# ${title}`, '', cover, '', `- 예상 소요: ${minutes}분 · 배점: ${total}점 · Debian 13.2`, '- 관리자 "root", 기본 사용자 "sysop", 암호 "Skill39\\*\\*"', '',
      '## 2. 과제 요구사항', ''];
    const answer = [`# ${title} — 모범답안`, ''];
    const script = [`# ${title} 채점 스크립트`, ''];
    const grade = [`# ${title} — 채점기준표`, '', '| 번호 | 항목 | 장비 | 명령 | 기대 출력(정규식) | 배점 |', '|---|---|---|---|---|---|'];
    let no = 0;
    block.sections.forEach((s, i) => {
      task.push(`### ${GA[i]}. ${s.title}`, '', ...s.req.map(r => `- ${r}`), '');
      const nums = s.checks.map(c => {
        no++;
        script.push(`# ${no}번`, `# 장비: ${c.host}`, ...c.expect.map(e => `# 기대: ${e}`), `# 배점: ${c.pts}`, ...c.cmds, '');
        const cell = x => x.replace(/\|/g, '\\|');
        grade.push(`| ${no} | ${c.title} | ${c.host} | \`${cell(c.cmds.join(' ; '))}\` | \`${cell(c.expect.join('  &  '))}\` | ${c.pts} |`);
        return `[${no}]`;
      });
      const body = s.answer(), first = no - s.checks.length + 1;
      answer.push(`## ${GA[i]}. ${s.title}  ${nums.join(' ')}`, '', ...body.flatMap(x => [x, '']), ...CH.notes(body.join('\n'), s.checks.map((c, j) => ({ no: first + j, title: c.title, parts: [{ dev: c.host, cmds: c.cmds, expect: c.expect }] }))));
    });
    task.push('## 3. 부록', '', '### 가. 시스템 구성표', '', '<table><thead><tr><th>Device</th><th>IP Address</th><th>Services</th><th>Note</th></tr></thead><tbody>',
      ...block.devices.map(d => `<tr><td>${d.name}</td><td>${d.ip}/24</td><td>${d.svc}</td><td></td></tr>`), '</tbody></table>', '');
    return { block, total, minutes, files: { '과제지.md': task.join('\n'), '모범답안.md': answer.join('\n'), '채점스크립트.txt': script.join('\n'), '채점기준표.md': grade.join('\n') + '\n' } };
  }
  // 폴더 이름(tasks/<N>과제/B-<서비스>-L<1~3>-<seed>)
  const slug = (service, levelName, seed) => `B-${service.toUpperCase()}-L${LEVELS[levelName]}-${seed}`;

  // SHA-256 (FIPS 180-4) → base64. 입력은 UTF-8 문자열
  function sha256b64(str) {
    const K = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
    const bytes = [];
    for (const ch of unescape(encodeURIComponent(str))) bytes.push(ch.charCodeAt(0));
    const bitLen = bytes.length * 8;
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) bytes.push(0);
    for (let i = 7; i >= 0; i--) bytes.push(i >= 4 ? 0 : (bitLen >>> (i * 8)) & 0xff);
    const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19], W = new Array(64);
    const rotr = (x, n) => (x >>> n) | (x << (32 - n));
    for (let o = 0; o < bytes.length; o += 64) {
      for (let t = 0; t < 16; t++) W[t] = (bytes[o + t * 4] << 24) | (bytes[o + t * 4 + 1] << 16) | (bytes[o + t * 4 + 2] << 8) | bytes[o + t * 4 + 3];
      for (let t = 16; t < 64; t++) {
        const s0 = rotr(W[t - 15], 7) ^ rotr(W[t - 15], 18) ^ (W[t - 15] >>> 3), s1 = rotr(W[t - 2], 17) ^ rotr(W[t - 2], 19) ^ (W[t - 2] >>> 10);
        W[t] = (W[t - 16] + s0 + W[t - 7] + s1) | 0;
      }
      let [a, b, c, d, e, f, g, h] = H;
      for (let t = 0; t < 64; t++) {
        const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25), ch = (e & f) ^ (~e & g), t1 = (h + S1 + ch + K[t] + W[t]) | 0;
        const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22), mj = (a & b) ^ (a & c) ^ (b & c), t2 = (S0 + mj) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0; H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }
    const out = []; for (const w of H) out.push((w >>> 24) & 0xff, (w >>> 16) & 0xff, (w >>> 8) & 0xff, w & 0xff);
    const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    let s = '';
    for (let i = 0; i < out.length; i += 3) {
      const n = (out[i] << 16) | ((out[i + 1] || 0) << 8) | (out[i + 2] || 0);
      s += A[(n >> 18) & 63] + A[(n >> 12) & 63] + (i + 1 < out.length ? A[(n >> 6) & 63] : '=') + (i + 2 < out.length ? A[n & 63] : '=');
    }
    return s;
  }

  return { LEVELS, render, slug, sha256b64 };
});
