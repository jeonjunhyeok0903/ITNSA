#!/usr/bin/env node
// 기출 과제지 "시스템 구성표"에서 호스트별 IP 추출 → data/hosts.json
// 사용법: node tools/hosts.js [--show 2024-1] [--only 2018-1,2019-4-서울]   (--only: 그 기출만 다시 만들고 나머지는 기존 hosts.json 값 그대로)
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
const SRC = require('./originals')(); // 기출 원본 폴더(tools/originals.js)
const cat = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/catalog.json'), 'utf8'));
const manualPath = path.join(ROOT, 'data/hosts.manual.json');
const manual = fs.existsSync(manualPath) ? JSON.parse(fs.readFileSync(manualPath, 'utf8')) : {};

const IP4 = /\b(?:\d{1,3}\.){3}\d{1,3}(?:\/\d{1,2})?\b/g;
const IP6 = /\b[0-9a-f]{1,4}(?::[0-9a-f]{0,4}){2,7}(?:\/\d{1,3})?/gi;
const STOP = new Set('DHCP GUI CLI CUI Routing DNS Web WEB IP Address Device Devices Services Service Note Notes Hostname HostName FQDN Platform Interface IPv4 IPv6 Debian Windows Server Linux NAT VLAN Gateway Mask Subnet OS Role Roles Core Desktop VMnet Network Description Domain DC CA NTP Mail VPN SVI Loopback Trunk Access Port Ports N/A none None Static Auto Default Internet External Internal DMZ WAN LAN Cisco IOS IOSv IOSvL2 ASA ASAv Router Switch Host Name Vlan Gi Fa Se Eth ens33 ens34 ens35 ens36 ens37 ens38 ens39 eth0 eth1 eth2 Ethernet0 Ethernet1'.split(' '));

function text(rel) {
  if (/\.pdf$/i.test(rel)) return execFileSync('pdftotext', ['-enc', 'UTF-8', '-raw', path.join(SRC, rel), '-'], { maxBuffer: 64 << 20 }).toString('utf8');
  const p = path.join(ROOT, 'corpus', rel + '.txt');
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
}
const isIP = (t) => /^(?:\d{1,3}\.){3}\d{1,3}(?:\/\d{1,2})?$/.test(t) || (/^[0-9a-f]{1,4}(?::[0-9a-f]{0,4}){2,7}(?:\/\d{1,3})?$/i.test(t) && t.includes('::') || /^[0-9a-f]{1,4}(:[0-9a-f]{1,4}){7}/i.test(t));
const isHostTok = (t) => /^[A-Za-z][A-Za-z0-9_-]{1,24}(?:\.[A-Za-z0-9-]+){0,4}$/.test(t) && !STOP.has(t) && !STOP.has(t.split('.')[0]) && !/^(ens|eth|gi|fa|se|vlan|lo|tun|wg|br)\d/i.test(t) && !/^(Gig|Fast|Serial|Ethernet|Tunnel|Port-channel)/i.test(t);

const NOISE = new Set('range nic ni sw aaaa prefix outside inside ipsec-profile forwarder ns www vpn web site1 site2 office skill39 internet workgroup wsc2019 virtual user webservice distribution hsrp dhcpv6 csr1000v isr ici ftp crl chat db main sub sub2 proxy intra mon da da2 extra stand itnsa'.split(' '));
function parse(t) {
  const idx = Math.max(t.lastIndexOf('구성표'), t.lastIndexOf('IP 할당'), t.lastIndexOf('주소표'));
  let hosts = parseRegion(idx >= 0 ? t.slice(idx) : t);
  if (hosts.length < 3) hosts = parseRegion(t);
  return hosts;
}
function parseRegion(region) {
  const toks = region.split(/│|\n|\t| {2,}|\s\/\s/).map(s => s.trim()).filter(Boolean)
    .flatMap(s => (s.match(IP4) || s.match(IP6)) && !isIP(s) ? s.split(/[\s,]+/) : [s]);
  const hosts = []; let cur = null, curAt = -9;
  for (let i = 0; i < toks.length; i++) {
    const tk = toks[i];
    if (isHostTok(tk) && !NOISE.has(tk.split('.')[0].toLowerCase()) && !(cur && i - curAt <= 3 && !cur.ip4.length && !cur.ip6.length && !cur.dhcp)) {
      const ahead = toks.slice(i + 1, i + 5);
      if (ahead.some(a => isIP(a) || /^DHCP/i.test(a))) {
        const name = tk.split('.')[0];
        cur = hosts.find(h => h.name.toLowerCase() === name.toLowerCase());
        if (!cur) { cur = { name, fqdn: tk.includes('.') ? tk : '', ip4: [], ip6: [], dhcp: false }; hosts.push(cur); }
        curAt = i;
        continue;
      }
    }
    if (!cur) continue;
    if (/^(?:\d{1,3}\.){3}\d{1,3}/.test(tk) && isIP(tk)) { if (!cur.ip4.includes(tk) && !/^255\./.test(tk)) cur.ip4.push(tk); }
    else if (isIP(tk) && tk.includes(':')) { if (!cur.ip6.includes(tk)) cur.ip6.push(tk); }
    else if (/^DHCP/i.test(tk)) cur.dhcp = true;
  }
  return hosts.filter(h => h.ip4.length || h.ip6.length || h.dhcp);
}
function role(name) {
  const n = name.toUpperCase();
  if (/(^|[-_])(FW|ASA)|FIREWALL/.test(n)) return 'firewall';
  if (/ISP|INET|INTERNET/.test(n)) return 'isp';
  if (/(^|[-_])(R\d*|RT\d*|RTR|ROUTER|GW)$|-R\d*$|^R\d+$|^RT\d|ROUTER|^(IR|CR|BR|ER)\d$/.test(n)) return 'router';
  if (/(SW|DS|AS|CS|L2|L3)\d*$|SWITCH|^(DSW|ASW|CSW)/.test(n)) return 'switch';
  if (/CLIENT|CLI$|CNT|PC\d*$|-PC|WIN\d|^CL\d|USER|REMOTE|LAPTOP/.test(n)) return 'client';
  return 'server';
}

const tasks = require('./units')(cat), file = path.join(ROOT, 'data/hosts.json');
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1].split(',') : null;
if (only) for (const x of only) if (!tasks.some(t => t.id === x)) throw new Error(`--only: 없는 기출 ${x}`);
const out = {}, old = only ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
for (const t of tasks) {
  if (only && !only.includes(t.id)) { if (old[t.id]) out[t.id] = old[t.id]; continue; }
  let hosts = manual[t.id] || (t.section === 4 ? [] : parse(text(t.task)));
  hosts = hosts.map(h => Object.assign({ fqdn: '', ip4: [], ip6: [], dhcp: false }, h, { role: h.role || role(h.name) }));
  out[t.id] = hosts;
}
fs.writeFileSync(file, JSON.stringify(out, null, 1), 'utf8');
const show = process.argv.indexOf('--show');
const ids = show > 0 ? [process.argv[show + 1]] : only || Object.keys(out);
for (const id of ids) {
  console.log(`== ${id} (${out[id].length})${manual[id] ? ' [수동]' : ''}`);
  if (show > 0 || out[id].length < 40) console.log('  ' + out[id].map(h => `${h.name}<${h.role[0]}>${h.ip4.join(',')}${h.dhcp ? ' DHCP' : ''}`).join(' | '));
}
