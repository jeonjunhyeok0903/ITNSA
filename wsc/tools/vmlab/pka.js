// Packet Tracer PC·서버 설정(모범답안 ```pt 블록)과 활동 파일(.pka) 채점
//   ```pt 블록 한 줄 = 명령 하나 (장비 화면에서 하는 설정)
//     ip <주소> <마스크> <게이트웨이>       dhcp                         dns <서버>
//     email <메일주소> <사용자> <암호> <메일서버> [이름]                        mail-domain <도메인> / mail-user <사용자> <암호>
//     dns-record <이름> <IP>               aaa-client <이름> <IP> <키> [radius|tacacs] / aaa-user <사용자> <암호>
//     radius-eap md5                       서버 Radius EAP 허용 방식(WPA2 Enterprise 무선 인증에 필요)
//     wifi <SSID> wpa2-enterprise <사용자> <암호> | wpa2-psk <암호> | open          PC 무선(IP는 dhcp)
//     wan <IP> <마스크> <GW> [DNS] | wan pppoe <사용자> <암호> / lan <IP> <마스크> / dhcp-pool <시작IP> <수> [DNS]     무선 공유기(WRT300N)
//     ap <SSID> wpa2-enterprise <RADIUS IP> <키> | wpa2-psk <암호> | open               무선 공유기 보안
//     ntp-server <키번호> <암호>            cipc-tftp <CME 주소>           bookmark <제목> <URL>  (ASA 웹 VPN 북마크)
//     forward <이름> <포트> <IP> / reserve <장비> <IP>      무선 공유기 포트포워딩(TCP·UDP 둘 다)·DHCP 고정 할당(그 장비의 MAC으로)
//     wifi-card                            PC·서버의 유선 카드를 무선 카드(WMP300N)로 바꿈(케이블이 없을 때만, 전원 끄고 바꾸는 작업)
//     power-adapter                        IP Phone에 전원 어댑터 연결        voip-server <CME 주소>       Home VoIP의 Server Address
//     syslog on                            restore-ios <같은 모델 장비>   (IOS가 없어 ROMMON인 라우터를 되살림)
//   node tools/vmlab/pka.js check <저장한.pka> [--out <폴더>]
//     .pka 안의 채점 항목(Check Results의 Assessment Items)마다 내 설정 = 정답 설정인지 O/X. 정답 값은 출력하지 않는다
'use strict';
const fs = require('fs'), path = require('path');
const { decode, configs } = require('../ptdecode.js');
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const un = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

// ---------- 활동 파일: <PACKETTRACER5> 3개, 마지막 = 정답. 현재(PT가 여는 것)의 자리는 저장한 PT에 따라 다르다(PT 9.0 실확인) ----------
//   옛 PT가 만든 파일(6.2): 초기 / 현재 / 정답
//   PT 8·9에서 저장한 파일:  현재 / 초기 / 정답 — 첫 번째에만 <PIXMAPBANK>가 있다. 직접 풀고 저장한 파일은 모두 이쪽
//   아직 한 번도 시작하지 않은 파일(<LOCKINGTREE enabled="no">, 2021-4 지급 파일)은 PT가 초기(두 번째)를 열어 현재로 삼는다 → 두 번째에 넣어야 설정이 보인다(PT 9.0 실확인 2026-12-15). 열고 저장하면 "yes"가 된다
const isActivity = xml => xml.startsWith('<PACKETTRACER5_ACTIVITY');
function nets(xml) {
  if (!isActivity(xml)) return [[0, xml.length]];
  const out = []; let i = 0;
  while ((i = xml.indexOf('<PACKETTRACER5>', i)) >= 0) { const e = xml.indexOf('</PACKETTRACER5>', i) + 16; out.push([i, e]); i = e; }
  return out;
}
const curIdx = xml => { const n = nets(xml); if (n.length < 3) return 0; if (/<LOCKINGTREE enabled="no">/.test(xml.slice(n[n.length - 1][1]))) return n.length - 2; const has = i => xml.slice(...n[i]).includes('<PIXMAPBANK'); return has(0) && !has(1) ? 0 : n.length - 2; };
const curNet = xml => nets(xml)[curIdx(xml)];
// 현재 네트워크에만 f를 적용한다(초기·정답 네트워크와 채점표는 그대로)
function mapCurrent(xml, f) { const [a, b] = curNet(xml); return xml.slice(0, a) + f(xml.slice(a, b)) + xml.slice(b); }

