// 4과제 Packet Tracer 풀이 랩
//   node tools/vmlab/pt.js build --base <지급.pkt> --steps <단계-장비.json> --out <랩\ID.pkt>
//       장비(<NAME>)별로 고른 요구사항까지의 모범답안(ios 블록)을 RUNNINGCONFIG·STARTUPCONFIG 뒤에 붙여 다시 암호화 → PT로 열기
//   node tools/vmlab/pt.js grade --pkt <저장한.pkt> --script <채점스크립트.txt> --out <폴더>
//       저장된 파일의 장비별 running-config로 "# 기대:" 정규식 판정 (show 명령의 동작 결과는 볼 수 없음 — 설정 기준)
//   node tools/vmlab/pt.js selftest <파일.pkt>   해독 → 다시 암호화 → 해독이 같은지, EAX 태그가 원본과 같은지
// 형식(ptdecode.js와 같음): 역순+XOR(n-i·n) → Twofish-EAX(key 0x89×16, nonce 0x10×16, 태그 16) → XOR(m-i) → BE 길이 4바이트 + zlib
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const TF = require(path.join(__dirname, '..', 'node_modules', 'twofish')).twofish();
const { decode, configs } = require(path.join(__dirname, '..', 'ptdecode.js'));
const PKA = require('./pka.js');
const args = process.argv.slice(2);
const opt = k => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : null; };

const KEY = new Array(16).fill(0x89), NONCE = new Array(16).fill(0x10);
const E = a => TF.encrypt(KEY, a);
const dbl = b => { const o = new Array(16); let c = 0; for (let i = 15; i >= 0; i--) { const v = (b[i] << 1) | c; o[i] = v & 0xff; c = (b[i] >> 7) & 1; } if (b[0] & 0x80) o[15] ^= 0x87; return o; };
const L0 = E(new Array(16).fill(0)), K1 = dbl(L0), K2 = dbl(K1);
// OMAC^t(M) = CMAC(K, [t]_16 || M)
function omac(t, msg) {
  const tb = new Array(16).fill(0); tb[15] = t;
  const data = Buffer.concat([Buffer.from(tb), Buffer.from(msg)]);
  const nb = Math.ceil(data.length / 16); let x = new Array(16).fill(0);
  for (let b = 0; b < nb; b++) {
    const blk = Array.from(data.subarray(b * 16, b * 16 + 16));
    if (b === nb - 1) {
      if (blk.length === 16) for (let k = 0; k < 16; k++) blk[k] ^= K1[k];
      else { blk.push(0x80); while (blk.length < 16) blk.push(0); for (let k = 0; k < 16; k++) blk[k] ^= K2[k]; }
    }
    x = E(x.map((v, k) => v ^ blk[k]));
  }
  return x;
}
function keystream(len) {
  const N = omac(0, NONCE), blocks = Math.ceil(len / 16), ctr = new Array(blocks * 16), c = N.slice();
  for (let b = 0; b < blocks; b++) { for (let k = 0; k < 16; k++) ctr[b * 16 + k] = c[k]; for (let k = 15; k >= 0; k--) { c[k] = (c[k] + 1) & 0xff; if (c[k] !== 0) break; } }
  return { N, ks: E(ctr) };
}
function encode(xml) {
  const raw = Buffer.from(xml, 'utf8'), comp = zlib.deflateSync(raw);
  const pt = Buffer.alloc(4 + comp.length); pt.writeUInt32BE(raw.length, 0); comp.copy(pt, 4);
  const m = pt.length, { N, ks } = keystream(m), ct = Buffer.alloc(m);
  for (let i = 0; i < m; i++) ct[i] = pt[i] ^ ks[i] ^ ((((m - i) % 256) + 256) % 256);
  const H = omac(1, []), C = omac(2, ct), tag = Buffer.from(N.map((v, k) => v ^ H[k] ^ C[k]));
  const s1 = Buffer.concat([ct, tag]), n = s1.length, out = Buffer.alloc(n);
  for (let i = 0; i < n; i++) out[n - 1 - i] = s1[i] ^ ((((n - i * n) % 256) + 256) % 256);
  return out;
}
function tagOf(buf) { // 원본 파일의 저장된 태그와 계산한 태그
  const n = buf.length, s1 = Buffer.alloc(n);
  for (let i = 0; i < n; i++) s1[i] = buf[n - 1 - i] ^ ((((n - i * n) % 256) + 256) % 256);
  const ct = s1.subarray(0, n - 16), N = omac(0, NONCE), H = omac(1, []), C = omac(2, ct);
  return { stored: s1.subarray(n - 16).toString('hex'), calc: Buffer.from(N.map((v, k) => v ^ H[k] ^ C[k])).toString('hex') };
}

