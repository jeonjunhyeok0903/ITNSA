// 3과제: 연결표의 net(장비 종류·배선·인터페이스 주소)에서 과제지 부록(장비 연결표·인터페이스 주소표)과 CML 토폴로지 파일(.yaml)을 만드는 부분 — Node·브라우저 겸용
// 과제지 표와 CML 파일이 같은 자료에서 나오므로 서로 어긋나지 않는다. 형식 설명: data/spec/README.md "3과제 표를 쓸 때"
//   net: { nodes: { 장비: 'iosv' }, links: [[장비, 포트, 장비, 포트(, 조건)]], addrs: [[장비, 인터페이스, 주소(, 조건)]], routing: [[장비, 프로토콜, 내용(, 조건)]] }
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WSCNet = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const gi = n => `GigabitEthernet0/${n}`, range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  // 노드 종류 → CML 인터페이스 이름(slot 순서). vm = CML 밖의 VMware VM(외부 커넥터로 잇는다)
  const KIND = {
    iosv: { label: 'IOSv 라우터', ifs: range(16, gi) },
    iosvl2: { label: 'IOSvL2 스위치', ifs: range(16, i => `GigabitEthernet${i >> 2}/${i % 4}`) },
    csr1000v: { label: 'CSR1000v 라우터', ifs: range(8, i => `GigabitEthernet${i + 1}`) },
    cat8000v: { label: 'Catalyst 8000V 라우터', ifs: range(8, i => `GigabitEthernet${i + 1}`) },
    asav: { label: 'ASAv 방화벽', ifs: ['Management0/0', ...range(9, gi)] },
    unmanaged_switch: { label: '허브(설정 없음)', ifs: range(32, i => `port${i}`) },
    vm: { label: 'VM', def: 'external_connector', ifs: ['port'] },
  };
  const FULL = [[/^(?:Gig?|GigabitEthernet)(?=\d)/i, 'GigabitEthernet'], [/^(?:Ma|Mgmt|Management)(?=\d)/i, 'Management'], [/^p(?=\d)/, 'port']];
  const full = s => { for (const [re, t] of FULL) if (re.test(s)) return s.replace(re, t); return s; };
  const short = s => full(s).replace(/^GigabitEthernet/, 'Gi').replace(/^Management/, 'Ma');

  // 이 조합에 있는 장비끼리의 배선·주소만. keep = 장비 이름 목록, ok = 조건 판정
  function select(net, keep, ok) {
    const K = new Set(keep);
    const links = (net.links || []).filter(l => K.has(l[0]) && K.has(l[2]) && ok(l[4]));
    const addrs = (net.addrs || []).filter(a => K.has(a[0]) && ok(a[3]));
    const routing = (net.routing || []).filter(a => K.has(a[0]) && ok(a[3]));
    return { nodes: keep.filter(n => net.nodes[n]), links, addrs, routing };
  }
  // 표 자체의 잘못: 없는 장비 종류·포트, 한 포트를 두 번 씀, 배선 없는 장비
  function check(net, hosts) {
    const bad = [], used = new Map();
    for (const h of hosts) if (!net.nodes[h]) bad.push(`net.nodes에 ${h}가 없음`);
    for (const [n, k] of Object.entries(net.nodes)) { if (!KIND[k]) bad.push(`${n}: 모르는 노드 종류 ${k}`); if (!hosts.includes(n)) bad.push(`net.nodes의 ${n}가 구성표에 없음`); }
    for (const l of net.links || []) for (const [n, i] of [[l[0], l[1]], [l[2], l[3]]]) {
      const k = KIND[net.nodes[n]]; if (!k) { bad.push(`배선: 없는 장비 ${n}`); continue; }
      if (net.nodes[n] !== 'vm' && !k.ifs.includes(full(i))) bad.push(`배선: ${n}(${net.nodes[n]})에 없는 포트 ${i}`);
      const key = `${n} ${full(i)}`; if (used.has(key) && used.get(key) === (l[4] || '')) bad.push(`배선: ${key}를 두 번 씀`); used.set(key, l[4] || '');
    }
    for (const n of Object.keys(net.nodes)) if (!(net.links || []).some(l => l[0] === n || l[2] === n)) bad.push(`배선: ${n}가 아무 데도 안 이어짐`);
    for (const a of [...(net.addrs || []), ...(net.routing || [])]) if (!net.nodes[a[0]]) bad.push(`주소·라우팅: 없는 장비 ${a[0]}`);
    return bad;
  }

  // 과제지 부록 표의 줄. name = 장비 이름 바꾸기, tx = 주소 바꾸기
  const linkRows = (sel, name) => sel.links.map(l => [name(l[0]), short(l[1]), name(l[2]), short(l[3])]);
  function addrRows(sel, name, tx) {
    const rows = [];
    for (const [d, i, ip] of sel.addrs) { const r = rows.find(x => x.d === d && x.i === i); if (r) r.ip.push(tx(ip)); else rows.push({ d, i, ip: [tx(ip)] }); }
    return rows.map(r => [name(r.d), short(r.i), r.ip]);
  }

  // ── 답안의 장비 설정(ios 블록)이 배선표·주소표와 맞는지 — answer_check가 쓴다 ──
  // 돌려주는 값: [{ dev, v }]. wired = 이 과제의 배선·주소 줄(이름은 바꾼 뒤), devs = 블록을 넣는 장비들
  function portIssues(devs, text, links, addrs) {
    const bad = [], phys = /^(GigabitEthernet|Management)/;
    for (const d of devs) {
      const ports = new Set(links.flatMap(l => [l[0] === d ? full(l[1]) : '', l[2] === d ? full(l[3]) : ''])), ips = new Map(addrs.filter(a => a[0] === d).map(a => [full(a[1]).toLowerCase(), a[2]]));
      let cur = [], pend = null; // 선이 없는 포트라도 access VLAN만 넣는 것은 괜찮다(과제의 VLAN 표가 빈 포트까지 정한다)
      const flush = () => { if (pend) bad.push(pend); pend = null; };
      for (const raw of text.split('\n')) {
        const l = raw.replace(/\s*!.*$/, ''), m = /^\s*interface\s+(range\s+)?(.+?)\s*$/i.exec(l);
        if (m) {
          flush(); cur = [];
          for (const part of m[1] ? m[2].split(/\s*,\s*/) : [m[2]]) {
            const r = /^([A-Za-z]+)\s*([\d/]*?)(\d+)\s*-\s*(?:[A-Za-z]+\s*[\d/]*?)?(\d+)$/.exec(part);
            if (m[1] && r) for (let i = +r[3]; i <= +r[4]; i++) cur.push(full(r[1] + r[2] + i)); else cur.push(full(part.replace(/^([A-Za-z-]+)\s+(?=\d)/, '$1')));
          }
          const p = cur.filter(x => phys.test(x)).map(x => x.replace(/\.\d+$/, ''));
          if (p.length && !p.some(x => ports.has(x)) && !p.every(x => /^Management/.test(x))) pend = { dev: d, v: `${d} ${short(p[0])} — 배선표에 없는 포트` };
          continue;
        }
        if (/^\s+switchport access vlan \d/.test(l)) pend = null;
        const a = /^\s+ip address (\d+(?:\.\d+){3}) \d/.exec(l), want = a && cur.length === 1 && ips.get(cur[0].toLowerCase());
        if (want && want.some(x => /^\d+\./.test(x)) && !want.some(x => x.split('/')[0] === a[1])) bad.push({ dev: d, v: `${d} ${short(cur[0])} ${a[1]} — 주소표는 ${want.join(', ')}` });
      }
      flush();
    }
    return bad;
  }

  // ── CML 토폴로지 파일(가져오기 형식, tools/vmlab/cml.js가 읽는 꼴) ──
  // parts = [{ net, sel, name }] 기출별. 장비에는 이름만 넣어 준다(나머지 설정은 과제)
  const yq = s => /^[\w.\/-]+$/.test(s) ? s : JSON.stringify(s);
  const TIER = { isp: 0, firewall: 1, router: 1, switch: 2, server: 3, client: 3 };
  function yaml(parts, title) {
    let vm = 0; // VM이 붙는 외부 커넥터는 하나씩 다른 bridge — 같은 bridge에 두면 서로 다른 구간이 이어져 버린다
    const nodes = [], links = []; let x0 = 0;
    for (const p of parts) {
      const at = {}, width = [0, 0, 0, 0];
      for (const n of p.sel.nodes) {
        const k = p.net.nodes[n], t = k === 'unmanaged_switch' ? 2 : TIER[p.role(n)] == null ? 1 : TIER[p.role(n)];
        nodes.push(at[n] = { id: `n${nodes.length}`, label: p.name(n), kind: k, def: KIND[k].def || k, ifs: KIND[k].ifs, x: x0 + 200 * width[t]++, y: 200 * t });
      }
      x0 += 200 * Math.max(1, ...width) + 200;
      for (const [a, ai, b, bi] of p.sel.links) {
        const end = (n, i) => { const nd = at[n], f = nd.kind === 'vm' ? 'port' : full(i), s = nd.ifs.indexOf(f); if (s < 0) throw new Error(`CML 파일: ${n}에 없는 포트 ${i}`); return { nd, s, f }; };
        links.push([end(a, ai), end(b, bi)]);
      }
    }
    const o = ['annotations: []', 'nodes:'];
    for (const n of nodes) {
      const conf = /^(iosv|iosvl2|csr1000v|cat8000v|asav)$/.test(n.def) ? ['    configuration: |-', `      hostname ${n.label}`] : [`    configuration: ${n.kind === 'vm' ? `bridge${++vm}` : "''"}`];
      o.push('  - boot_disk_size: null', ...conf, '    cpu_limit: null', '    cpus: null', '    data_volume: null', '    hide_links: false', `    id: ${n.id}`, '    image_definition: null',
        `    label: ${yq(n.label)}`, `    node_definition: ${n.def}`, '    ram: null', '    tags: []', `    x: ${n.x}`, `    y: ${n.y}`, '    interfaces:');
      n.ifs.forEach((l, s) => o.push(`      - id: i${s}`, `        label: ${l}`, `        slot: ${s}`, '        type: physical'));
    }
    o.push('links:');
    links.forEach(([a, b], i) => o.push(`  - id: l${i}`, `    n1: ${a.nd.id}`, `    n2: ${b.nd.id}`, `    i1: i${a.s}`, `    i2: i${b.s}`, '    conditioning: {}', `    label: ${yq(`${a.nd.label}-${a.f}<->${b.nd.label}-${b.f}`)}`));
    o.push('lab:', "  description: ''", "  notes: ''", `  title: ${yq(title)}`, '  version: 0.2.1', '');
    return o.join('\n');
  }
  return { KIND, full, short, select, check, linkRows, addrRows, portIssues, yaml };
});