// ---------- PC·서버 설정 넣기 ----------
// 첫 번째 <TAG/> 또는 <TAG>…</TAG>의 값을 바꾼다
function set(body, tag, v) {
  const re = new RegExp(`<${tag}\\s*/>|<${tag}>[^<]*</${tag}>`);
  if (!re.test(body)) throw new Error(`<${tag}> 없음`);
  return body.replace(re, () => `<${tag}>${esc(v)}</${tag}>`);
}
function within(body, tag, f) { // 첫 번째 <TAG>…</TAG> 안만
  const re = new RegExp(`<${tag}>[\\s\\S]*?</${tag}>`); if (!re.test(body)) throw new Error(`<${tag}> 없음`);
  return body.replace(re, m => f(m));
}
function list(block, tag, item) { // 빈 <TAG/> 또는 <TAG>…</TAG> 목록 끝에 추가
  const re = new RegExp(`<${tag}\\s*/>|<${tag}>([\\s\\S]*?)</${tag}>`); if (!re.test(block)) throw new Error(`<${tag}> 없음`);
  return block.replace(re, (m, inner) => `<${tag}>${(inner || '').replace(/\s+$/, '')}\n${item}\n</${tag}>`);
}
const ipAdd = (ip, n) => { let v = ip.split('.').reduce((s, x) => s * 256 + +x, 0) + n; const o = []; for (let i = 0; i < 4; i++) { o.unshift(v % 256); v = Math.floor(v / 256); } return o.join('.'); };
const ipNet = (ip, mask) => ip.split('.').map((x, i) => +x & +mask.split('.')[i]).join('.');
// 무선: AUTHEN_TYPE·ENCRYPT_TYPE 값. wpa2-enterprise = 5·4(AES)는 PT 9.0 화면에서 WPA2를 고른 장비의 XML로 확인(2026-12-14).
//   PC는 WEP_PROCESS의 USERID·PASSWORD = 사용자·암호, 공유기는 USERID = RADIUS IP, PASSWORD = 공유 키.
//   wpa2-psk = 4·4, 암호는 WEP_PROCESS의 KEY(PT 9.0 화면에서 확인, 2026-12-14). 6은 PT가 Disabled로 읽는다(예전 enterprise 값)
//   WPA2 Enterprise는 RADIUS 서버에 `radius-eap md5`도 있어야 인증된다(PT 9.0 Server의 Radius EAP 서비스, 없으면 PC가 DHCP를 못 받음)
const WSEC = { open: [0, 0], 'wpa2-psk': [4, 4], 'wpa2-enterprise': [5, 4] };
function wifi(body, a) {
  const [ssid, mode, u, p] = a, s = WSEC[mode]; if (!s) throw new Error('보안 방식은 open·wpa2-psk·wpa2-enterprise');
  const ent = mode === 'wpa2-enterprise', psk = mode === 'wpa2-psk' ? u : '';
  return within(body, 'WIRELESS_CLIENT', b => {
    b = within(b, 'WIRELESS_COMMON', c => {
      c = set(set(set(c, 'SSID', ssid), 'ENCRYPT_TYPE', s[1]), 'AUTHEN_TYPE', s[0]).replace(/\s*<WEP_PROCESS>[\s\S]*?<\/WEP_PROCESS>/, '');
      return s[0] ? c.replace('</WIRELESS_COMMON>', () => `<WEP_PROCESS>\n<KEY>${esc(psk)}</KEY>\n<USERID>${esc(ent ? u : '')}</USERID>\n<PASSWORD>${esc(ent ? p : '')}</PASSWORD>\n<ENCRYPTION>${s[1]}</ENCRYPTION>\n</WEP_PROCESS>\n</WIRELESS_COMMON>`) : c;
    });
    return within(b, 'CURRENT_PROFILE', c => { const v = { SSID: ssid, AUTHEN_TYPE: s[0], ENCRYPT_TYPE: s[1], WEP_KEY: psk, WPA_EAP_USERID: ent ? u : '', WPA_EAP_PASSWORD: ent ? p : '', DHCP_ENABLED: 1 }; for (const t in v) c = set(c, t, v[t]); return c; });
  });
}
function wan(body, a) { // 첫 포트 = Internet
  if (/^pppoe$/i.test(a[0])) return within(set(body, 'INTERNET_CONNECTION_TYPE', 1), 'PPPOE_CLIENT', b => set(set(b, 'USERNAME', a[1]), 'PASSWORD', a[2]));
  body = within(body, 'PORT', b => { b = set(set(set(b, 'IP', a[0]), 'SUBNET', a[1]), 'PORT_DHCP_ENABLE', 'false'); b = set(b, 'PORT_GATEWAY', a[2] || ''); return a[3] ? set(b, 'PORT_DNS', a[3]) : b; });
  // INTERNET_CONNECTION_TYPE: 2 = Static (1 = PPPoE — PT가 IP를 0.0.0.0으로 읽음). PT 9.0 화면에서 Static을 골라 확인(2026-12-14)
  body = set(set(set(set(body, 'INTERNET_CONNECTION_TYPE', 2), 'DEFAULT_GATEWAY', a[2] || '0.0.0.0'), 'INTERNET_IP_ADDRESS', a[0]), 'INTERNET_SUBNET_MASK', a[1]);
  return a[3] ? within(body, 'DNS_CLIENT', b => set(b, 'SERVER_IP', a[3])) : body;
}
function lan(body, a) {
  body = set(set(body, 'LAN_IP_ADDRESS', a[0]), 'LAN_SUBNET_MASK', a[1]);
  return within(body, 'DHCP_SERVER', b => set(set(set(b, 'NETWORK', ipNet(a[0], a[1])), 'MASK', a[1]), 'DEFAULT_ROUTER', a[0]));
}
function ap(body, a) {
  const [ssid, mode, x, key] = a, s = WSEC[mode]; if (!s) throw new Error('보안 방식은 open·wpa2-psk·wpa2-enterprise');
  const ent = mode === 'wpa2-enterprise', psk = mode === 'wpa2-psk' ? x : '';
  return within(body, 'WIRELESS_SERVER', b => within(b, 'WIRELESS_COMMON', c => {
    c = set(set(set(c, 'SSID', ssid), 'ENCRYPT_TYPE', s[1]), 'AUTHEN_TYPE', s[0]).replace(/\s*<WEP_PROCESS>[\s\S]*?<\/WEP_PROCESS>/, '');
    // RADIUS 서버 IP·키 = WEP_PROCESS의 USERID·PASSWORD (PT 9.0 화면에서 넣고 XML로 확인, 2026-12-14)
    return s[0] ? c.replace('</WIRELESS_COMMON>', () => `<WEP_PROCESS>\n<KEY>${esc(psk)}</KEY>\n<USERID>${esc(ent ? x : '')}</USERID>\n<PASSWORD>${esc(ent ? key : '')}</PASSWORD>\n<ENCRYPTION>${s[1]}</ENCRYPTION>\n</WEP_PROCESS>\n</WIRELESS_COMMON>`) : c;
  }));
}
// 아래 다섯은 PT 9.0 화면에서 작업하고 저장한 XML을 보고 그대로 넣는다(2021-4, 2026-12-15)
function wifiCard(body) {
  return body.replace(/<MODEL>PT-HOST-NM-1CFE<\/MODEL>(\s*<PORT>[\s\S]*?<\/PORT>)/, (m, p) => `<MODEL>Linksys-WMP300N</MODEL>${set(set(p, 'TYPE', 'eHostWirelessN'), 'BANDWIDTH', 300000)}`);
}
const fwd = (n, port, ip, on) => `<NAT_CONFIG_ENTRY>\n<NAME>${esc(n)}</NAME>\n<EXTERNAL_PORT>${port}</EXTERNAL_PORT>\n<INTERNAL_PORT>${port}</INTERNAL_PORT>\n<PROTOCOL>2</PROTOCOL>\n<IP_ADDRESS>${ip}</IP_ADDRESS>\n<ENABLED>${on}</ENABLED>\n</NAT_CONFIG_ENTRY>`;
function forward(body, a) { // 화면의 표는 앞 5줄이 정해진 서비스(FTP·Telnet…)라 빈 줄 5개를 먼저 넣고 6번째 줄부터 쓴다
  const net = ipNet(a[2], '255.255.255.0');
  if (/<SINGLE_PORT_FORWARDING\s*\/>/.test(body)) body = list(body, 'SINGLE_PORT_FORWARDING', Array(5).fill(fwd('', 0, net, false)).join('\n'));
  return list(body, 'SINGLE_PORT_FORWARDING', fwd(a[0], a[1], a[2], true));
}
function reserve(body, a, devices) {
  const ip = a.pop(), name = a.join(' '), src = devices[name.toLowerCase()]; if (!src) throw new Error(`${name} 장비 없음`);
  const pool = (body.match(/<DHCP_SERVER>[\s\S]*?<POOL>[\s\S]*?<NAME>([^<]*)</) || [])[1] || 'linksysPool';
  return list(body, 'DHCP_RESERVATIONS', `<RESERVATION>\n<MAC_CLIENT>${src.match(/<MACADDRESS>([^<]+)</)[1]}</MAC_CLIENT>\n<RESERVED_IP>${ip}</RESERVED_IP>\n<NAME>${esc(name)}</NAME>\n<IS_RELEASED>0</IS_RELEASED>\n<IS_IN_POOL>0</IS_IN_POOL>\n<POOL_NAME>${pool}</POOL_NAME>\n</RESERVATION>`);
}
function applyPt(body, text, devices) {
  const bad = [];
  for (const raw of text.split('\n')) {
    const l = raw.trim(); if (!l || /^[!#]/.test(l)) continue;
    const a = l.split(/\s+/), k = a.shift().toLowerCase();
    try {
      if (k === 'ip') { body = set(body, 'IP', a[0]); body = set(body, 'SUBNET', a[1]); if (a[2]) { body = set(body, 'PORT_GATEWAY', a[2]); body = set(body, 'GATEWAY', a[2]); } body = set(body, 'PORT_DHCP_ENABLE', 'false'); }
      else if (k === 'dhcp') { for (const t of ['IP', 'SUBNET', 'PORT_GATEWAY']) body = set(body, t, ''); body = set(body, 'PORT_DHCP_ENABLE', 'true'); }
      else if (k === 'dns') { body = set(body, 'PORT_DNS', a[0]); body = within(body, 'DNS_CLIENT', b => set(b, 'SERVER_IP', a[0])); }
      else if (k === 'email') body = within(body, 'EMAIL_CLIENT', b => { const v = { ENABLED: 1, NAME: a[4] || a[1], MAIL_ID: a[0], POP3_SERVER: a[3], SMTP_SERVER: a[3], USER: a[1], PASSWORD: a[2] }; for (const t in v) b = set(b, t, v[t]); return b; });
      else if (k === 'mail-domain') body = within(body, 'EMAIL_SERVER', b => set(set(set(b, 'SMTP_ENABLED', 1), 'POP3_ENABLED', 1), 'SMTP_DOMAIN', a[0]));
      else if (k === 'mail-user') body = within(body, 'EMAIL_SERVER', b => {
        const n = +(b.match(/<NO_OF_USERS>(\d+)/) || [0, 0])[1];
        return set(b, 'NO_OF_USERS', n + 1).replace('</EMAIL_SERVER>', `<USER${n}>${esc(a[0])}</USER${n}>\n<PASSWORD${n}>${esc(a[1])}</PASSWORD${n}>\n<NO_OF_MAILS${n}>0</NO_OF_MAILS${n}>\n</EMAIL_SERVER>`);
      });
      else if (k === 'dns-record') body = within(body, 'DNS_SERVER', b => list(set(b, 'ENABLED', 1), 'NAMESERVER-DATABASE', `<RESOURCE-RECORD>\n<TYPE>A-REC</TYPE>\n<NAME>${esc(a[0])}</NAME>\n<TTL>86400</TTL>\n<IPADDRESS>${a[1]}</IPADDRESS>\n</RESOURCE-RECORD>`));
      else if (k === 'aaa-client') body = within(body, 'ACS_SERVER', b => list(set(b, 'ENABLED', 1), 'ACS_CLIENTS', `<CLIENT>\n<HOST_IP>${a[1]}</HOST_IP>\n<KEY>${esc(a[2])}</KEY>\n<DESCRIPTION>${esc(a[0])}</DESCRIPTION>\n<SERVER_TYPE>${(a[3] || 'radius').toUpperCase()}</SERVER_TYPE>\n</CLIENT>`));
      else if (k === 'radius-eap') { // 서버 Services → Radius EAP: 허용할 EAP 방식(PT 9.0 확인: md5 → <EAP_METHODS><METHOD_MD5/>)
        const ms = (a.length ? a : ['md5']).map(m => { if (!/^md5$/i.test(m)) throw new Error('지금은 md5만 확인됨'); return '<METHOD_MD5/>'; });
        if (!/<EAP_METHODS\s*\/>|<EAP_METHODS>[\s\S]*?<\/EAP_METHODS>/.test(body)) throw new Error('<EAP_METHODS> 없음(PT 8 이상에서 저장한 파일이어야 함)');
        body = body.replace(/<EAP_METHODS\s*\/>|<EAP_METHODS>[\s\S]*?<\/EAP_METHODS>/, () => `<EAP_METHODS>\n${ms.join('\n')}\n</EAP_METHODS>`);
      }
      else if (k === 'aaa-user') body = within(body, 'ACS_SERVER', b => list(set(b, 'ENABLED', 1), 'USERS', `<USER>\n<NAME>${esc(a[0])}</NAME>\n<PASSWORD>${esc(a[1])}</PASSWORD>\n<DESCRIPTION></DESCRIPTION>\n</USER>`));
      else if (k === 'wifi') body = wifi(body, a);
      else if (k === 'ap') body = ap(body, a);
      else if (k === 'wan') body = wan(body, a);
      else if (k === 'lan') body = lan(body, a);
      else if (k === 'dhcp-pool') body = within(body, 'DHCP_SERVER', b => { const n = +a[1] || 50; b = set(set(set(b, 'START_IP', a[0]), 'END_IP', ipAdd(a[0], n - 1)), 'MAX_USERS', n); return a[2] ? set(b, 'DNS_SERVER', a[2]) : b; });
      else if (k === 'ntp-server') body = within(body, 'NTP_SERVER', b => { b = set(b, 'ENABLED', 1); return a[0] ? set(set(set(b, 'ENABLED_SERVER_AUTHENTICATE', 1), 'KEY', a[0]), 'MD5PASSWORD', a[1]) : b; });
      else if (k === 'cipc-tftp') body = within(body, 'VOIP_TFTP_IP', b => set(set(b, 'TFTP_IP', a[0]), 'IS_DEFAULT_TFTP', 0));
      else if (k === 'bookmark') body = list(body, 'BOOKMARKS', `<BOOKMARK title="${esc(a[0]).replace(/"/g, '&quot;')}" url="${esc(a[1]).replace(/"/g, '&quot;')}"/>`); // PT 9.0은 속성 형식만 읽음(자식 태그 형식은 빈 북마크가 됨, 2026-12-14 확인)
      else if (k === 'wifi-card') { const b = wifiCard(body); if (b === body && !/Linksys-WMP300N/.test(body)) throw new Error('유선 카드(PT-HOST-NM-1CFE)를 못 찾음'); body = b; }
      else if (k === 'forward') body = forward(body, a);
      else if (k === 'reserve') body = reserve(body, a, devices);
      else if (k === 'voip-server') body = set(body, 'SCCP_SERVER_IP', a[0]);
      else if (k === 'power-adapter') { if (!/<MODEL>IP_PHONE_POWER_ADAPTER</.test(body)) { const re = /(<SLOT>\s*<TYPE>eIpPhonePowerAdapter<\/TYPE>)(\s*<\/SLOT>)/; if (!re.test(body)) throw new Error('전원 어댑터 자리를 못 찾음'); body = body.replace(re, '$1\n<MODULE>\n<TYPE>eIpPhonePowerAdapter</TYPE>\n<MODEL>IP_PHONE_POWER_ADAPTER</MODEL>\n</MODULE>$2'); } }
      else if (k === 'syslog') body = within(body, 'SYSLOG_SERVER', b => set(b, 'ENABLED', /^off$/i.test(a[0]) ? 0 : 1));
      else if (k === 'restore-ios') { // 같은 모델의 정상 장비에서 파일(flash)·명령 집합·기본 설정을 가져온다
        const src = devices[(a[0] || '').toLowerCase()]; if (!src) throw new Error(`${a[0]} 장비 없음`);
        const g = re => (src.match(re) || [])[0]; const FM = /<FILE_MANAGER>[\s\S]*?<\/FILE_MANAGER>/, CS = /<CURRENT_COMMAND_SET>[^<]*<\/CURRENT_COMMAND_SET>/;
        const rc = g(/<RUNNINGCONFIG>[\s\S]*?<\/RUNNINGCONFIG>/); if (!g(FM) || !g(CS) || !rc) throw new Error('원본 장비에 IOS 정보 없음');
        body = body.replace(FM, () => g(FM)).replace(CS, () => g(CS)).replace(/<RUNNINGCONFIG\s*\/>/, () => rc);
      } else throw new Error('모르는 명령');
    } catch (e) { bad.push(`${l} (${e.message})`); }
  }
  return { body, bad };
}

// 저장된 파일의 화면 설정(PC·서버·공유기·전화기)을 ```pt 명령과 같은 글로 뽑는다 → 채점스크립트의 "# 기대:"가 running-config처럼 판정한다
function screen(body) {
  const out = [], b = body.replace(/<FILE_MANAGER>[\s\S]*?<\/FILE_MANAGER>/, '');
  const sec = t => (b.match(new RegExp(`<${t}>[\\s\\S]*?</${t}>`)) || [''])[0];
  const v = (s, t) => un(((s.match(new RegExp(`<${t}>([^<]*)</${t}>`)) || [])[1] || '').trim());
  const each = (s, t) => [...s.matchAll(new RegExp(`<${t}>([\\s\\S]*?)</${t}>`, 'g'))].map(m => m[1]);
  const mode = s => Object.keys(WSEC).find(k => WSEC[k][0] === +v(s, 'AUTHEN_TYPE') && WSEC[k][1] === +v(s, 'ENCRYPT_TYPE')) || 'other';
  const type = (b.match(/<TYPE[^>]*>([^<]*)</) || [])[1] || '', add = (...a) => { if (a.slice(1).every(x => x !== '')) out.push(a.join(' ')); };
  const wl = s => { const c = within(s, 'WIRELESS_COMMON', x => x).match(/<WIRELESS_COMMON>[\s\S]*?<\/WIRELESS_COMMON>/)[0], m = mode(c); return [v(c, 'SSID'), m, ...(m === 'open' || m === 'other' ? [] : m === 'wpa2-psk' ? [v(c, 'KEY')] : [v(c, 'USERID'), v(c, 'PASSWORD')])]; };
  if (/^(Pc|Server|Laptop)$/i.test(type)) {
    const p = sec('PORT'); if (/eHostWireless/.test(p)) { add('wifi-card'); add('wifi', ...wl(sec('WIRELESS_CLIENT'))); }
    if (v(p, 'PORT_DHCP_ENABLE') === 'true') add('dhcp'); else add('ip', v(p, 'IP'), v(p, 'SUBNET'), v(p, 'PORT_GATEWAY') || v(b, 'GATEWAY') || '-');
    add('dns', v(sec('DNS_CLIENT'), 'SERVER_IP'));
    const e = sec('EMAIL_CLIENT'); if (v(e, 'MAIL_ID')) add('email', v(e, 'MAIL_ID'), v(e, 'USER'), v(e, 'PASSWORD'), v(e, 'SMTP_SERVER'), v(e, 'POP3_SERVER'));
    const t = sec('VOIP_TFTP_IP'); if (v(t, 'IS_DEFAULT_TFTP') === '0') add('cipc-tftp', v(t, 'TFTP_IP'));
  }
  if (/^Server$/i.test(type)) {
    const e = sec('EMAIL_SERVER'); if (v(e, 'SMTP_ENABLED') === '1' && v(e, 'POP3_ENABLED') === '1') add('mail-domain', v(e, 'SMTP_DOMAIN'));
    for (let i = 0; i < +v(e, 'NO_OF_USERS'); i++) add('mail-user', v(e, 'USER' + i), v(e, 'PASSWORD' + i));
    const d = sec('DNS_SERVER'); if (v(d, 'ENABLED') === '1') for (const r of each(d, 'RESOURCE-RECORD')) if (v(r, 'TYPE') === 'A-REC') add('dns-record', v(r, 'NAME'), v(r, 'IPADDRESS'));
    const a = sec('ACS_SERVER'); if (v(a, 'ENABLED') === '1') { for (const c of each(a, 'CLIENT')) add('aaa-client', v(c, 'DESCRIPTION').replace(/\s+/g, '_') || '-', v(c, 'HOST_IP'), v(c, 'KEY'), v(c, 'SERVER_TYPE').toLowerCase()); for (const u of each(a, 'USER')) add('aaa-user', v(u, 'NAME'), v(u, 'PASSWORD')); }
    if (/<EAP_METHODS>[\s\S]*?<METHOD_MD5\/>/.test(b)) add('radius-eap', 'md5');
    const n = sec('NTP_SERVER'); if (v(n, 'ENABLED') === '1') { if (v(n, 'ENABLED_SERVER_AUTHENTICATE') === '1') add('ntp-server', v(n, 'KEY'), v(n, 'MD5PASSWORD')); else add('ntp-server'); }
    if (v(sec('SYSLOG_SERVER'), 'ENABLED') === '1') add('syslog', 'on');
  }
  if (/<INTERNET_CONNECTION_TYPE>/.test(b)) { // 무선 공유기
    const k = v(b, 'INTERNET_CONNECTION_TYPE'), c = sec('PPPOE_CLIENT'), d = sec('POOL');
    if (k === '1') add('wan', 'pppoe', v(c, 'USERNAME'), v(c, 'PASSWORD')); else if (k === '2') add('wan', v(b, 'INTERNET_IP_ADDRESS'), v(b, 'INTERNET_SUBNET_MASK'), v(b, 'DEFAULT_GATEWAY')); else add('wan', 'dhcp');
    add('lan', v(b, 'LAN_IP_ADDRESS'), v(b, 'LAN_SUBNET_MASK')); if (d) add('dhcp-pool', v(d, 'START_IP'), v(d, 'MAX_USERS'), v(d, 'DNS_SERVER'));
    if (sec('WIRELESS_SERVER')) add('ap', ...wl(sec('WIRELESS_SERVER')));
    for (const f of each(sec('SINGLE_PORT_FORWARDING'), 'NAT_CONFIG_ENTRY')) if (v(f, 'ENABLED') === 'true') add('forward', v(f, 'EXTERNAL_PORT'), v(f, 'INTERNAL_PORT'), { 0: 'tcp', 1: 'udp', 2: 'both' }[v(f, 'PROTOCOL')] || v(f, 'PROTOCOL'), v(f, 'IP_ADDRESS'));
    for (const r of each(sec('DHCP_RESERVATIONS'), 'RESERVATION')) add('reserve', v(r, 'MAC_CLIENT'), v(r, 'RESERVED_IP'));
  }
  if (/<MODEL>IP_PHONE_POWER_ADAPTER</.test(b)) add('power-adapter');
  if (v(b, 'SCCP_SERVER_IP')) add('voip-server', v(b, 'SCCP_SERVER_IP'));
  for (const m of b.matchAll(/<BOOKMARK title="([^"]*)" url="([^"]*)"\/>/g)) add('bookmark', un(m[1]), un(m[2]));
  return out;
}
// 현재 네트워크의 장비 이름 → 화면 설정 글
const screens = xml => { const [a, b] = curNet(xml), o = {}; for (const m of xml.slice(a, b).matchAll(/<DEVICE>([\s\S]*?)<\/DEVICE>/g)) { const n = un((m[1].match(/<NAME[^>]*>([^<]*)</) || [])[1] || ''); let s = []; try { s = screen(m[1]); } catch { /* 모르는 장비 모양은 건너뜀 */ } if (n) o[n] = s.join('\n'); } return o; };

// 현재 네트워크의 장비 이름(빈칸 든 이름 "Wireless Router"를 모범답안 제목에서 찾을 때 info.js가 씀)
const names = file => { const xml = decode(fs.readFileSync(file)), [a, b] = curNet(xml); return [...xml.slice(a, b).matchAll(/<DEVICE>([\s\S]*?)<\/DEVICE>/g)].map(m => un((m[1].match(/<NAME[^>]*>([^<]*)</) || [])[1] || '')).filter(Boolean); };

// ---------- 채점 ----------
function items(xml) { // 채점 트리에서 실제 채점하는 잎(checkType 0이 아님) · PT 9.0은 저장하면서 옛 항목 이름 앞에 "(deprecated)"를 붙인다 → 뗀다
  const a = xml.indexOf('<COMPARISONS>'), b = xml.indexOf('</COMPARISONS>'); if (a < 0) return [];
  const re = /<NODE>|<\/NODE>|<NAME ([^>]*)>([^<]*)<\/NAME>|<POINTS>([^<]*)<\/POINTS>/g, t = xml.slice(a, b), st = [], out = []; let m;
  while ((m = re.exec(t))) {
    const top = st[st.length - 1];
    if (m[0] === '<NODE>') { if (top) top.kids++; st.push({ kids: 0 }); }
    else if (m[0] === '</NODE>') { const n = st.pop(); if (!n.kids && n.ct !== '0') out.push({ path: [...st.slice(1).map(s => s.n), n.n], pts: +n.p || 0 }); }
    else if (m[0].startsWith('<NAME')) { top.n = un(m[2]).replace(/\(deprecated\) */g, ''); top.ct = (m[1].match(/checkType="(\d)"/) || [])[1]; }
    else top.p = m[3];
  }
  return out;
}
function model(xml) { // 장비 이름 → 비교용 값
  const cfg = {}; configs(xml).forEach(c => { if (!cfg[c.name]) cfg[c.name] = c; });
  const D = {};
  for (const m of xml.matchAll(/<DEVICE>([\s\S]*?)<\/DEVICE>/g)) {
    const name = (m[1].match(/<NAME[^>]*>([^<]*)/) || [])[1], c = cfg[name] || { config: '', extra: '' };
    const glob = [], blk = {}, po = new Set(), late = new Set(); let cur = null, at = '';
    for (const raw of c.config.split('\n')) {
      const l = raw.replace(/\s+$/, ''); if (!l || l === '!') { cur = null; continue; }
      if (/^\s/.test(l) && cur) { const s = l.trim(), cg = s.match(/^channel-group (\d+)/); if (cg) { if (po.has(cg[1])) late.delete(at); else late.add(at); } if (/^no shutdown$/.test(s)) { cur.delete('shutdown'); continue; } cur.delete(s); cur.add(s); continue; }
      if (/^(interface|router|line|ip dhcp pool) /.test(l)) { at = l.toLowerCase(); if (/^interface port-channel\d/.test(at)) po.add(at.replace(/\D/g, '')); cur = blk[l.toLowerCase()] = blk[l.toLowerCase()] || new Set(); continue; }
      cur = null; glob.push(l.trim());
    }
    D[name] = { raw: m[1].replace(/<FILE_MANAGER>[\s\S]*?<\/FILE_MANAGER>/, ''), glob, blk, late, po, extra: c.extra };
  }
  return D;
}
const last = (arr, re) => { let r = null; for (const l of arr || []) { const m = l.match(re); if (m) r = m.slice(1).join(' '); } return r; };
const all = (arr, re) => [...(arr || [])].map(l => l.match(re)).filter(Boolean).map(m => m.slice(1).join(' ').trim());
// 채점 항목 경로 → 그 장비의 값. undefined = 이 도구가 모르는 항목(PT의 Check Results로 확인)
function value(d, p) {
  const g = d.glob, s = p.join(' > '), tag = (t, b) => { const m = (b || d.raw).match(new RegExp(`<${t}>([^<]*)</${t}>`)); return m && m[1] !== '' ? un(m[1]) : null; };
  const sect = t => (d.raw.match(new RegExp(`<${t}>[\\s\\S]*?</${t}>`)) || [''])[0];
  if (p[0] === 'Ports') {
    const b = d.blk[('interface ' + p[1]).toLowerCase()], r = p.slice(2).join(' > ');
    if (!b) return r === 'IP Address' ? tag('IP') : r === 'Subnet Mask' ? tag('SUBNET') : null;
    const R = { 'IP Address': /^ip address (\S+) \S+$/, 'Subnet Mask': /^ip address \S+ (\S+)$/, Description: /^description (.*)$/, '802.1Q > VLAN ID': /^encapsulation dot1Q (\d+)/i, 'Clock Rate': /^clock rate (\d+)/,
      'Access-group In': /^ip access-group (\S+) in$/, 'Access VLAN': /^switchport access vlan (\d+)/, 'Channel Group': /^channel-group (\d+)/, 'Channel Mode': /^channel-group \d+ mode (\S+)/, 'Helper Addresses > Helper Address': /^ip helper-address (\S+)/ };
    if (R[r]) return last(b, R[r]);
    if (r === 'Encapsulation') return last(b, /^encapsulation (\S+)/) || 'hdlc';
    if (r === 'Port Security > Enabled') return b.has('switchport port-security') ? 'on' : null;
    if (/^Port Security > Static MACs/.test(r)) return last(b, /^switchport port-security mac-address (?:sticky )?([0-9A-Fa-f.]+)$/);
    return undefined;
  }
  if (p[0] === 'VLANS') return (d.extra.match(new RegExp(`^vlan ${p[1].replace(/\D/g, '')} name (.+)$`, 'm')) || [])[1] || null;
  if (p[0] === 'RIP') { const b = d.blk['router rip']; if (!b) return null; if (p[1] === 'Version') return last(b, /^version (\d)/); if (p[1] === 'Auto Summary') return b.has('no auto-summary') ? 'off' : 'on'; if (p[1] === 'Networks') return all(b, /^network (\S+)/).sort()[+p[2].replace(/\D/g, '')] || null; }
  if (p[0] === 'DHCP Server' && p[1] === 'Pools') { const b = d.blk[('ip dhcp pool ' + p[2].replace(/^Pool /, '')).toLowerCase()]; if (!b) return null; return { Name: p[2], 'Default Gateway': last(b, /^default-router (\S+)/), 'Subnet mask': last(b, /^network \S+ (\S+)/) }[p[3]]; }
  if (p[0] === 'DHCP Server' && p[1] === 'Excluded Addresses') return g.some(l => new RegExp(`^ip dhcp excluded-address ${p[2].replace(/\./g, '\\.')}( |$)`).test(l)) ? p[2] : null;
  const G = { 'Host Name': /^hostname (\S+)/, 'Enable Secret': /^enable secret (.+)$/, 'Banner MOTD': /^banner motd (.+)$/, 'IP Domain Name': /^ip domain[- ]name (\S+)/, 'NAT > Pools > Pool Name 1': /^ip nat pool (.+)$/, 'NAT > Inside Source List > NAT Source Setting 1': /^ip nat inside source list (.+)$/,
    'Login Options > Blocking > Duration': /^login block-for (\d+)/, 'Login Options > Blocking > Attempts': /^login block-for \d+ attempts (\d+)/, 'Login Options > Blocking > Period': /^login block-for \d+ attempts \d+ within (\d+)/,
    'DNS > IP Name Server': /^ip name-server (\S+)/, 'AAA > Authentication > Authen Command 1': /^aaa authentication (.+)$/, 'AAA > New-model': /^(aaa new-model)$/, 'RADIUS Client > RADIUS Server Hosts > 0': /^radius-server host (.+)$/ };
  if (s === 'RADIUS Client > RADIUS Server Hosts > 0') { // PT 9는 "radius server" 블록으로 바꿔 저장
    const v = last(g, G[s]); if (v) { const key = (v.match(/key (\S+)/) || [])[1] || last(g, /^radius-server key (\S+)/); return `${v.split(' ')[0]} ${key}`; }
    const i = d.rawConfig || ''; const m = i.match(/address ipv4 (\S+)[\s\S]*?key (\S+)/); return m ? `${m[1]} ${m[2]}` : null;
  }
  if (s === 'Banner MOTD') { const v = last(g, G[s]); return v && v.replace(/^(\^C|[^\w\s])([\s\S]*)\1$/, '$2').trim(); } // 구분 문자(#, ^C)는 빼고 문구만
  if (G[s]) return last(g, G[s]);
  if (s === 'User Names > Username') return { any: all(g, /^username (.+)$/).map(x => x.replace(/ privilege \d+/, '').replace(/ (password|secret) 0 /, ' $1 ')) };
  if (p[0] === 'ACL') return all(g, new RegExp(`^access-list ${p[1]} (.+)$`)).join(' | ') || null;
  if (s === 'Logging > Logging On') return last(g, /^logging (?:host )?(\d\S+)/);
  if (s === 'Default Gateway') return tag('PORT_GATEWAY') || tag('GATEWAY');
  if (p[0] === 'Email Client') { const b = sect('EMAIL_CLIENT'); return tag({ Email: 'MAIL_ID', 'User Name': 'USER', 'User Password': 'PASSWORD' }[p[2]], b); }
  if (p[0] === 'Email Server') { const b = sect('EMAIL_SERVER'); if (/Enabled$/.test(p[1])) return tag(/SMTP/.test(p[1]) ? 'SMTP_ENABLED' : 'POP3_ENABLED', b); const u = p[2].replace(/^User /, ''); const m = b.match(new RegExp(`<USER(\\d+)>${u}</USER\\1>`)); return !m ? null : p[3] === 'User Name' ? u : tag('PASSWORD' + m[1], b); }
  if (p[0] === 'DNS Server') { for (const m of sect('DNS_SERVER').matchAll(/<RESOURCE-RECORD>([\s\S]*?)<\/RESOURCE-RECORD>/g)) if (tag('NAME', m[1]) === p[2]) return tag('IPADDRESS', m[1]); return null; }
  if (p[0] === 'ACS') { const b = sect('ACS_SERVER'), want = p[2].replace(/^(Client|User) /, ''); const isC = /Network/.test(p[1]);
    for (const m of b.matchAll(isC ? /<CLIENT>([\s\S]*?)<\/CLIENT>/g : /<USER>([\s\S]*?)<\/USER>/g)) if (tag(isC ? 'DESCRIPTION' : 'NAME', m[1]) === want) return tag({ 'Client IP': 'HOST_IP', 'Secret String': 'KEY', 'User Name': 'NAME', 'User Password': 'PASSWORD' }[p[3]], m[1]); return null; }
  if (s === 'SYSLOG Server > Service') return tag('ENABLED', sect('SYSLOG_SERVER'));
  return undefined;
}
function check(file) {
  const xml = decode(fs.readFileSync(file)); if (!isActivity(xml)) throw new Error('활동 파일(.pka)이 아닙니다');
  const N = nets(xml), mk = i => { const D = model(xml.slice(...N[i])); const c = configs(xml.slice(...N[i])); for (const x of c) if (D[x.name]) D[x.name].rawConfig = x.config; return D; };
  const me = mk(curIdx(xml)), ans = mk(N.length - 1);
  return items(xml).map(it => {
    const [dev, ...p] = it.path; if (!me[dev] || !ans[dev]) return { ...it, r: '?' };
    const a = value(me[dev], p), b = value(ans[dev], p);
    // "interface Port-channelN"이 channel-group보다 뒤에 있으면 PT가 파일을 열 때 묶음을 버릴 수 있다(PT 9.0 실확인: 100% → 96%) → 단정하지 않고 ?
    if (/^Channel /.test(p[2] || '') && me[dev].late.has(('interface ' + p[1]).toLowerCase()) && me[dev].po.size) return { ...it, r: '?' };
    if (b === undefined || b === null) return { ...it, r: '?' };
    if (b.any) return { ...it, r: b.any.every(x => a.any.includes(x)) ? 'O' : 'X', mine: a.any.join(', ') };
    return { ...it, r: a != null && String(a).trim().toLowerCase() === String(b).trim().toLowerCase() ? 'O' : 'X', mine: a };
  });
}
function report(file, out) {
  const R = check(file), n = k => R.filter(x => x.r === k), pts = l => l.reduce((s, x) => s + x.pts, 0), tot = pts(R);
  if (!R.length) { // 2021-4처럼 활동 파일이지만 채점 항목을 하나도 안 넣어 둔 지급 파일
    console.log('이 .pka 안에는 채점 항목이 없습니다 — 폴더의 채점스크립트.txt로 채점합니다'); return;
  }
  const L = [`# ${path.basename(file)} 채점 (채점 항목 ${R.length}개)  O=맞음 X=틀림 ?=이 도구로 판정 못 함(PT의 Check Results로 확인)`]; let dev = '';
  for (const x of R) { if (x.path[0] !== dev) { dev = x.path[0]; L.push('', `[${dev}]`); } L.push(`  ${x.r}  ${x.path.slice(1).join(' > ')}${x.r === 'X' ? `   ← 내 값: ${x.mine == null || x.mine === '' ? '(없음)' : x.mine}` : ''}`); }
  const s = `합계: ${pts(n('O'))} / ${tot}점 (${Math.floor(pts(n('O')) / tot * 1000) / 10}%)   틀림 ${n('X').length}개 · 판정 못 함 ${n('?').length}개`;
  L.push('', s);
  if (out) { fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, '활동채점.txt'), L.join('\n') + '\n', 'utf8'); }
  for (const x of R) if (x.r !== 'O') console.log(`  ${x.r}  ${x.path.join(' > ')}${x.r === 'X' ? `   ← 내 값: ${x.mine == null || x.mine === '' ? '(없음)' : x.mine}` : ''}`);
  console.log(s); if (out) console.log(`saved: ${path.join(out, '활동채점.txt')}`);
}

module.exports = { isActivity, names, mapCurrent, applyPt, screens, check, report };
if (require.main === module) {
  const [cmd, f, o, dir] = process.argv.slice(2);
  if (cmd !== 'check' || !f) { console.error('usage: pka.js check <파일.pka> [--out <폴더>]'); process.exit(1); }
  report(f, o === '--out' ? dir : null);
}