const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// PT는 파일을 열 때 설정의 "vlan N / name X"와 "vtp mode"를 적용하지 않는다(vlan.dat = XML <VLANS>·<VTP>) → XML에 직접 넣는다
const VTP_MODE = { server: 0, client: 1, transparent: 2 }; // PT 9.0에서 저장해 확인한 값(0·1)
function vlanDat(body, lines) {
  const vl = new Map(), vtp = {}; let cur = null;
  for (const l of lines) {
    let m;
    if ((m = l.match(/^vlan (\d+)$/))) { cur = m[1]; if (!vl.has(cur)) vl.set(cur, null); continue; }
    if (cur && (m = l.match(/^\s+name (\S+)/))) { vl.set(cur, m[1]); continue; }
    if (!/^\s/.test(l)) cur = null;
    if ((m = l.match(/^vtp (domain|password|version) (\S+)/))) vtp[m[1]] = m[2];
    if ((m = l.match(/^vtp mode (server|client|transparent)/))) vtp.mode = VTP_MODE[m[1]];
  }
  if (vl.size) body = body.replace(/<VLANS>([\s\S]*?)<\/VLANS>/g, (all, inner) => {
    const indent = (inner.match(/\n(\s*)<VLAN\b/) || [, '          '])[1];
    for (const [n, nm] of vl) {
      if (/^(1|100[2-5])$/.test(n)) continue;
      const name = nm || `VLAN${n.padStart(4, '0')}`;
      const re = new RegExp(`<VLAN\\b[^>]*\\bnumber="${n}"[^>]*/>`);
      if (re.test(inner)) { if (nm) inner = inner.replace(re, t => t.replace(/\bname="[^"]*"/, `name="${esc(name)}"`)); continue; }
      const tag = `<VLAN number="${n}"${/<VLAN\b[^>]*\brspan=/.test(inner) ? ' rspan="0"' : ''} name="${esc(name)}"/>`; // 옛 버전(PT 6) 파일엔 rspan이 없음
      const at = inner.search(/<VLAN\b[^>]*\bnumber="100[2-5]"/);
      inner = at >= 0 ? inner.slice(0, at) + tag + `\n${indent}` + inner.slice(at) : inner.replace(/\s*$/, m => `\n${indent}${tag}${m}`);
    }
    return `<VLANS>${inner}</VLANS>`;
  });
  // "license boot module c2900 technology-package uck9" → 재부팅 없이 켜진 상태로(공식 솔루션 파일의 값: CURRENT_BOOT 2, NEXT_REBOOT 2, Active, In Use)
  //   (PT는 라이선스가 꺼져 있으면 파일을 열 때 telephony-service 같은 줄을 버린다)
  for (const l of lines) {
    const ie = l.match(/^license boot level (\S+)/); // IE-2000: 기본 lanbase에는 l2nat 명령이 없다. 라이선스는 하나만 켜지고 명령 묶음 이름도 바뀐다(PT 샘플 l2nat_portChannel.pkt의 값)
    if (ie && /<TECHNOLOGY>ie2k</.test(body)) {
      body = body.replace(/<LICENSE>([\s\S]*?)<\/LICENSE>/g, (all, t) => { const n = (t.match(/<FEATURE_NAME>([^<]*)</) || [])[1]; if (!n) return all; const on = n === ie[1];
        return `<LICENSE>${t.replace(/<CURRENT_BOOT>[^<]*</, `<CURRENT_BOOT>${on ? 2 : 1}<`).replace(/<NEXT_REBOOT>[^<]*</, `<NEXT_REBOOT>${on ? 2 : 0}<`).replace(/<LICENSE_STATE>[^<]*</, `<LICENSE_STATE>Active, ${on ? 'In Use' : 'Not in Use, EULA accepted'}<`)}</LICENSE>`; });
      body = body.replace(/(<CURRENT_COMMAND_SET>2000_[\d.]+_EY)[^<]*</, (all, p) => `${p}${ie[1] === 'enhancedlanbase' ? '_enhancedlanbase' : ''}<`);
      continue;
    }
    const m = l.match(/^license boot module \S+ technology-package (\S+)/); if (!m) continue;
    body = body.replace(/<LICENSE>([\s\S]*?)<\/LICENSE>/g, (all, t) => !new RegExp(`<FEATURE_NAME>${m[1]}</FEATURE_NAME>`).test(t) ? all
      : `<LICENSE>${t.replace(/<CURRENT_BOOT>[^<]*</, '<CURRENT_BOOT>2<').replace(/<NEXT_REBOOT>[^<]*</, '<NEXT_REBOOT>2<').replace(/<LICENSE_STATE>[^<]*</, '<LICENSE_STATE>Active, In Use<')}</LICENSE>`);
  }
  const F = { domain: 'DOMAIN_NAME', password: 'PASSWORD', version: 'VERSION', mode: 'MODE' };
  if (Object.keys(vtp).length) body = body.replace(/<VTP>([\s\S]*?)<\/VTP>/g, (all, inner) => {
    for (const [k, v] of Object.entries(vtp)) inner = inner.replace(new RegExp(`<${F[k]}>[^<]*</${F[k]}>`), `<${F[k]}>${esc(String(v))}</${F[k]}>`);
    return `<VTP>${inner}</VTP>`;
  });
  return body;
}

// byHost = 장비별 ios 설정, ptHost = 장비별 ```pt 설정(PC·서버 화면 설정, pka.js). 활동 파일(.pka)은 현재 네트워크에만 넣는다(초기·정답·채점표는 그대로)
function inject(xml, byHost, ptHost) {
  let r; const out = PKA.mapCurrent(xml, cur => { r = injectNet(cur, byHost, ptHost || {}); return r.xml; });
  return { ...r, xml: out };
}
function injectNet(xml, byHost, ptHost) {
  const bad = [], devices = {};
  if (Object.keys(ptHost).length) {
    for (const m of xml.matchAll(/<DEVICE>([\s\S]*?)<\/DEVICE>/g)) devices[((m[1].match(/<NAME[^>]*>([^<]*)<\/NAME>/) || [])[1] || '').toLowerCase()] = m[1];
    xml = xml.replace(/<DEVICE>([\s\S]*?)<\/DEVICE>/g, (all, body) => {
      const name = (body.match(/<NAME[^>]*>([^<]*)<\/NAME>/) || [])[1] || '', t = ptHost[name.toLowerCase()]; if (!t) return all;
      const x = PKA.applyPt(body, t, devices); x.bad.forEach(b => bad.push(`${name}: ${b}`)); return `<DEVICE>${x.body}</DEVICE>`;
    });
  }
  let done = [];
  const out = xml.replace(/<DEVICE>([\s\S]*?)<\/DEVICE>/g, (all, body) => {
    const name = (body.match(/<NAME[^>]*>([^<]*)<\/NAME>/) || [])[1] || '';
    const add = byHost[name.toLowerCase()]; if (!add) return all;
    const lines0 = add.split('\n').map(l => l.replace(/\s+$/, '')).filter(l => l.trim() && !/^\s*!/.test(l) && !/^(end|write( memory)?|wr|exit|configure terminal|conf t|enable)$/i.test(l.trim()));
    // PT는 설정 줄의 vlan N / name X를 파일을 열 때 제대로 반영하지 못한다(마지막 vlan 이름이 VLAN0NNN으로 남음)
    //   → vlan 블록은 설정 줄에서 빼고 vlanDat()로 XML <VLANS>(vlan.dat)에 직접 넣는다
    const lines = [];
    let inVlan = false;
    for (const l of lines0) { if (/^vlan \d/.test(l)) { inVlan = true; continue; } if (inVlan && /^\s/.test(l)) continue; inVlan = false; lines.push(l); }
    const noGlob = lines.filter(l => /^no \S/.test(l)).map(l => l.slice(3));
    const put = (b, tag) => b.replace(new RegExp(`(<${tag}>)([\\s\\S]*?)(\\s*)(</${tag}>)`), (m, a, inner, ws, z) => {
      const indent = (inner.match(/\n(\s*)<LINE>/) || [, '      '])[1];
      inner = inner.replace(/\s*<LINE>end<\/LINE>\s*$/, '');
      for (const no of noGlob) inner = inner.replace(/\s*<LINE>([^<]*)<\/LINE>/g, (x, t) => t === no || t.startsWith(no + ' ') ? '' : x); // 지급 설정에 있던 줄 지우기(예: no enable secret)
      return a + inner + lines.concat(['end']).map(l => `\n${indent}<LINE>${esc(l)}</LINE>`).join('') + ws + z;
    });
    let b = put(body, 'RUNNINGCONFIG'); b = put(b, 'STARTUPCONFIG');
    // 지급 파일에서 저장(write)한 적 없는 장비는 <STARTUPCONFIG/>가 비어 있다 → running-config를 그대로 넣는다(안 넣으면 전원을 껐다 켤 때 설정이 사라짐)
    const run = (b.match(/<RUNNINGCONFIG>([\s\S]*?)<\/RUNNINGCONFIG>/) || [])[1];
    if (run) b = b.replace(/<STARTUPCONFIG\s*\/>/, () => `<STARTUPCONFIG>${run}</STARTUPCONFIG>`);
    const hn = lines.map(l => l.match(/^hostname\s+(\S+)/)).filter(Boolean).pop();
    if (hn) b = b.replace(/<SYS_NAME>[^<]*<\/SYS_NAME>/, `<SYS_NAME>${esc(hn[1])}</SYS_NAME>`);
    b = vlanDat(b, lines0);
    done.push(`${name}(${lines0.length}줄)`);
    return `<DEVICE>${b}</DEVICE>`;
  });
  return { xml: out, done, bad };
}

function build() {
  const base = opt('base'), outF = opt('out'), stepsF = opt('steps');
  const xml = decode(fs.readFileSync(base));
  const steps = stepsF && fs.existsSync(stepsF) ? [].concat(JSON.parse(fs.readFileSync(stepsF, 'utf8').replace(/^﻿/, ''))) : [];
  const byHost = {}, ptHost = {};
  for (const s of steps) if (s.type === 'pt' && s.host) { const k = s.host.toLowerCase(); ptHost[k] = (ptHost[k] ? ptHost[k] + '\n' : '') + s.text.replace(/\r/g, ''); }
  for (const s of steps) { if (s.type !== 'ios' || !s.host) continue; const k = s.host.toLowerCase(); byHost[k] = (byHost[k] ? byHost[k] + '\n' : '') + s.text.replace(/\r/g, ''); }
  const names = configs(xml).map(c => c.name.toLowerCase());
  const miss = [...new Set([...Object.keys(byHost), ...Object.keys(ptHost)])].filter(k => !names.includes(k));
  const r = inject(xml, byHost, ptHost);
  // 케이블 길이 효과가 켜져 있으면 PC ↔ 스위치 케이블이 긴 지급 파일에서 링크가 빨간색으로 남는다(2017 PC9~11) → 끈다. 채점과는 상관없음
  r.xml = r.xml.replace(/(<ENABLE_CABLE_LENGTH_EFFECTS>)true(?=<)/g, '$1false');
  const enc = encode(r.xml);
  if (decode(enc) !== r.xml) { console.error('다시 해독한 결과가 다릅니다 — 저장하지 않음'); process.exit(1); }
  fs.mkdirSync(path.dirname(path.resolve(outF)), { recursive: true });
  fs.writeFileSync(outF, enc);
  console.log(`PT 파일: ${path.resolve(outF)}  (${Math.round(enc.length / 1024)}KB)`);
  console.log(`  설정 넣은 장비: ${r.done.join(' ') || '없음(주소만 — 지급 파일 그대로)'}`);
  if (Object.keys(ptHost).length) console.log(`  화면 설정 넣은 장비: ${Object.keys(ptHost).filter(k => names.includes(k)).map(k => k.toUpperCase()).join(' ')}`);
  for (const b of r.bad) console.log(`  ⚠ 넣지 못한 설정 ${b}`);
  if (miss.length) console.log(`  ⚠ 파일에 없는 장비: ${miss.join(', ')}`);
}

function grade() {
  const f = opt('pkt'), sc = opt('script'), out = path.resolve(opt('out') || '.');
  // 활동 파일(.pka)은 파일 안의 채점 항목으로 채점한다
  const xml = decode(fs.readFileSync(f));
  if (PKA.isActivity(xml)) { PKA.report(f, out); if (!sc || !fs.existsSync(sc)) return; console.log(''); }
  let cs = []; PKA.mapCurrent(xml, c => { cs = configs(c); return c; }); // .pka는 현재 네트워크만(초기·정답 네트워크에도 같은 이름 장비가 있다)
  const scr = PKA.screens(xml); // PC·서버·공유기 화면 설정(```pt 명령과 같은 글)
  for (const n in scr) { const x = cs.find(c => c.name === n); if (x) x.extra = [x.extra, scr[n]].filter(Boolean).join('\n'); else cs.push({ name: n, config: '', extra: scr[n] }); }
  // running-config + vlan.dat(VLAN 이름·VTP — PT는 running-config에 안 씀) + 화면 설정
  const cfgOf = d => { const x = cs.find(c => c.name.toLowerCase() === (d || '').toLowerCase()); return x ? [x.config, x.extra].filter(Boolean).join('\n').replace(/[ \t]+$/gm, '') : null; }; // PT는 일부 줄 끝에 공백을 남김
  // 블록: # N번 / # 배점: / # 장비: A, B / # 기대: (첫 장비) / ## 장비 B → 그 뒤 # 기대:는 B 것 (3과제 grade.ps1과 같은 형식)
  const blocks = []; let cur = null, sec = null;
  for (const l of fs.readFileSync(sc, 'utf8').replace(/^\uFEFF/, '').replace(/\r/g, '').split('\n')) {
    let m;
    if ((m = l.match(/^#\s*(\d+)번/))) { cur = { no: m[1], devs: [], cmds: [], secs: [], score: 1 }; sec = null; blocks.push(cur); continue; }
    if (!cur) continue;
    if ((m = l.match(/^##\s*(?:장비\s*:?\s*)?(\S+)\s*$/) || l.match(/^##\s*(\S.*?)\s*$/)) && (!/ /.test(m[1]) || cs.some(c => c.name === m[1]))) { sec = { dev: m[1], expect: [] }; cur.secs.push(sec); continue; }
    if ((m = l.match(/^#\s*장비\s*:\s*(.+)$/))) { cur.devs = m[1].split(/[,/ ]+/).map(x => x.trim()).filter(Boolean); continue; }
    if ((m = l.match(/^#\s*기대\s*:\s*(.+)$/))) { if (!sec) { sec = { dev: cur.devs[0] || null, expect: [] }; cur.secs.push(sec); } sec.expect.push(m[1].trim()); continue; }
    if ((m = l.match(/^#\s*없음\s*:\s*(.+)$/))) { if (!sec) { sec = { dev: cur.devs[0] || null, expect: [] }; cur.secs.push(sec); } sec.expect.push('!' + m[1].trim()); continue; }
    if ((m = l.match(/^#\s*배점\s*:\s*([\d.]+)/))) { cur.score = +m[1]; continue; }
    if (l.trim() && !/^\s*#/.test(l)) cur.cmds.push(l);
  }
  const rep = [`# ${path.basename(f)} 채점 출력 (${new Date().toLocaleString('ko-KR')})`, '# Packet Tracer 파일의 장비별 running-config(+vlan.dat·PC/서버 화면 설정) 기준 판정 (show 결과가 필요한 항목은 PT에서 직접 확인)'];
  const sum = [`# ${path.basename(f)} 채점 요약  O=맞음 X=틀림 -=판정 없음 수동=직접 확인`]; let tot = 0, got = 0, man = 0;
  for (const b of blocks) {
    tot += b.score; const devs = b.secs.length ? b.secs.map(x => x.dev) : b.devs;
    rep.push('', `===== ${b.no}번 · 장비: ${devs.join(', ') || '?'} =====`, ...b.cmds.map(x => `(채점 명령) ${x}`));
    let r, miss = [];
    if (!b.secs.some(s => s.expect.length)) { r = '-'; // 기대 줄이 없으면 맞음으로 세지 않는다(장비 구역만 있는 번호 포함)
      man++; rep.push('(기대 줄 없음 — PT에서 직접 확인)'); }
    else {
      let noCfg = false;
      for (const s of b.secs) {
        const c = cfgOf(s.dev); rep.push(`--- ${s.dev}`);
        if (c === null) { noCfg = true; rep.push('(파일에 이 장비가 없음)'); continue; }
        for (const e of s.expect) { const neg = e.startsWith('!'), re = neg ? e.slice(1) : e; const ok = new RegExp(re, 'im').test(c) !== neg; if (!ok) miss.push(`${s.dev}: ${e}`); rep.push(`${ok ? '  ✓' : '  ✗'} ${e}`); }
      }
      r = noCfg ? '수동' : miss.length ? 'X' : 'O'; if (r === 'O') got += b.score; if (r === '수동') man++;
      rep.push(`[판정] ${r}`);
    }
    sum.push(`${b.no.padStart(4)}번  ${r}  ${devs.join(',').padEnd(14)} ${String(b.score).padStart(4)}점  ${miss.slice(0, 3).join(' / ')}`);
  }
  sum.push(`합계(자동 판정): ${Math.round(got * 100) / 100} / ${Math.round(tot * 100) / 100}점   (판정 없음·수동 ${man}개)`);
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, '채점출력.txt'), rep.join('\n') + '\n', 'utf8');
  fs.writeFileSync(path.join(out, '채점요약.txt'), sum.join('\n') + '\n', 'utf8');
  const cdir = path.join(out, 'configs'); fs.mkdirSync(cdir, { recursive: true });
  for (const c of cs) if (c.config || c.extra) fs.writeFileSync(path.join(cdir, c.name.replace(/[\\/:*?"<>|]/g, '_') + '.txt'), [c.config, c.extra].filter(Boolean).join('\n') + '\n', 'utf8');
  console.log(sum.join('\n')); console.log(`saved: ${path.join(out, '채점출력.txt')}`);
}

function selftest() {
  const buf = fs.readFileSync(args[1]); const t = tagOf(buf);
  const xml = decode(buf), enc = encode(xml), back = decode(enc);
  console.log(`태그 저장=${t.stored}\n태그 계산=${t.calc}  ${t.stored === t.calc ? '일치' : '불일치'}`);
  console.log(`재암호화 후 해독 ${back === xml ? '일치' : '불일치'} (${xml.length}자)`);
}

module.exports = { encode, inject };
if (require.main === module) {
  if (args[0] === 'build') build(); else if (args[0] === 'grade') grade(); else if (args[0] === 'selftest') selftest();
  else { console.error('usage: pt.js build|grade|selftest ...'); process.exit(1); }
}
