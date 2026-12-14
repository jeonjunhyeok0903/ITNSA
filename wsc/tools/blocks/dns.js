// DNS 블록 (1과제 Linux, BIND9) — 하/중/상은 누적: 상 = 하 + 중 + 상
// 블록 하나 = 요구사항 + 모범답안 파일 + 채점 명령·기대 정규식. 값(도메인·주소·호스트 이름)은 seed로 바뀐다.
// 브라우저(생성기 화면)와 Node 둘 다에서 읽히는 모양(UMD): Node = module.exports, 화면 = window.WSCBlocks.dns
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../blocks-core'));
  else (root.WSCBlocks = root.WSCBlocks || {}).dns = factory(root.WSCBlocksCore);
})(typeof self !== 'undefined' ? self : this, function (BC) { // eslint-disable-line no-unused-vars
'use strict';

const DOMAINS = ['skills39.org', 'wsc2027.local', 'korea-skills.com', 'hanbit.net', 'gwangju.local', 'netcamp.org'];
const NAMES = ['www', 'files', 'intra', 'portal', 'db', 'monitor', 'git', 'backup'];

function params(r, override) {
  const pick = a => a[Math.floor(r() * a.length)];
  const names = NAMES.slice();
  for (let i = names.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [names[i], names[j]] = [names[j], names[i]]; }
  const net = (override && override.net) || pick([`10.${1 + Math.floor(r() * 200)}.${Math.floor(r() * 200)}`, `172.${16 + Math.floor(r() * 16)}.${Math.floor(r() * 200)}`, `192.168.${1 + Math.floor(r() * 200)}`]);
  const p = {
    domain: pick(DOMAINS), net,
    ns1: `${net}.${10 + Math.floor(r() * 10)}`, ns2: `${net}.${30 + Math.floor(r() * 10)}`, cli: `${net}.${200 + Math.floor(r() * 40)}`,
    hosts: names.slice(0, 3).map((n, i) => ({ name: n, ip: `${net}.${50 + i * 20 + Math.floor(r() * 10)}` })),
    mail: `${net}.${120 + Math.floor(r() * 20)}`, alias: names[3], prio: pick([5, 10, 20]),
    secret: BC.sha256b64('wsc' + r()), // 순수 JS SHA-256(blocks-core) — Node crypto와 같은 값, 화면에서도 동작
    ...(override || {}),
  };
  p.rev = p.ns1.split('.').slice(0, 3).reverse().join('.') + '.in-addr.arpa';
  return p;
}

const re = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const last = ip => ip.split('.')[3];

// level: 1=하, 2=중, 3=상
function build(p, level) {
  const D = p.domain, [h0, h1, h2] = p.hosts, secondary = level >= 2, secure = level >= 3;
  const key = `key "xfer-key" {\n    algorithm hmac-sha256;\n    secret "${p.secret}";\n};\n`;
  const options = 'options {\n    directory "/var/cache/bind";\n    recursion no;\n    allow-query { any; };\n    allow-transfer { none; };\n};\n';
  const f = (path, body) => `\`${path}\`\n\`\`\`\n${body}\`\`\``;
  const apt = pkg => `\`\`\`bash\nDEBIAN_FRONTEND=noninteractive apt-get install -y ${pkg}\n\`\`\``;
  const install = apt('bind9 bind9-dnsutils');
  const restart = '```bash\nnamed-checkconf\nsystemctl restart named\n```';
  const recordsAt = lv => [...p.hosts, { name: 'ns1', ip: p.ns1 }, ...(lv >= 2 ? [{ name: 'ns2', ip: p.ns2 }] : []), { name: 'mail', ip: p.mail }];

  // 그 단계(lv)까지 끝났을 때의 설정. 랩에서 가→나→다 순서로 적용하므로 단계마다 serial을 올린다(보조 서버가 다시 받도록)
  function configs(lv) {
    const soa = `$TTL 3600\n@ IN SOA ns1.${D}. admin.${D}. ( ${lv} 3600 600 86400 300 )\n@ IN NS ns1.${D}.\n` + (lv >= 2 ? `@ IN NS ns2.${D}.\n` : '');
    const records = recordsAt(lv);
    const forward = soa + `@ IN MX ${p.prio} mail.${D}.\n` + records.map(x => `${x.name} IN A ${x.ip}`).join('\n') + `\n${p.alias} IN CNAME ${h0.name}.${D}.\n`;
    const reverse = soa + records.map(x => `${last(x.ip)} IN PTR ${x.name}.${D}.`).join('\n') + '\n';
    const zones = [{ z: D, file: `db.${D}` }, ...(lv >= 2 ? [{ z: p.rev, file: `db.${p.net}` }] : [])];
    const primary = (lv >= 3 ? 'include "/etc/bind/xfer.key";\n' : '') + zones.map(({ z, file }) =>
      `zone "${z}" {\n    type primary;\n    file "/var/lib/bind/${file}";\n` +
      (lv >= 2 ? `    allow-transfer { ${lv >= 3 ? 'key xfer-key' : p.ns2}; };\n    also-notify { ${p.ns2}; };\n` : '') +
      (lv >= 3 && z === D ? '    dnssec-policy default;\n    inline-signing yes;\n' : '') + '};\n').join('');
    const secondaryConf = (lv >= 3 ? `include "/etc/bind/xfer.key";\nserver ${p.ns1} { keys { xfer-key; }; };\n` : '') + zones.map(({ z, file }) =>
      `zone "${z}" {\n    type secondary;\n    primaries { ${p.ns1}; };\n    file "/var/cache/bind/${file}";\n};\n`).join('');
    const ns1 = [...(lv >= 3 ? [f('/etc/bind/xfer.key', key)] : []), f(`/var/lib/bind/db.${D}`, forward),
      ...(lv >= 2 ? [f(`/var/lib/bind/db.${p.net}`, reverse)] : []), f('/etc/bind/named.conf.local', primary)];
    const ns2 = [...(lv >= 3 ? [f('/etc/bind/xfer.key', key)] : []), f('/etc/bind/named.conf.local', secondaryConf)];
    return { ns1, ns2 };
  }

  const sections = [];
  const q = (title, args, expect, pts, host = 'CLI') => ({ title, host, cmds: [`dig ${args}`], expect: [].concat(expect), pts });

  sections.push({
    title: 'DNS 기본 구성', minutes: 20,
    req: [`NS1에 BIND9 DNS 서비스를 구성하고 "${D}" 정방향 영역의 주 서버로 동작하도록 합니다.`,
      `다음 A 레코드를 등록합니다: ${recordsAt(1).map(x => `${x.name}.${D} → ${x.ip}`).join(', ')}`,
      `"${p.alias}.${D}"는 "${h0.name}.${D}"의 별칭(CNAME)으로 구성합니다.`,
      `"${D}"의 메일 서버(MX)는 우선순위 ${p.prio}의 "mail.${D}"입니다.`,
      'CLI에는 확인용 도구(bind9-dnsutils)를 설치합니다.'],
    answer: () => ['#### CLI', apt('bind9-dnsutils'), '#### NS1', install, f('/etc/bind/named.conf.options', options), ...configs(1).ns1, restart],
    checks: [
      q('A 레코드', `@${p.ns1} ${h0.name}.${D} A +short`, `^${re(h0.ip)}\\s*$`, 0.5),
      q('A 레코드(추가)', `@${p.ns1} ${h2.name}.${D} A +short`, `^${re(h2.ip)}\\s*$`, 0.5),
      q('CNAME 레코드', `@${p.ns1} ${p.alias}.${D} CNAME +short`, `^${re(h0.name + '.' + D)}\\.\\s*$`, 0.5),
      q('MX 레코드', `@${p.ns1} ${D} MX +short`, `^${p.prio} mail\\.${re(D)}\\.\\s*$`, 0.5),
    ],
  });

  if (secondary) sections.push({
    title: '역방향 영역 및 보조 서버', minutes: 25,
    req: [`NS1에 ${p.net}.0/24 대역의 역방향 영역을 구성하고, 위 A 레코드와 ns2의 PTR 레코드를 등록합니다.`,
      `NS2(${p.ns2})를 정방향·역방향 영역의 보조 서버로 구성합니다. "ns2.${D}"의 A 레코드와 NS 레코드를 등록합니다.`,
      '영역 전송은 NS2에게만 허용합니다.'],
    answer: () => ['#### NS1', ...configs(2).ns1, restart, '#### NS2', install, f('/etc/bind/named.conf.options', options), ...configs(2).ns2, restart],
    checks: [
      q('PTR 레코드', `@${p.ns1} -x ${h1.ip} +short`, `^${re(h1.name + '.' + D)}\\.\\s*$`, 0.5),
      q('보조 서버 정방향 응답', `@${p.ns2} ${h1.name}.${D} A +norecurse`, [`flags:[^;]* aa[ ;]`, `\\s${re(h1.ip)}\\s*$`], 1),
      q('보조 서버 역방향 응답', `@${p.ns2} -x ${h2.ip} +short`, `^${re(h2.name + '.' + D)}\\.\\s*$`, 0.5),
      // 거부만 보면 아무것도 안 해도 맞는다 → 보조 서버가 영역을 받아 왔는지도 함께 확인
      { title: '영역 전송 제한', host: 'CLI', cmds: [`dig @${p.ns1} ${D} AXFR`, `dig @${p.ns2} ${D} SOA +short`], expect: ['Transfer failed', `^ns1\\.${re(D)}\\. `], pts: 1 },
    ],
  });

  if (secure) sections.push({
    title: 'DNSSEC 및 TSIG', minutes: 30,
    req: [`"${D}" 영역을 DNSSEC(ECDSA P-256)으로 서명합니다. 보조 서버도 서명된 영역을 응답해야 합니다.`,
      'NS1과 NS2 사이의 영역 전송은 HMAC-SHA256 TSIG 키 "xfer-key"로 인증합니다. 키 파일은 두 서버의 /etc/bind/xfer.key 에 저장합니다.',
      '키가 없는 영역 전송은 어느 호스트에서 요청해도 거부합니다.'],
    answer: () => ['#### NS1', ...configs(3).ns1, restart, '#### NS2', ...configs(3).ns2, restart],
    checks: [
      q('NS1 서명 응답', `@${p.ns1} ${h0.name}.${D} A +dnssec`, `RRSIG\\s+A 13 `, 1),
      q('DNSKEY 게시', `@${p.ns1} ${D} DNSKEY +short`, '^257 3 13 ', 0.5),
      q('NS2 서명 응답', `@${p.ns2} ${h0.name}.${D} A +dnssec`, `RRSIG\\s+A 13 `, 1),
      q('키 없는 전송 거부', `@${p.ns1} ${D} AXFR`, 'Transfer failed', 0.5, 'NS2'),
      q('TSIG 키 전송', `@${p.ns1} ${D} AXFR -k /etc/bind/xfer.key`, [`^${re(h0.name + '.' + D)}\\.\\s+\\d+\\s+IN\\s+A\\s`, '^xfer-key\\.\\s+0\\s+ANY\\s+TSIG\\s+hmac-sha256'], 1, 'NS2'), // TSIG 줄까지 확인: 키 파일이 없으면 dig는 서명 없이 요청한다
    ],
  });

  const devices = [{ name: 'NS1', ip: p.ns1, svc: 'DNS(주)' }, ...(secondary ? [{ name: 'NS2', ip: p.ns2, svc: 'DNS(보조)' }] : []), { name: 'CLI', ip: p.cli, svc: 'Client' }];
  return { name: 'DNS', section: 1, devices, sections };
}

return { params, build };
});
