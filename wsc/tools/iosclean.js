#!/usr/bin/env node
// IOS running-config에서 기본값·빈 인터페이스·잡음 줄을 제거해 "실제로 설정한 것"만 남긴다.
// 사용법: node tools/iosclean.js <configs 폴더> [장비이름 ...]   → 표준출력
'use strict';
const fs = require('fs');
const path = require('path');

const NOISE_TOP = /^(!|end$|version |no service |service timestamps|boot-start|boot-end|license udi|control-plane|no ip cef|no ipv6 cef|ip cef$|no ip domain-lookup|spanning-tree mode pvst$|spanning-tree extend system-id|no cdp|ip classless|ip flow-export|no ip http|ip http server|ntp|banner motd \^C\^C|crypto pki)/;
const DEFAULT_CHILD = /^(mac-address [0-9a-f.]+|no ip address|shutdown|duplex auto|speed auto|switchport mode access$|negotiation auto|clock rate 2000000)$/;

function clean(cfg) {
  const lines = cfg.split(/\r?\n/).filter(l => l.trim() !== '');
  const blocks = [];
  for (const l of lines) {
    if (/^\S/.test(l)) blocks.push({ head: l, kids: [] });
    else if (blocks.length) blocks[blocks.length - 1].kids.push(l.trim());
  }
  const out = [];
  for (const b of blocks) {
    if (/^! /.test(b.head) && !b.kids.length) { out.push(b.head); continue; } // 머리 주석 유지
    if (NOISE_TOP.test(b.head) && !b.kids.length) continue;
    if (/^line (con|aux|vty)/.test(b.head)) {
      const k = b.kids.filter(x => !/^(login$|transport input none|exec-timeout)/.test(x));
      if (!k.length) continue;
      out.push(b.head, ...k.map(x => ' ' + x)); continue;
    }
    if (/^interface /.test(b.head)) {
      const k = b.kids.filter(x => !DEFAULT_CHILD.test(x));
      if (!k.length) continue;
      out.push(b.head, ...k.map(x => ' ' + x)); continue;
    }
    out.push(b.head, ...b.kids.map(x => ' ' + x));
  }
  return out.join('\n');
}

if (require.main === module) {
  const dir = process.argv[2];
  const only = process.argv.slice(3);
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.txt'))) {
    const name = f.replace(/\.txt$/, '');
    if (only.length && !only.includes(name)) continue;
    console.log(clean(fs.readFileSync(path.join(dir, f), 'utf8')) + '\n');
  }
}
module.exports = { clean };
