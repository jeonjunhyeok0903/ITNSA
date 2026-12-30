// 2027 WSC 학습용 실습 과제 생성 — Node·브라우저 겸용
//   기출 섞기가 아니라 직접 만든 작은 실습 주제(NAT, AD, DNS …)를 골라 과제지·채점기준표·채점스크립트·모범답안(풀이 랩 형식)을 만든다.
//   주소 대역은 섹션별로 고정, VM 수(서버 대수)를 고를 수 있다. 문서 양식은 package-core.js(기출 양식)를 그대로 쓴다.
//   1과제 LAN 10.10.10.0/24 · 외부 211.100.10.0/24 / 2과제 LAN 10.20.10.0/24 / 3과제 10.30.x.x + ISP 211.100.30.0/30
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./package-core'), require('./cmd-help'));
  else root.WSCPractice = factory(root.WSCPkg, root.WSCCmdHelp);
})(typeof self !== 'undefined' ? self : this, function (P, CH) {
  'use strict';
  const D = P.docs;
  // 받침에 맞는 '을/를'(영문·숫자는 읽는 소리대로: DC1 → 을, CLIENT → 를)
  const eul = w => { const c = String(w).replace(/[)"'\s]+$/, '').slice(-1), k = c.charCodeAt(0) - 0xAC00; return w + (k >= 0 && k < 11172 ? (k % 28 ? '을' : '를') : /[013678LMNlmn]/.test(c) ? '을' : '를'); };
  const DOM = 'wsc2027.local', NB = 'WSC2027', PW = 'Skill39**';
  const DN = 'DC=wsc2027,DC=local';
  const F = '```';
  const sh = s => `${F}bash\n${s.trim()}\n${F}\n`;
  const ps = s => `${F}powershell\n${s.trim()}\n${F}\n`;
  const ios = s => `${F}ios\n${s.trim()}\n${F}\n`;
  const file = (p, s) => `\`${p}\`\n${F}\n${s.replace(/^\n+|\s+$/g, '')}\n${F}\n`;
  const host = (names, note) => `#### ${[].concat(names).join(', ')}${note ? ` (${note})` : ''}\n`;
  const gui = steps => 'GUI\n' + steps.map((s, i) => `${i + 1}. ${s}`).join('\n') + '\n\nCLI\n';
  const rx = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const apt = pk => `DEBIAN_FRONTEND=noninteractive apt-get install -y ${pk}`;

  // ───────────── 실습 주제 ─────────────
  // on: 서비스를 올릴 장비 슬롯(srv = 서버 VM 중 하나, fw, dc, R1 …) · needs: 함께 있어야 하는 장비 · deps: 먼저 해야 하는 주제
  // req(c) 과제지 문장 · grade(c) 채점 항목 [{title, pts, parts:[{dev, cmds, expect, time}]}] · ans(c) 모범답안 본문(풀이 랩 형식)
  const T = {};

  // ===== 1과제 (Debian 13.2) =====
  T['l-dns'] = { sec: 1, title: 'DNS 서비스', cat: 'DNS', lv: 'L1', min: 25, on: 'srv', needs: ['cli'],
    req: c => [
      `${c.S}에 BIND9을 설치하고 "${DOM}" 영역의 주(primary) DNS 서버로 구성합니다.`,
      `정방향 레코드: ns → ${c.I}, www → ${c.webIp}, ${c.lanHosts.map(h => `${h.n.toLowerCase()} → ${h.ip}`).join(', ')}`,
      `역방향 영역 "10.10.10.in-addr.arpa"를 만들어 위 장비 이름(ns·www 제외)의 PTR 레코드를 등록합니다.`,
      `${c.CLI}는 ${c.S}를 DNS 서버로, "${DOM}"을 검색 도메인으로 사용합니다.`],
    grade: c => [
      { title: '정방향 조회', pts: 1, parts: [{ dev: c.CLI, cmds: [`host www.${DOM}`, `host ns.${DOM}`], expect: [`www\\.wsc2027\\.local has address ${rx(c.webIp)}`, `ns\\.wsc2027\\.local has address ${rx(c.I)}`] }] },
      { title: '역방향 조회', pts: 1, parts: [{ dev: c.CLI, cmds: [`host ${c.I}`], expect: [`domain name pointer ${rx(c.S.toLowerCase())}\\.wsc2027\\.local\\.`] }] },
      { title: 'DNS 클라이언트', pts: 0.5, parts: [{ dev: c.CLI, cmds: ['cat /etc/resolv.conf'], expect: [`^nameserver\\s+${rx(c.I)}`, `^search\\s+.*wsc2027\\.local`] }] },
    ],
    ans: c => {
      const recs = c.lanHosts.map(h => `${h.n.toLowerCase().padEnd(5)} IN A   ${h.ip}`).join('\n');
      const ptr = c.lanHosts.map(h => `${String(h.ip.split('.')[3]).padEnd(4)}IN PTR ${h.n.toLowerCase()}.${DOM}.`).join('\n');
      return host(c.S) + sh(apt('bind9')) + '\n'
        + file('/etc/bind/named.conf.local', `zone "${DOM}" { type primary; file "/etc/bind/db.${DOM}"; };\nzone "10.10.10.in-addr.arpa" { type primary; file "/etc/bind/db.10.10.10"; };`) + '\n'
        + file(`/etc/bind/db.${DOM}`, `$TTL 300\n@     IN SOA ns.${DOM}. root.${DOM}. ( 1 3600 600 86400 300 )\n@     IN NS  ns.${DOM}.\nns    IN A   ${c.I}\nwww   IN A   ${c.webIp}\n${recs}`) + '\n'
        + file('/etc/bind/db.10.10.10', `$TTL 300\n@   IN SOA ns.${DOM}. root.${DOM}. ( 1 3600 600 86400 300 )\n@   IN NS  ns.${DOM}.\n${ptr}`) + '\n'
        + sh(`named-checkconf\nnamed-checkzone ${DOM} /etc/bind/db.${DOM}\nnamed-checkzone 10.10.10.in-addr.arpa /etc/bind/db.10.10.10\nsystemctl restart named`) + '\n'
        + host(c.CLI, 'NetworkManager') + sh(`nmcli connection modify 'Wired connection 1' ipv4.dns ${c.I} ipv4.dns-search ${DOM} ipv4.ignore-auto-dns yes\nnmcli connection up 'Wired connection 1'\ncat /etc/resolv.conf`);
    } };

  T['l-web'] = { sec: 1, title: '웹 서비스', cat: 'Web', lv: 'L2', min: 30, on: 'srv', needs: ['cli'],
    req: c => [
      `${c.S}에 Apache2를 설치하고 HTTPS 첫 페이지가 "Welcome to WSC 2027 Practice"를 출력하도록 합니다.`,
      `자체 서명 인증서(CN=www.${DOM}, RSA 2048비트, 유효 기간 365일)와 개인 키를 /etc/ssl/wsc/www.crt, /etc/ssl/wsc/www.key 로 만들어 HTTPS(443)에 사용합니다.`,
      `HTTP(80)로 접속하면 https://www.${DOM}/ 로 영구 이동(301)합니다.`],
    grade: c => [
      { title: 'HTTPS 웹 페이지', pts: 1, parts: [{ dev: c.CLI, cmds: [`curl -sk https://${c.I}/`], expect: ['Welcome to WSC 2027 Practice'] }] },
      { title: 'HTTP → HTTPS 이동', pts: 1, parts: [{ dev: c.CLI, cmds: [`curl -sI http://${c.I}/`], expect: ['^HTTP/\\S+ 301', '^Location: https://www\\.wsc2027\\.local/'] }] },
      { title: '인증서', pts: 0.5, parts: [{ dev: c.S, cmds: ['openssl x509 -in /etc/ssl/wsc/www.crt -noout -subject -enddate'], expect: ['CN\\s*=\\s*www\\.wsc2027\\.local'] }] },
    ],
    ans: c => host(c.S) + sh(`${apt('apache2 openssl')}\nmkdir -p /etc/ssl/wsc\nopenssl req -x509 -newkey rsa:2048 -nodes -days 365 -subj "/CN=www.${DOM}" -keyout /etc/ssl/wsc/www.key -out /etc/ssl/wsc/www.crt\nchmod 600 /etc/ssl/wsc/www.key\necho 'Welcome to WSC 2027 Practice' > /var/www/html/index.html\na2enmod ssl`) + '\n'
      + file('/etc/apache2/sites-available/000-default.conf', `<VirtualHost *:80>\n    ServerName www.${DOM}\n    Redirect permanent / https://www.${DOM}/\n</VirtualHost>`) + '\n'
      + file('/etc/apache2/sites-available/wsc-ssl.conf', `<VirtualHost *:443>\n    ServerName www.${DOM}\n    DocumentRoot /var/www/html\n    SSLEngine on\n    SSLCertificateFile /etc/ssl/wsc/www.crt\n    SSLCertificateKeyFile /etc/ssl/wsc/www.key\n</VirtualHost>`) + '\n'
      + sh('a2ensite wsc-ssl\napache2ctl configtest\nsystemctl restart apache2') };

  T['l-ssh'] = { sec: 1, title: '원격 접속 서비스', cat: 'SSH', lv: 'L1', min: 15, on: 'srv', needs: ['cli'],
    req: c => [
      `${c.S}의 SSH 서버는 TCP 2222 포트로 접속을 받습니다.`,
      'root 사용자의 SSH 로그인을 금지하고, 인증 시도는 최대 3회로 제한합니다.',
      '로그인 전 배너로 /etc/issue.net 의 "Authorized users only" 문구를 보여 줍니다.'],
    grade: c => [
      { title: 'SSH 서버 설정', pts: 1, parts: [{ dev: c.S, cmds: ["sshd -T | grep -E '^(port|permitrootlogin|maxauthtries|banner) '"], expect: ['^port 2222', '^permitrootlogin no', '^maxauthtries 3', '^banner /etc/issue\\.net'] }] },
      { title: 'SSH 접속(2222)', pts: 0.5, parts: [{ dev: c.CLI, cmds: [`ssh-keyscan -p 2222 ${c.I} 2>/dev/null | head -1`], expect: ['ssh-(ed25519|rsa|ecdsa)'] }] },
    ],
    ans: c => host(c.S) + sh(`${apt('openssh-server')}\necho 'Authorized users only' > /etc/issue.net`) + '\n'
      + file('/etc/ssh/sshd_config.d/wsc.conf', 'Port 2222\nPermitRootLogin no\nMaxAuthTries 3\nBanner /etc/issue.net') + '\n'
      + sh('sshd -t\nsystemctl restart ssh') };

  T['l-dhcp'] = { sec: 1, title: 'DHCP 서비스', cat: 'DHCP', lv: 'L2', min: 25, on: 'srv', needs: ['cli'],
    req: c => [
      `${c.S}에 Kea DHCPv4 서버를 설치하고 10.10.10.0/24 에 10.10.10.150 ~ 10.10.10.199 범위를 임대합니다. 임대 시간은 3600초입니다.`,
      `옵션: ${c.FW ? `기본 게이트웨이 ${c.gw}, ` : ''}DNS 서버 ${c.dnsIp}, 도메인 이름 "${DOM}"`,
      `${c.CLI}는 DHCP로 주소를 받습니다.`],
    grade: c => [
      { title: 'DHCP 서버', pts: 1, parts: [{ dev: c.S, cmds: ['systemctl is-active kea-dhcp4-server', 'cat /var/lib/kea/kea-leases4.csv'], expect: ['^active', '^10\\.10\\.10\\.1[5-9]\\d,'] }] },
      { title: 'DHCP 클라이언트', pts: 1, parts: [{ dev: c.CLI, cmds: ['ip -4 -br addr', 'cat /etc/resolv.conf'], expect: ['10\\.10\\.10\\.1[5-9]\\d/24', `nameserver\\s+${rx(c.dnsIp)}`] }] },
    ],
    ans: c => host(c.S) + sh(`${apt('kea-dhcp4-server')} || true   # 설정 파일이 아직 없어 설치 끝의 검사가 실패해도 패키지는 설치됨
mkdir -p /etc/kea
IF=$(ip -o -4 addr show | awk '$4 ~ /^${c.I.replace(/\./g, '\\.')}\\// {print $2}')
cat > /etc/kea/kea-dhcp4.conf <<EOF
{ "Dhcp4": {
  "interfaces-config": { "interfaces": [ "$IF" ], "service-sockets-max-retries": 60, "service-sockets-retry-wait-time": 2000 },
  "lease-database": { "type": "memfile", "persist": true, "name": "/var/lib/kea/kea-leases4.csv" },
  "valid-lifetime": 3600,
  "subnet4": [ { "id": 1, "subnet": "10.10.10.0/24",
    "pools": [ { "pool": "10.10.10.150 - 10.10.10.199" } ],
    "option-data": [
${c.FW ? `      { "name": "routers", "data": "${c.gw}" },\n` : ''}      { "name": "domain-name-servers", "data": "${c.dnsIp}" },
      { "name": "domain-name", "data": "${DOM}" } ] } ]
} }
EOF
runuser -u _kea -- kea-dhcp4 -t /etc/kea/kea-dhcp4.conf   # root로 검사하면 AppArmor가 /etc/kea(_kea 750) 읽기를 막음
systemctl enable kea-dhcp4-server
systemctl restart kea-dhcp4-server`) + '\n'
      + host(c.CLI, 'NetworkManager') + sh(`nmcli connection modify 'Wired connection 1' ipv4.method auto ipv4.addresses '' ipv4.gateway ''
nmcli connection up 'Wired connection 1' || { sleep 15; nmcli connection up 'Wired connection 1'; }
ip -4 -br addr`) };

  T['l-nat'] = { sec: 1, title: 'NAT 및 포트 포워딩', cat: 'NAT', lv: 'L2', min: 30, on: 'fw', needs: ['fw', 'ext', 'cli', 'srv'],
    req: c => [
      'FW는 IPv4 패킷 포워딩을 사용하며 재부팅 후에도 유지되어야 합니다.',
      'FW는 nftables로 구성하고 규칙은 /etc/nftables.conf 에 저장하여 부팅 시 적용되도록 합니다.',
      '내부(10.10.10.0/24)에서 외부로 나가는 패킷은 FW의 외부 주소(211.100.10.1)로 마스커레이드합니다.',
      `외부에서 211.100.10.1 의 TCP 2200 포트로 들어오는 연결은 ${c.natS}(${c.natI})의 SSH(TCP ${c.natPort})로 전달합니다.`],
    grade: c => [
      { title: '포워딩·마스커레이드', pts: 1, parts: [
        { dev: 'FW', cmds: ['sysctl net.ipv4.ip_forward', 'nft list ruleset'], expect: ['net\\.ipv4\\.ip_forward = 1', 'masquerade'] },
        { dev: c.CLI, cmds: ['ping -c 2 -W 2 211.100.10.100'], expect: [' 0% packet loss'] }] },
      { title: '포트 포워딩', pts: 1, parts: [
        { dev: 'FW', cmds: ['nft list ruleset | grep dnat'], expect: [`dnat (ip )?to ${rx(c.natI)}:${c.natPort}`] },
        { dev: 'EXT', cmds: ["timeout 5 bash -c 'exec 3<>/dev/tcp/211.100.10.1/2200; head -c 8 <&3'"], expect: ['SSH-2\\.0'] }] },
      { title: '부팅 시 적용', pts: 0.5, parts: [{ dev: 'FW', cmds: ['systemctl is-enabled nftables', 'grep -c ip_forward /etc/sysctl.d/*.conf'], expect: ['^enabled', '^[1-9]'] }] },
    ],
    ans: c => host('FW') + file('/etc/sysctl.d/99-forward.conf', 'net.ipv4.ip_forward=1') + '\n' + sh(`sysctl --system >/dev/null\n${apt('nftables')}`) + '\n'
      + file('/etc/nftables.conf', `#!/usr/sbin/nft -f
flush ruleset
table ip nat {
  chain prerouting {
    type nat hook prerouting priority dstnat; policy accept;
    ip daddr 211.100.10.1 tcp dport 2200 dnat to ${c.natI}:${c.natPort}
  }
  chain postrouting {
    type nat hook postrouting priority srcnat; policy accept;
    ip saddr 10.10.10.0/24 ip daddr != 10.10.10.0/24 masquerade
  }
}`) + '\n' + sh('nft -c -f /etc/nftables.conf\nsystemctl enable nftables\nsystemctl restart nftables\nnft list ruleset') };

  T['l-samba'] = { sec: 1, title: '파일 공유 서비스', cat: 'Samba', lv: 'L1', min: 20, on: 'srv', needs: ['cli'],
    req: c => [
      `${c.S}에 Samba를 설치하고 /srv/samba/share 디렉토리를 공유 이름 "share"로 공유합니다.`,
      'sysop 사용자(Samba 암호 Skill39**)만 읽기·쓰기할 수 있고 guest 접근은 허용하지 않습니다.'],
    grade: c => [
      { title: '공유 목록', pts: 0.5, parts: [{ dev: c.CLI, cmds: [`smbclient -L //${c.I} -U 'sysop%${PW}'`], expect: ['share\\s+Disk'] }] },
      { title: '쓰기 권한', pts: 1, parts: [{ dev: c.CLI, cmds: [`echo wsc > /tmp/wsc.txt; smbclient //${c.I}/share -U 'sysop%${PW}' -c 'put /tmp/wsc.txt wsc.txt; ls'`], expect: ['wsc\\.txt\\s+A'] }] },
      { title: 'guest 차단', pts: 0.5, parts: [{ dev: c.CLI, cmds: [`smbclient //${c.I}/share -N -c ls 2>&1 | tail -1`], expect: ['NT_STATUS_(ACCESS_DENIED|LOGON_FAILURE|ACCOUNT_DISABLED)'] }] },
    ],
    ans: c => host(c.S) + sh(`${apt('samba')}
id sysop >/dev/null 2>&1 || useradd -m -s /bin/bash sysop
mkdir -p /srv/samba/share
chown sysop:sysop /srv/samba/share
grep -q '^\\[share\\]' /etc/samba/smb.conf || cat >> /etc/samba/smb.conf <<'EOF'

[share]
   path = /srv/samba/share
   valid users = sysop
   read only = no
   guest ok = no
EOF
testparm -s >/dev/null
(echo '${PW}'; echo '${PW}') | smbpasswd -s -a sysop
systemctl restart smbd`) + '\n' + host(c.CLI) + sh(apt('smbclient')) };

  T['l-nfs'] = { sec: 1, title: 'NFS 서비스', cat: 'NFS', lv: 'L1', min: 15, on: 'srv', needs: ['cli'],
    req: c => [
      `${c.S}의 /srv/nfs 디렉토리를 10.10.10.0/24 대역에 읽기·쓰기(rw, sync, no_root_squash)로 공유합니다.`,
      `${c.CLI}는 부팅 시 ${c.S}:/srv/nfs 를 /mnt/nfs 에 자동으로 마운트합니다.`],
    grade: c => [
      { title: 'NFS 공유', pts: 1, parts: [{ dev: c.S, cmds: ['exportfs -v'], expect: ['/srv/nfs\\s+10\\.10\\.10\\.0/24\\(\\S*rw\\S*no_root_squash'] }] },
      { title: 'NFS 자동 마운트', pts: 1, parts: [{ dev: c.CLI, cmds: ['findmnt -n /mnt/nfs', 'grep /mnt/nfs /etc/fstab'], expect: [`^/mnt/nfs\\s+${rx(c.I)}:/srv/nfs\\s+nfs`, `^${rx(c.I)}:/srv/nfs\\s+/mnt/nfs\\s+nfs`] }] },
    ],
    ans: c => host(c.S) + sh(`${apt('nfs-kernel-server')}\nmkdir -p /srv/nfs\nchmod 777 /srv/nfs`) + '\n' + file('/etc/exports', '/srv/nfs 10.10.10.0/24(rw,sync,no_root_squash,no_subtree_check)') + '\n' + sh('exportfs -ra\nsystemctl restart nfs-server\nexportfs -v') + '\n'
      + host(c.CLI) + sh(`${apt('nfs-common')}\nmkdir -p /mnt/nfs\nsed -i '\\#/mnt/nfs#d' /etc/fstab\necho '${c.I}:/srv/nfs /mnt/nfs nfs defaults,_netdev 0 0' >> /etc/fstab\nsystemctl daemon-reload\nmount /mnt/nfs\nfindmnt /mnt/nfs`) };

  T['l-ntp'] = { sec: 1, title: '시간 동기화 서비스', cat: 'NTP', lv: 'L1', min: 15, on: 'srv', needs: ['cli'],
    req: c => [
      `${c.S}는 chrony로 외부 시간 출처 없이 자기 시계를 Stratum 8로 제공하는 NTP 서버가 됩니다. 10.10.10.0/24 대역만 허용합니다.`,
      `${c.CLI}는 ${c.S}만 시간 서버로 사용하여 동기화합니다.`],
    grade: c => [
      { title: 'NTP 서버', pts: 0.5, parts: [{ dev: c.S, cmds: ["grep -E '^(local|allow)' /etc/chrony/chrony.conf"], expect: ['^local stratum 8', '^allow 10\\.10\\.10\\.0/24'] }] },
      { title: 'NTP 동기화', pts: 1, parts: [{ dev: c.CLI, cmds: ['chronyc -n sources'], expect: [`^\\^\\*\\s+${rx(c.I)}\\b`] }] },
    ],
    ans: c => host(c.S) + sh(apt('chrony')) + '\n' + file('/etc/chrony/chrony.conf', 'driftfile /var/lib/chrony/chrony.drift\nmakestep 1 3\nrtcsync\nlocal stratum 8\nallow 10.10.10.0/24') + '\n' + sh('systemctl restart chrony') + '\n'
      + host(c.CLI) + sh(apt('chrony')) + '\n' + file('/etc/chrony/chrony.conf', `server ${c.I} iburst\ndriftfile /var/lib/chrony/chrony.drift\nmakestep 1 3\nrtcsync`) + '\n' + sh('systemctl restart chrony\nchronyc waitsync 12 0.5 || true\nchronyc -n sources') };

  T['l-backup'] = { sec: 1, title: '백업 서비스', cat: 'Backup', lv: 'L1', min: 15, on: 'srv', needs: [],
    req: c => [
      `${c.S}에 /root/backup.sh 스크립트를 만들어 /etc 디렉토리를 /backup/etc/ 로 rsync(-a --delete) 합니다. 실행 권한을 줍니다.`,
      '이 스크립트는 root의 crontab으로 매일 02:30에 실행됩니다.'],
    grade: c => [
      { title: '백업 스크립트', pts: 1, parts: [{ dev: c.S, cmds: ['/root/backup.sh && ls /backup/etc/hostname'], expect: ['^/backup/etc/hostname$'] }] },
      { title: '예약 작업', pts: 0.5, parts: [{ dev: c.S, cmds: ['crontab -l'], expect: ['^30\\s+2\\s+\\*\\s+\\*\\s+\\*\\s+/root/backup\\.sh'] }] },
    ],
    ans: c => host(c.S) + sh(apt('rsync cron')) + '\n' + file('/root/backup.sh', '#!/bin/bash\nmkdir -p /backup/etc\nrsync -a --delete /etc/ /backup/etc/') + '\n'
      + sh("chmod 755 /root/backup.sh\n/root/backup.sh\n(crontab -l 2>/dev/null | grep -v backup.sh; echo '30 2 * * * /root/backup.sh') | crontab -\nsystemctl enable --now cron\ncrontab -l") };

  T['l-nft'] = { sec: 1, title: '호스트 방화벽', cat: 'Firewall', lv: 'L2', min: 20, on: 'srv', needs: ['cli'],
    req: c => [
      `${c.S}는 nftables(inet filter 테이블)로 들어오는 패킷의 기본 정책을 drop 으로 합니다. 재부팅 후에도 적용되어야 합니다.`,
      `이미 맺은 연결, lo, ICMP 와 ${c.S}에서 제공하는 서비스 포트(${c.portText})만 허용합니다.`],
    grade: c => [
      { title: '방화벽 정책', pts: 1, parts: [{ dev: c.S, cmds: ['nft list chain inet filter input', 'systemctl is-enabled nftables'], expect: ['policy drop', `tcp dport .*\\b${c.ports.tcp[0]}\\b`, '^enabled'] }] },
      { title: '허용 서비스 접속', pts: 0.5, parts: [{ dev: c.CLI, cmds: [`ping -c 2 -W 2 ${c.I}`, `timeout 3 bash -c 'echo > /dev/tcp/${c.I}/${c.ports.tcp[0]}' && echo PORT-OPEN`], expect: [' 0% packet loss', '^PORT-OPEN'] }] },
    ],
    ans: c => host(c.S) + sh(apt('nftables')) + '\n' + file('/etc/nftables.conf', `#!/usr/sbin/nft -f
flush ruleset
table inet filter {
  chain input {
    type filter hook input priority filter; policy drop;
    ct state established,related accept
    iif "lo" accept
    meta l4proto { icmp, ipv6-icmp } accept
    tcp dport { ${c.ports.tcp.join(', ')} } accept${c.ports.udp.length ? `\n    udp dport { ${c.ports.udp.join(', ')} } accept` : ''}
  }
}`) + '\n' + sh('nft -c -f /etc/nftables.conf\nsystemctl enable nftables\nsystemctl restart nftables\nnft list chain inet filter input') };

  // ===== 2과제 (Windows Server 2025 / Windows 11) =====
  const waitAD = 'for ($i = 0; $i -lt 60; $i++) { try { Get-ADDomain -ErrorAction Stop | Out-Null; break } catch { Start-Sleep 10 } }';
  T['w-ad'] = { sec: 2, title: 'Active Directory 도메인 서비스', cat: 'AD', lv: 'L2', min: 30, on: 'dc', needs: [],
    req: () => [
      `DC1을 루트 포레스트 "${DOM}"(NetBIOS 이름 ${NB})의 첫 번째 도메인 컨트롤러로 구성합니다. 디렉터리 서비스 복원 모드 암호는 "Skill39**"입니다.`,
      'OU "Sales", "Tech"를 만들고 Sales에 sales01~sales03, Tech에 tech01~tech03 사용자를 만듭니다. 암호는 Skill39**, 암호 만료 없음입니다.',
      '각 OU에 전역 보안 그룹 "G_Sales", "G_Tech"를 만들고 같은 OU의 사용자를 구성원으로 넣습니다.'],
    grade: () => [
      { title: '도메인', pts: 1, parts: [{ dev: 'DC1', cmds: ['(Get-ADDomain).DNSRoot', '(Get-ADDomain).NetBIOSName'], expect: ['^wsc2027\\.local', `^${NB}`] }] },
      { title: 'OU·사용자', pts: 1, parts: [{ dev: 'DC1', cmds: [`Get-ADUser -Filter * -SearchBase 'OU=Tech,${DN}' | Sort-Object Name | Select-Object -ExpandProperty Name`, `(Get-ADUser sales03 -Properties PasswordNeverExpires).PasswordNeverExpires`], expect: ['^tech01', '^tech03', '^True'] }] },
      { title: '그룹', pts: 0.5, parts: [{ dev: 'DC1', cmds: ['Get-ADGroupMember G_Sales | Select-Object -ExpandProperty SamAccountName', '(Get-ADGroup G_Tech).DistinguishedName'], expect: ['^sales02', `^CN=G_Tech,OU=Tech,${rx(DN)}`] }] },
    ],
    ans: () => host('DC1') + gui([
      '서버 관리자 → 관리 → 역할 및 기능 추가 → Active Directory 도메인 서비스(관리 도구 포함)',
      '알림(깃발) → 이 서버를 도메인 컨트롤러로 승격 → 새 포리스트 `' + DOM + '` → DSRM 암호 `Skill39**` → NetBIOS `' + NB + '` → 설치 → 재부팅',
      'Active Directory 사용자 및 컴퓨터 → 도메인 우클릭 → 새로 만들기 → 조직 구성 단위 Sales, Tech',
      '각 OU에 사용자 sales01~03 / tech01~03 (암호 Skill39**, "암호 사용 기간 제한 없음" 체크)',
      '각 OU에 그룹 G_Sales / G_Tech (전역, 보안) → 구성원 추가'])
      + ps(`Install-WindowsFeature AD-Domain-Services -IncludeManagementTools | Out-Null
$pw = ConvertTo-SecureString '${PW}' -AsPlainText -Force
Install-ADDSForest -DomainName ${DOM} -DomainNetbiosName ${NB} -InstallDns -SafeModeAdministratorPassword $pw -Force -NoRebootOnCompletion`) + '\n@reboot\n\n'
      + ps(`${waitAD}
$pw = ConvertTo-SecureString '${PW}' -AsPlainText -Force
foreach ($ou in 'Sales', 'Tech') {
  if (-not (Get-ADOrganizationalUnit -Filter "Name -eq '$ou'")) { New-ADOrganizationalUnit -Name $ou -Path '${DN}' }
  $g = 'G_' + $ou
  if (-not (Get-ADGroup -Filter "Name -eq '$g'")) { New-ADGroup -Name $g -GroupScope Global -GroupCategory Security -Path "OU=$ou,${DN}" }
  foreach ($n in 1..3) {
    $u = $ou.ToLower() + ('{0:D2}' -f $n)
    if (-not (Get-ADUser -Filter "SamAccountName -eq '$u'")) { New-ADUser -Name $u -SamAccountName $u -UserPrincipalName "$u@${DOM}" -Path "OU=$ou,${DN}" -AccountPassword $pw -Enabled $true -PasswordNeverExpires $true }
    Add-ADGroupMember -Identity $g -Members $u
  }
}`) };

  T['w-dns'] = { sec: 2, title: 'DNS 서비스', cat: 'DNS', lv: 'L1', min: 20, on: 'dc', needs: [],
    req: c => [
      `DC1의 "${DOM}" 정방향 조회 영역${c.has('w-ad') ? '(Active Directory 통합)' : '(주 영역, 영역 파일 사용)'}에 A 레코드 www → ${c.webIp}${c.srvs.map(h => `, ${h.n.toLowerCase()} → ${h.ip}`).join('')}를 등록합니다.`,
      '역방향 조회 영역 "10.20.10.in-addr.arpa"를 만들고 위 레코드와 dc1의 PTR 레코드를 등록합니다.',
      `별칭(CNAME) intranet.${DOM} → www.${DOM} 을 등록합니다.`],
    grade: c => [
      { title: '정방향·별칭', pts: 1, parts: [{ dev: 'DC1', cmds: [`Resolve-DnsName www.${DOM} -Server 10.20.10.10 -Type A | Format-List Name,IPAddress`, `Resolve-DnsName intranet.${DOM} -Server 10.20.10.10 -Type CNAME | Format-List NameHost`], expect: [`IPAddress\\s*:\\s*${rx(c.webIp)}`, 'NameHost\\s*:\\s*www\\.wsc2027\\.local'] }] },
      { title: '역방향', pts: 1, parts: [{ dev: 'DC1', cmds: ['Resolve-DnsName 10.20.10.10 -Server 10.20.10.10 | Format-List NameHost', `Resolve-DnsName ${c.webIp} -Server 10.20.10.10 | Format-List NameHost`], expect: ['NameHost\\s*:\\s*dc1\\.wsc2027\\.local', 'NameHost\\s*:\\s*www\\.wsc2027\\.local'] }] },
    ],
    ans: c => host('DC1') + gui([
      c.has('w-ad') ? 'DNS 관리자 → 정방향 조회 영역 → ' + DOM + '(AD 승격 때 만들어짐)' : '서버 관리자 → 역할 추가 → DNS 서버 → DNS 관리자 → 정방향 조회 영역 → 새 영역 → 주 영역 ' + DOM,
      'www / ' + c.srvs.map(h => h.n.toLowerCase()).join(' / ') + ' 새 호스트(A) — "연결된 PTR 레코드 만들기" 체크',
      '역방향 조회 영역 → 새 영역 → IPv4 → 네트워크 ID 10.20.10 → dc1 PTR 추가',
      '정방향 영역 → 새 별칭(CNAME) intranet → www.' + DOM])
      + ps(`${c.has('w-ad') ? waitAD : `Install-WindowsFeature DNS -IncludeManagementTools | Out-Null
if (-not (Get-DnsServerZone ${DOM} -ErrorAction Ignore)) { Add-DnsServerPrimaryZone -Name ${DOM} -ZoneFile ${DOM}.dns }`}
if (-not (Get-DnsServerZone 10.20.10.in-addr.arpa -ErrorAction Ignore)) { Add-DnsServerPrimaryZone -NetworkId 10.20.10.0/24 ${c.has('w-ad') ? '-ReplicationScope Domain' : '-ZoneFile 10.20.10.in-addr.arpa.dns'} }
${[{ n: 'www', ip: c.webIp }, ...c.srvs.map(h => ({ n: h.n.toLowerCase(), ip: h.ip }))].map(r => `if (-not (Get-DnsServerResourceRecord -ZoneName ${DOM} -Name ${r.n} -RRType A -ErrorAction Ignore)) { Add-DnsServerResourceRecordA -ZoneName ${DOM} -Name ${r.n} -IPv4Address ${r.ip} -CreatePtr }`).join('\n')}
${c.has('w-ad') ? '' : `if (-not (Get-DnsServerResourceRecord -ZoneName ${DOM} -Name dc1 -RRType A -ErrorAction Ignore)) { Add-DnsServerResourceRecordA -ZoneName ${DOM} -Name dc1 -IPv4Address 10.20.10.10 }\n`}if (-not (Get-DnsServerResourceRecord -ZoneName 10.20.10.in-addr.arpa -Name 10 -RRType Ptr -ErrorAction Ignore)) { Add-DnsServerResourceRecordPtr -ZoneName 10.20.10.in-addr.arpa -Name 10 -PtrDomainName dc1.${DOM} }
if (-not (Get-DnsServerResourceRecord -ZoneName ${DOM} -Name intranet -RRType CName -ErrorAction Ignore)) { Add-DnsServerResourceRecordCName -ZoneName ${DOM} -Name intranet -HostNameAlias www.${DOM} }`) };

  T['w-dhcp'] = { sec: 2, title: 'DHCP 서비스', cat: 'DHCP', lv: 'L1', min: 20, on: 'dc', needs: ['cli'],
    req: c => [
      `DC1에 DHCP 서버를 설치합니다${c.has('w-ad') ? '(Active Directory에 권한 부여)' : ''}.`,
      '범위 이름 "LAN", 10.20.10.150 ~ 10.20.10.199 /24, 임대 기간 8시간으로 구성합니다.',
      `범위 옵션: DNS 서버 10.20.10.10, DNS 도메인 이름 "${DOM}"`,
      'CLIENT는 DHCP로 주소를 받습니다.'],
    grade: c => [
      { title: 'DHCP 범위', pts: 1, parts: [{ dev: 'DC1', cmds: ['Get-DhcpServerv4Scope | Format-List Name,StartRange,EndRange,LeaseDuration,State', 'Get-DhcpServerv4OptionValue -ScopeId 10.20.10.0 | Format-List OptionId,Value'], expect: ['Name\\s*:\\s*LAN', 'StartRange\\s*:\\s*10\\.20\\.10\\.150', 'EndRange\\s*:\\s*10\\.20\\.10\\.199', 'LeaseDuration\\s*:\\s*08:00:00', '\\{10\\.20\\.10\\.10\\}'] }] },
      { title: 'DHCP 클라이언트', pts: 1, parts: [{ dev: 'CLIENT', cmds: ['Get-NetIPAddress -AddressFamily IPv4 -PrefixOrigin Dhcp | Format-List IPAddress'], expect: ['IPAddress\\s*:\\s*10\\.20\\.10\\.1[5-9]\\d'] }] },
    ],
    ans: c => host('DC1') + gui(['역할 및 기능 추가 → DHCP 서버 → 설치 후 알림 → "DHCP 구성 완료"' + (c.has('w-ad') ? '(권한 부여)' : ''), 'DHCP 관리 콘솔 → IPv4 → 새 범위 LAN: 10.20.10.150~199 /24, 임대 기간 8시간, DNS 10.20.10.10, 도메인 ' + DOM + ' → 활성화'])
      + ps(`${c.has('w-ad') ? waitAD + '\n' : ''}Install-WindowsFeature DHCP -IncludeManagementTools | Out-Null
netsh dhcp add securitygroups | Out-Null
Restart-Service DHCPServer
${c.has('w-ad') ? `Add-DhcpServerInDC -DnsName dc1.${DOM} -IPAddress 10.20.10.10\n` : ''}if (-not (Get-DhcpServerv4Scope -ScopeId 10.20.10.0 -ErrorAction Ignore)) { Add-DhcpServerv4Scope -Name LAN -StartRange 10.20.10.150 -EndRange 10.20.10.199 -SubnetMask 255.255.255.0 -LeaseDuration 08:00:00 -State Active }
Set-DhcpServerv4OptionValue -ScopeId 10.20.10.0 -DnsServer 10.20.10.10 -DnsDomain ${DOM}
Set-ItemProperty HKLM:\\SOFTWARE\\Microsoft\\ServerManager\\Roles\\12 -Name ConfigurationState -Value 2`) + '\n'
      + host('CLIENT') + gui(['설정 → 네트워크 및 인터넷 → 이더넷 → IP 할당 "자동(DHCP)"', '명령 프롬프트에서 ipconfig /renew'])
      + ps(`Get-NetAdapter | Where-Object Status -eq Up | Set-NetIPInterface -Dhcp Enabled
Get-NetAdapter | Where-Object Status -eq Up | Set-DnsClientServerAddress -ResetServerAddresses
for ($i = 0; $i -lt 30; $i++) { ipconfig /renew | Out-Null; if (Get-NetIPAddress -AddressFamily IPv4 -PrefixOrigin Dhcp -ErrorAction Ignore | Where-Object IPAddress -like '10.20.10.*') { break }; Start-Sleep 5 }
Get-NetIPAddress -AddressFamily IPv4 | Format-Table InterfaceAlias,IPAddress,PrefixOrigin`) };

  T['w-join'] = { sec: 2, title: '도메인 가입', cat: 'AD', lv: 'L1', min: 15, on: 'dc', needs: [], deps: ['w-ad'],
    req: c => [`${eul(c.members.join(', '))} "${DOM}" 도메인에 등록합니다.`],
    grade: c => [{ title: '도메인 가입', pts: 1, parts: c.members.map(m => ({ dev: m, cmds: ['(Get-CimInstance Win32_ComputerSystem).Domain'], expect: ['^wsc2027\\.local'] })) }],
    ans: c => c.members.map(m => host(m) + gui(['설정(서버는 서버 관리자 → 로컬 서버) → 컴퓨터 이름 → 변경 → 도메인 ' + DOM + ' → ' + NB + '\\Administrator / Skill39** → 재시작'])
      + ps(`for ($i = 0; $i -lt 30; $i++) { if (Resolve-DnsName ${DOM} -ErrorAction Ignore) { break }; Start-Sleep 5; ipconfig /renew | Out-Null }
if ((Get-CimInstance Win32_ComputerSystem).Domain -ne '${DOM}') {
  $cr = New-Object PSCredential('${NB}\\Administrator', (ConvertTo-SecureString '${PW}' -AsPlainText -Force))
  Add-Computer -DomainName ${DOM} -Credential $cr -Force
}`) + '\n@reboot\n').join('\n') };

  T['w-gpo'] = { sec: 2, title: '그룹 정책', cat: 'GPO', lv: 'L2', min: 25, on: 'dc', needs: [], deps: ['w-ad'],
    req: () => [
      '도메인 암호 정책(Default Domain Policy): 최소 길이 10자, 복잡성 사용, 최대 사용 기간 90일',
      'GPO "Tech-Policy"를 만들어 OU "Tech"에 연결합니다. 이 정책을 받는 사용자는 제어판과 PC 설정에 접근할 수 없습니다.',
      'GPO "Logon-Banner"를 도메인에 연결하여 로그온 전 메시지(제목 "WSC2027", 내용 "Authorized users only")를 표시합니다.'],
    grade: c => [
      { title: '암호 정책', pts: 1, parts: [{ dev: 'DC1', cmds: ['Get-ADDefaultDomainPasswordPolicy | Format-List MinPasswordLength,ComplexityEnabled,MaxPasswordAge'], expect: ['MinPasswordLength\\s*:\\s*10', 'ComplexityEnabled\\s*:\\s*True', 'MaxPasswordAge\\s*:\\s*90\\.00:00:00'] }] },
      { title: 'Tech-Policy', pts: 1, parts: [{ dev: 'DC1', cmds: [`(Get-GPInheritance 'OU=Tech,${DN}').GpoLinks | Format-List DisplayName`, "Get-GPRegistryValue -Name Tech-Policy -Key 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Policies\\Explorer' -ValueName NoControlPanel | Format-List Value"], expect: ['DisplayName\\s*:\\s*Tech-Policy', 'Value\\s*:\\s*1'] }] },
      { title: 'Logon-Banner', pts: 1, parts: [{ dev: 'DC1', cmds: ["Get-GPRegistryValue -Name Logon-Banner -Key 'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Policies\\System' -ValueName LegalNoticeCaption | Format-List Value"], expect: ['Value\\s*:\\s*WSC2027'] },
        ...(c.has('w-join') && c.H.CLIENT ? [{ dev: 'CLIENT', time: 120, cmds: ['gpupdate /force | Out-Null; Get-ItemProperty HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Policies\\System | Format-List LegalNoticeCaption,LegalNoticeText'], expect: ['LegalNoticeCaption\\s*:\\s*WSC2027', 'LegalNoticeText\\s*:\\s*Authorized users only'] }] : [])] },
    ],
    ans: () => host('DC1') + gui([
      '그룹 정책 관리 → Default Domain Policy 편집 → 컴퓨터 구성 → 정책 → Windows 설정 → 보안 설정 → 계정 정책 → 암호 정책: 최소 길이 10, 복잡성 사용, 최대 사용 기간 90',
      'Tech OU 우클릭 → 이 도메인에서 GPO를 만들어 여기에 연결 → Tech-Policy → 편집 → 사용자 구성 → 관리 템플릿 → 제어판 → "제어판 및 PC 설정에 대한 액세스 금지" 사용',
      '도메인 우클릭 → GPO 만들어 연결 → Logon-Banner → 편집 → 컴퓨터 구성 → 보안 옵션 → "대화형 로그온: 로그온을 시도하는 사용자에 대한 메시지 제목/텍스트"'])
      + ps(`${waitAD}
Set-ADDefaultDomainPasswordPolicy -Identity ${DOM} -MinPasswordLength 10 -ComplexityEnabled $true -MaxPasswordAge 90.00:00:00
if (-not (Get-GPO -Name Tech-Policy -ErrorAction Ignore)) { New-GPO -Name Tech-Policy | New-GPLink -Target 'OU=Tech,${DN}' | Out-Null }
Set-GPRegistryValue -Name Tech-Policy -Key 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Policies\\Explorer' -ValueName NoControlPanel -Type DWord -Value 1 | Out-Null
if (-not (Get-GPO -Name Logon-Banner -ErrorAction Ignore)) { New-GPO -Name Logon-Banner | New-GPLink -Target '${DN}' | Out-Null }
Set-GPRegistryValue -Name Logon-Banner -Key 'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Policies\\System' -ValueName LegalNoticeCaption -Type String -Value 'WSC2027' | Out-Null
Set-GPRegistryValue -Name Logon-Banner -Key 'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Policies\\System' -ValueName LegalNoticeText -Type String -Value 'Authorized users only' | Out-Null`) };

  T['w-share'] = { sec: 2, title: '파일 공유', cat: 'SMB', lv: 'L1', min: 20, on: 'srv', needs: [],
    req: c => [
      `${c.S}에 C:\\Shares\\Public 폴더를 만들고 "Public" 이름으로 공유합니다. 공유 권한은 Everyone 변경(Change)입니다.`,
      'NTFS 권한은 상속을 끊고 Administrators·SYSTEM 모든 권한, Authenticated Users 수정(Modify)만 둡니다.'],
    grade: c => [
      { title: '공유 권한', pts: 1, parts: [{ dev: c.S, cmds: ['Get-SmbShareAccess Public | Format-Table AccountName,AccessRight -AutoSize'], expect: ['Everyone\\s+Change'] }] },
      { title: 'NTFS 권한', pts: 1, parts: [{ dev: c.S, cmds: ['(Get-Acl C:\\Shares\\Public).Access | Format-Table IdentityReference,FileSystemRights,IsInherited -AutoSize', '(Get-Acl C:\\Shares\\Public).AreAccessRulesProtected'], expect: ['Authenticated Users\\s+Modify, Synchronize\\s+False', '^True'] }] },
    ],
    ans: c => host(c.S) + gui(['파일 탐색기 → C:\\Shares\\Public 폴더 만들기', '속성 → 공유 → 고급 공유 → 공유 이름 Public → 권한 Everyone "변경" 허용', '속성 → 보안 → 고급 → 상속 사용 안 함(명시적 권한으로 변환) → Users 등 제거 → Authenticated Users "수정" 추가'])
      + ps(`New-Item -ItemType Directory C:\\Shares\\Public -Force | Out-Null
if (-not (Get-SmbShare Public -ErrorAction Ignore)) { New-SmbShare -Name Public -Path C:\\Shares\\Public -ChangeAccess Everyone | Out-Null }
icacls C:\\Shares\\Public /inheritance:r /grant:r '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' '*S-1-5-11:(OI)(CI)M' | Out-Null
(Get-Acl C:\\Shares\\Public).Access | Format-Table IdentityReference,FileSystemRights -AutoSize`) };

  T['w-fsrm'] = { sec: 2, title: '파일 서버 리소스 관리자', cat: 'FSRM', lv: 'L2', min: 20, on: 'srv', needs: [],
    req: c => [
      `${c.S}에 파일 서버 리소스 관리자를 설치하고 C:\\Shares\\Data 폴더에 100MB 하드 할당량을 적용합니다.`,
      '같은 폴더에 실행 파일(*.exe, *.bat) 저장을 막는 활성 파일 차단을 적용합니다. 파일 그룹 이름은 "WSC-Exe"입니다.'],
    grade: c => [
      { title: '할당량', pts: 1, parts: [{ dev: c.S, cmds: ['Get-FsrmQuota C:\\Shares\\Data | Format-List Path,Size,SoftLimit'], expect: ['Size\\s*:\\s*104857600', 'SoftLimit\\s*:\\s*False'] }] },
      { title: '파일 차단', pts: 1, parts: [{ dev: c.S, cmds: ['Get-FsrmFileScreen C:\\Shares\\Data | Format-List Active,IncludeGroup', "try { Set-Content C:\\Shares\\Data\\wsc.exe 'x' -ErrorAction Stop; 'ALLOWED' } catch { 'BLOCKED' }"], expect: ['Active\\s*:\\s*True', 'WSC-Exe', '^BLOCKED'] }] },
    ],
    ans: c => host(c.S) + gui(['역할 및 기능 추가 → 파일 및 저장소 서비스 → 파일 서버 리소스 관리자', 'FSRM → 할당량 관리 → 할당량 만들기 → C:\\Shares\\Data, 100MB 하드 제한', '파일 차단 관리 → 파일 그룹 만들기 WSC-Exe(*.exe, *.bat) → 파일 차단 만들기 → C:\\Shares\\Data, 적극적 차단, WSC-Exe'])
      + ps(`Install-WindowsFeature FS-Resource-Manager -IncludeManagementTools | Out-Null
New-Item -ItemType Directory C:\\Shares\\Data -Force | Out-Null
if (-not (Get-FsrmQuota C:\\Shares\\Data -ErrorAction Ignore)) { New-FsrmQuota -Path C:\\Shares\\Data -Size 100MB | Out-Null }
if (-not (Get-FsrmFileGroup WSC-Exe -ErrorAction Ignore)) { New-FsrmFileGroup -Name WSC-Exe -IncludePattern @('*.exe', '*.bat') | Out-Null }
if (-not (Get-FsrmFileScreen C:\\Shares\\Data -ErrorAction Ignore)) { New-FsrmFileScreen -Path C:\\Shares\\Data -IncludeGroup WSC-Exe -Active | Out-Null }`) };

  T['w-iis'] = { sec: 2, title: '웹 서비스', cat: 'Web', lv: 'L2', min: 25, on: 'srv', needs: [],
    req: c => [
      `${c.S}에 IIS를 설치하고 기본 웹 사이트의 첫 페이지가 "Welcome to WSC 2027 Practice"를 출력하도록 합니다.`,
      `자체 서명 인증서(DNS 이름 www.${DOM})를 만들어 기본 웹 사이트에 HTTPS(443) 바인딩을 추가합니다.`],
    grade: c => [
      { title: '웹 페이지', pts: 1, parts: [{ dev: c.H.CLIENT ? 'CLIENT' : c.S, cmds: [`curl.exe -s http://${c.I}/`, `curl.exe -sk https://${c.I}/`], expect: ['Welcome to WSC 2027 Practice'] }] },
      { title: 'HTTPS 바인딩', pts: 1, parts: [{ dev: c.S, cmds: ["Get-WebBinding -Name 'Default Web Site' | Format-Table protocol,bindingInformation -AutoSize", "Get-ChildItem Cert:\\LocalMachine\\My | Where-Object Subject -like '*www*' | Format-List Subject"], expect: ['https\\s+\\*:443:', 'CN=www\\.wsc2027\\.local'] }] },
    ],
    ans: c => host(c.S) + gui(['역할 및 기능 추가 → 웹 서버(IIS)', 'C:\\inetpub\\wwwroot\\index.html 에 문구 저장', 'IIS 관리자 → 서버 → 서버 인증서 → 자체 서명 인증서 만들기(이름 www.' + DOM + ') — 또는 PowerShell New-SelfSignedCertificate', '기본 웹 사이트 → 바인딩 → 추가 → https, 443, 인증서 선택'])
      + ps(`Install-WindowsFeature Web-Server -IncludeManagementTools | Out-Null
Set-Content C:\\inetpub\\wwwroot\\index.html 'Welcome to WSC 2027 Practice' -Encoding Ascii
Import-Module WebAdministration
$c = Get-ChildItem Cert:\\LocalMachine\\My | Where-Object Subject -eq 'CN=www.${DOM}' | Select-Object -First 1
if (-not $c) { $c = New-SelfSignedCertificate -DnsName www.${DOM} -CertStoreLocation Cert:\\LocalMachine\\My }
if (-not (Get-WebBinding -Name 'Default Web Site' -Protocol https)) { New-WebBinding -Name 'Default Web Site' -Protocol https -Port 443 }
(Get-WebBinding -Name 'Default Web Site' -Protocol https).AddSslCertificate($c.Thumbprint, 'My')`) };

  // ===== 3과제 (CML: IOSv / IOSvL2) =====
  const lanIf = c => c.has('c-vlan') ? ['GigabitEthernet0/1.10', 'GigabitEthernet0/1.20'] : ['GigabitEthernet0/1'];
  T['c-basic'] = { sec: 3, title: '장비 기본 보안', cat: 'Basic', lv: 'L1', min: 10, on: 'R1', needs: [],
    req: c => [
      `모든 장비(${c.devs.join(', ')})에 enable secret "Skill39**"를 설정하고 평문 암호를 암호화(service password-encryption)합니다.`,
      '모든 장비에 MOTD 배너 "WSC2027"을 설정하고, 콘솔은 5분 동안 입력이 없으면 끊습니다.'],
    grade: c => [
      { title: '기본 보안', pts: 1, parts: c.devs.filter(d => d === 'R1' || d === c.devs[c.devs.length - 1]).map(d => ({ dev: d, cmds: ['show running-config | include ^enable secret|^service password-encryption|^banner', 'show running-config | section line con 0'], expect: ['^enable secret', '^service password-encryption', '^banner motd \\^CWSC2027\\^C', 'exec-timeout 5 0'] })) },
    ],
    ans: c => host(c.devs) + ios(`enable secret ${PW}\nservice password-encryption\nbanner motd ^WSC2027^\nline con 0\n exec-timeout 5 0`) };

  T['c-vlan'] = { sec: 3, title: 'VLAN 및 VLAN 간 라우팅', cat: 'VLAN', lv: 'L2', min: 25, on: 'R1', needs: ['SW1'],
    req: c => [
      'SW1에 VLAN 10(이름 SALES), VLAN 20(이름 TECH)을 만듭니다. Gi0/3은 VLAN 10, Gi1/0은 VLAN 20 액세스 포트입니다.',
      'SW1 Gi0/0 은 R1과 연결되는 802.1Q 트렁크입니다.',
      'R1은 Gi0/1 하위 인터페이스로 VLAN 간 라우팅을 합니다: Gi0/1.10 → 10.30.10.1/24, Gi0/1.20 → 10.30.20.1/24'],
    grade: () => [
      { title: 'VLAN', pts: 1, parts: [{ dev: 'SW1', cmds: ['show vlan brief'], expect: ['^10\\s+SALES\\s+active\\s+.*Gi0/3', '^20\\s+TECH\\s+active\\s+.*Gi1/0'] }] },
      { title: '트렁크', pts: 0.5, parts: [{ dev: 'SW1', cmds: ['show interfaces trunk'], expect: ['^Gi0/0\\s+on\\s+802\\.1q\\s+trunking'] }] },
      { title: 'VLAN 간 라우팅', pts: 1, parts: [{ dev: 'R1', cmds: ['show ip interface brief | include 0/1'], expect: ['GigabitEthernet0/1\\.10\\s+10\\.30\\.10\\.1\\s+YES\\s+\\S+\\s+up\\s+up', 'GigabitEthernet0/1\\.20\\s+10\\.30\\.20\\.1\\s+YES\\s+\\S+\\s+up\\s+up'] }] },
    ],
    ans: c => host('SW1') + ios(`vlan 10\n name SALES\nvlan 20\n name TECH\ninterface GigabitEthernet0/0\n switchport trunk encapsulation dot1q\n switchport mode trunk\n no shutdown\ninterface GigabitEthernet0/3\n switchport mode access\n switchport access vlan 10\n no shutdown\ninterface GigabitEthernet1/0\n switchport mode access\n switchport access vlan 20\n no shutdown`) + '\n'
      + (c.H.SW2 ? host('SW2') + ios('vlan 10\n name SALES\nvlan 20\n name TECH') + '\n' : '')
      + host('R1') + ios('interface GigabitEthernet0/1\n no ip address\n no shutdown\ninterface GigabitEthernet0/1.10\n encapsulation dot1Q 10\n ip address 10.30.10.1 255.255.255.0\ninterface GigabitEthernet0/1.20\n encapsulation dot1Q 20\n ip address 10.30.20.1 255.255.255.0') };

  T['c-ospf'] = { sec: 3, title: 'OSPF', cat: 'OSPF', lv: 'L2', min: 20, on: 'R1', needs: ['R2'],
    req: c => [
      'R1, R2는 OSPF 프로세스 1, 영역 0으로 연결된 모든 네트워크(루프백 포함)를 광고합니다. 라우터 ID는 R1 1.1.1.1, R2 2.2.2.2 입니다.',
      `R1의 LAN 인터페이스(${lanIf(c).join(', ')})는 패시브 인터페이스입니다.`,
      ...(c.has('c-nat') ? ['R1은 ISP 방향 기본 경로를 OSPF로 R2에 전파합니다.'] : [])],
    grade: c => [
      { title: 'OSPF 이웃', pts: 1, parts: [{ dev: 'R1', cmds: ['show ip ospf neighbor'], expect: ['^2\\.2\\.2\\.2\\s+\\d+\\s+FULL'] }] },
      { title: 'OSPF 경로', pts: 1, parts: [{ dev: 'R2', cmds: ['show ip route ospf'], expect: ['^O\\s+1\\.1\\.1\\.1\\b', '^O\\s+10\\.30\\.10\\.0/24', ...(c.has('c-nat') ? ['^O\\*E2\\s+0\\.0\\.0\\.0/0'] : [])] }] },
      { title: '패시브 인터페이스', pts: 0.5, parts: [{ dev: 'R1', cmds: ['show ip protocols | section Passive'], expect: [rx(lanIf(c)[0].replace('GigabitEthernet', 'GigabitEthernet'))] }] },
    ],
    ans: c => host('R1') + ios(`router ospf 1\n router-id 1.1.1.1\n${lanIf(c).map(i => ` passive-interface ${i}`).join('\n')}\n network 1.1.1.1 0.0.0.0 area 0\n network 10.30.12.0 0.0.0.3 area 0\n network 10.30.10.0 0.0.0.255 area 0${c.has('c-vlan') ? '\n network 10.30.20.0 0.0.0.255 area 0' : ''}${c.has('c-nat') ? '\n default-information originate' : ''}`) + '\n'
      + host('R2') + ios('router ospf 1\n router-id 2.2.2.2\n network 2.2.2.2 0.0.0.0 area 0\n network 10.30.12.0 0.0.0.3 area 0\n network 10.30.40.0 0.0.0.255 area 0') };

  T['c-nat'] = { sec: 3, title: 'NAT', cat: 'NAT', lv: 'L2', min: 25, on: 'R1', needs: ['ISP'],
    req: c => [
      'R1의 Gi0/0(ISP 방향)은 outside, LAN 인터페이스' + (c.H.R2 ? '와 R2 방향 Gi0/2' : '') + '는 inside 입니다. R1의 기본 경로는 ISP(211.100.30.1)입니다.',
      '10.30.0.0/16 에서 나가는 패킷은 Gi0/0 주소로 PAT(overload) 합니다. 표준 ACL 이름은 "NAT-IN" 입니다.',
      '내부 서버 10.30.10.10 은 공인 주소 211.100.32.10 으로 정적 NAT 합니다. (ISP에는 211.100.32.0/29 → R1 경로가 이미 있습니다)'],
    grade: () => [
      { title: 'PAT', pts: 1, parts: [{ dev: 'R1', cmds: ['ping 211.100.31.1 source 10.30.10.1 repeat 3', 'show ip nat translations | include icmp'], expect: ['Success rate is [1-9]\\d* percent', 'icmp 211\\.100\\.30\\.2:\\d+\\s+10\\.30\\.10\\.1:\\d+'] }] },
      { title: '정적 NAT', pts: 1, parts: [{ dev: 'R1', cmds: ['show ip nat translations | include ---', 'show running-config | include ip nat inside source'], expect: ['211\\.100\\.32\\.10\\s+10\\.30\\.10\\.10', 'ip nat inside source list NAT-IN interface GigabitEthernet0/0 overload'] }] },
    ],
    ans: c => host('R1') + ios(`ip route 0.0.0.0 0.0.0.0 211.100.30.1\nip access-list standard NAT-IN\n permit 10.30.0.0 0.0.255.255\ninterface GigabitEthernet0/0\n ip nat outside\n${lanIf(c).map(i => `interface ${i}\n ip nat inside`).join('\n')}${c.H.R2 ? '\ninterface GigabitEthernet0/2\n ip nat inside' : ''}\nip nat inside source list NAT-IN interface GigabitEthernet0/0 overload\nip nat inside source static 10.30.10.10 211.100.32.10`) };

  T['c-acl'] = { sec: 3, title: 'ACL', cat: 'ACL', lv: 'L2', min: 15, on: 'R1', needs: [],
    req: c => [
      `R1에 확장 ACL "LAN-IN"을 만들어 LAN에서 들어오는 telnet(TCP 23)과 HTTP(TCP 80)를 차단하고 나머지는 모두 허용합니다.`,
      `ACL은 R1의 ${lanIf(c).join(', ')} 들어오는(in) 방향에 적용합니다.`],
    grade: c => [
      { title: 'ACL 항목', pts: 1, parts: [{ dev: 'R1', cmds: ['show access-lists LAN-IN'], expect: ['deny tcp any any eq telnet', 'deny tcp any any eq www', 'permit ip any any'] }] },
      { title: 'ACL 적용', pts: 0.5, parts: [{ dev: 'R1', cmds: [`show ip interface ${lanIf(c)[0]} | include access list`], expect: ['Inbound\\s+access list is LAN-IN'] }] },
    ],
    ans: c => host('R1') + ios(`ip access-list extended LAN-IN\n deny tcp any any eq telnet\n deny tcp any any eq www\n permit ip any any\n${lanIf(c).map(i => `interface ${i}\n ip access-group LAN-IN in`).join('\n')}`) };

  T['c-dhcp'] = { sec: 3, title: 'DHCP 서버', cat: 'DHCP', lv: 'L1', min: 15, on: 'R1', needs: [],
    req: c => [
      'R1은 10.30.10.0/24 의 DHCP 서버입니다. 풀 이름 "LAN10", 기본 게이트웨이 10.30.10.1, DNS 서버 211.100.31.1, 도메인 이름 "wsc2027.local", 임대 1일',
      '10.30.10.1 ~ 10.30.10.50 은 임대하지 않습니다.',
      ...(c.has('c-vlan') ? ['VLAN 20(10.30.20.0/24)도 같은 규칙으로 풀 "LAN20"을 만듭니다(게이트웨이 10.30.20.1, 제외 .1~.50).'] : [])],
    grade: c => [{ title: 'DHCP 풀', pts: 1, parts: [{ dev: 'R1', cmds: ['show running-config | section ip dhcp'], expect: ['ip dhcp excluded-address 10\\.30\\.10\\.1 10\\.30\\.10\\.50', 'ip dhcp pool LAN10', 'network 10\\.30\\.10\\.0 255\\.255\\.255\\.0', 'default-router 10\\.30\\.10\\.1', 'domain-name wsc2027\\.local', ...(c.has('c-vlan') ? ['ip dhcp pool LAN20'] : [])] }] }],
    ans: c => host('R1') + ios(`ip dhcp excluded-address 10.30.10.1 10.30.10.50\nip dhcp pool LAN10\n network 10.30.10.0 255.255.255.0\n default-router 10.30.10.1\n dns-server 211.100.31.1\n domain-name wsc2027.local\n lease 1${c.has('c-vlan') ? '\nip dhcp excluded-address 10.30.20.1 10.30.20.50\nip dhcp pool LAN20\n network 10.30.20.0 255.255.255.0\n default-router 10.30.20.1\n dns-server 211.100.31.1\n domain-name wsc2027.local\n lease 1' : ''}`) };

  T['c-ssh'] = { sec: 3, title: 'SSH 원격 관리', cat: 'SSH', lv: 'L1', min: 15, on: 'R1', needs: [],
    req: c => [`${c.routers.join(', ')}는 도메인 이름 "wsc2027.local", 사용자 admin(권한 15, 암호 Skill39**)으로 SSH 버전 2 접속을 허용합니다(RSA 2048, vty 0 4, 로컬 인증).`],
    grade: c => [{ title: 'SSH', pts: 1, parts: c.routers.slice(0, 2).map(d => ({ dev: d, cmds: ['show ip ssh', 'show running-config | section line vty 0 4'], expect: ['SSH Enabled - version 2\\.0', 'login local', 'transport input ssh'] })) }],
    ans: c => host(c.routers) + ios(`ip domain-name wsc2027.local\nusername admin privilege 15 secret ${PW}\ncrypto key generate rsa modulus 2048\nip ssh version 2\nline vty 0 4\n transport input ssh\n login local`) };

  T['c-etherchannel'] = { sec: 3, title: 'EtherChannel', cat: 'EtherChannel', lv: 'L2', min: 15, on: 'SW1', needs: ['SW1', 'SW2'],
    req: () => ['SW1과 SW2를 잇는 Gi0/1, Gi0/2 를 LACP(active) EtherChannel 1 로 묶고, Port-channel 1 은 802.1Q 트렁크로 구성합니다.'],
    grade: () => [{ title: 'EtherChannel', pts: 1, parts: [{ dev: 'SW1', cmds: ['show etherchannel summary | include Po1'], expect: ['Po1\\(SU\\)\\s+LACP\\s+Gi0/1\\(P\\)\\s+Gi0/2\\(P\\)'] }, { dev: 'SW2', cmds: ['show interfaces trunk | include Po1'], expect: ['^Po1\\s+on\\s+802\\.1q\\s+trunking'] }] }],
    ans: () => host(['SW1', 'SW2']) + ios('interface range GigabitEthernet0/1 - 2\n channel-group 1 mode active\n no shutdown\ninterface Port-channel1\n switchport trunk encapsulation dot1q\n switchport mode trunk') };

  T['c-stp'] = { sec: 3, title: 'STP', cat: 'STP', lv: 'L2', min: 10, on: 'SW1', needs: ['SW1', 'SW2'],
    req: c => [`SW1, SW2는 Rapid PVST+ 를 사용합니다. SW1은 VLAN 1${c.has('c-vlan') ? ', 10, 20' : ''}의 루트 브리지(우선순위 4096)입니다.`],
    grade: () => [{ title: 'Rapid PVST+ 루트', pts: 1, parts: [{ dev: 'SW1', cmds: ['show spanning-tree summary | include mode', 'show spanning-tree vlan 1 | include root'], expect: ['rapid-pvst', 'This bridge is the root'] }, { dev: 'SW2', cmds: ['show spanning-tree summary | include mode'], expect: ['rapid-pvst'] }] }],
    ans: c => host('SW1') + ios(`spanning-tree mode rapid-pvst\nspanning-tree vlan 1${c.has('c-vlan') ? ',10,20' : ''} priority 4096`) + '\n' + host('SW2') + ios('spanning-tree mode rapid-pvst') };

  // 표시 순서(과제지 요구사항 순서 = 의존 순서)
  const ORDER = ['l-dns', 'l-dhcp', 'l-ntp', 'l-nat', 'l-web', 'l-ssh', 'l-samba', 'l-nfs', 'l-backup', 'l-nft',
    'w-ad', 'w-dns', 'w-dhcp', 'w-join', 'w-gpo', 'w-share', 'w-fsrm', 'w-iis',
    'c-basic', 'c-vlan', 'c-etherchannel', 'c-stp', 'c-ospf', 'c-nat', 'c-acl', 'c-dhcp', 'c-ssh'];
  ORDER.forEach(id => { T[id].id = id; });
  const LAB = {
    1: { name: 'Linux 실습', lan: '10.10.10.0/24', ext: '211.100.10.0/24', maxSrv: 3 },
    2: { name: 'Windows 실습', lan: '10.20.10.0/24', maxSrv: 2 },
    3: { name: 'Cisco 실습', lan: '10.30.0.0/16' },
  };
  // 섹션 1 서비스 포트(호스트 방화벽 주제가 같은 서버의 다른 서비스를 막지 않도록)
  const PORTS = { 'l-dns': { tcp: [53], udp: [53] }, 'l-web': { tcp: [80, 443] }, 'l-ssh': { tcp: [2222] }, 'l-dhcp': { udp: [67] }, 'l-samba': { tcp: [139, 445] }, 'l-nfs': { tcp: [111, 2049], udp: [111] }, 'l-ntp': { udp: [123] } };

  // ───────────── 장비 배치 ─────────────
  function layout(sec, ids, vmCount) {
    const tps = ids.map(id => T[id]);
    const H = {}; // name → { role, ips[], dhcp, note, svc[] }
    const add = (n, o) => { H[n] = H[n] || Object.assign({ ips: [], svc: [], note: '' }, o); return H[n]; };
    const assign = {};
    const needs = new Set(tps.flatMap(t => t.needs || []));
    const srvTopics = tps.filter(t => t.on === 'srv');
    if (sec === 1) {
      const fixed = (needs.has('fw') ? 1 : 0) + (needs.has('cli') ? 1 : 0) + (needs.has('ext') ? 1 : 0);
      const want = srvTopics.length || needs.has('srv') ? 1 : 0;
      let k = vmCount ? Math.max(want, vmCount - fixed) : Math.min(2, Math.max(want, srvTopics.length));
      k = Math.min(LAB[1].maxSrv, k);
      if (needs.has('fw')) add('FW', { role: 'firewall', ips: ['10.10.10.1/24', '211.100.10.1/24'] });
      for (let i = 1; i <= k; i++) add('SRV' + i, { role: 'server', ips: [`10.10.10.${i * 10}/24`] });
      if (needs.has('cli')) add('CLI', ids.includes('l-dhcp') ? { role: 'client', dhcp: true } : { role: 'client', ips: ['10.10.10.100/24'] });
      if (needs.has('ext')) add('EXT', { role: 'server', ips: ['211.100.10.100/24'], note: '외부' });
      srvTopics.forEach((t, i) => { assign[t.id] = 'SRV' + ((i % k) + 1); });
      tps.filter(t => t.on === 'fw').forEach(t => { assign[t.id] = 'FW'; });
    } else if (sec === 2) {
      const cli = needs.has('cli') || ids.includes('w-join');
      const fixed = 1 + (cli ? 1 : 0);
      let k = vmCount ? Math.max(0, vmCount - fixed) : (srvTopics.length ? 1 : 0);
      k = Math.min(LAB[2].maxSrv, k);
      add('DC1', { role: 'server', ips: ['10.20.10.10/24'] });
      for (let i = 1; i <= k; i++) add('SRV' + i, { role: 'server', ips: [`10.20.10.${10 + i * 10}/24`] });
      if (cli) add('CLIENT', ids.includes('w-dhcp') ? { role: 'client', dhcp: true } : { role: 'client', ips: ['10.20.10.100/24'] });
      srvTopics.forEach((t, i) => { assign[t.id] = k ? 'SRV' + ((i % k) + 1) : 'DC1'; });
      tps.filter(t => t.on === 'dc').forEach(t => { assign[t.id] = 'DC1'; });
    } else {
      const devs = new Set(['R1', 'SW1', ...needs]); // R1 LAN(Gi0/1)이 up 이려면 SW1이 붙어 있어야 함
      if (devs.has('SW2')) devs.add('SW1');
      if (devs.has('ISP')) add('ISP', { role: 'isp', ips: ['211.100.30.1/30'], lo: ['Loopback0 211.100.31.1/32'] });
      add('R1', { role: 'router', ips: ['211.100.30.2/30', '10.30.12.1/30', ...(ids.includes('c-vlan') ? ['10.30.10.1/24', '10.30.20.1/24'] : ['10.30.10.1/24'])], lo: ['Loopback0 1.1.1.1/32'] });
      if (!devs.has('ISP')) H.R1.ips = H.R1.ips.filter(x => !x.startsWith('211.'));
      if (!devs.has('R2')) H.R1.ips = H.R1.ips.filter(x => !x.startsWith('10.30.12.'));
      if (devs.has('R2')) add('R2', { role: 'router', ips: ['10.30.12.2/30'], lo: ['Loopback0 2.2.2.2/32', 'Loopback1 10.30.40.1/24'] });
      if (devs.has('SW1')) add('SW1', { role: 'switch', l2: true, uplink: ['R1'] });
      if (devs.has('SW2')) add('SW2', { role: 'switch', l2: true, uplink: ['SW1'] });
      tps.forEach(t => { assign[t.id] = t.on; });
    }
    for (const t of tps) { const h = H[assign[t.id]]; if (h && !h.svc.includes(t.cat)) h.svc.push(t.cat); }
    return { H, assign };
  }

  // 의존 주제 포함 + 섹션 순서 정렬
  function resolve(sec, ids) {
    const set = new Set(ids.filter(id => T[id] && T[id].sec === sec));
    let grew = true; while (grew) { grew = false; for (const id of [...set]) for (const d of T[id].deps || []) if (!set.has(d)) { set.add(d); grew = true; } }
    if (sec === 3 && set.size) set.add('c-basic'); // 3과제는 기본 보안을 늘 앞에(채점 접속 확인 겸)
    return ORDER.filter(id => set.has(id));
  }

  const KOR = '가나다라마바사아자차카타파하'.split('');
  const ipOf = h => h && h.ips[0] ? h.ips[0].split('/')[0] : '';
  const netOf = x => { const [ip, l] = x.split('/'); const len = +l; const n = ip.split('.').reduce((a, o) => a * 256 + +o, 0); const sz = 2 ** (32 - len); const b = Math.floor(n / sz) * sz; return [24, 16, 8, 0].map(s => Math.floor(b / 2 ** s) % 256).join('.') + '/' + len; };
  const hm = m => m >= 60 ? `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}` : `${m}분`;

  // ───────────── 실습 패키지 ─────────────
  // opts: { section, topics: [id…], vmCount }
  function build(opts) {
    const sec = +opts.section;
    const ids = resolve(sec, opts.topics || []);
    if (!ids.length) throw new Error('실습 주제를 하나 이상 고르세요');
    const { H, assign } = layout(sec, ids, +opts.vmCount || 0);
    const has = id => ids.includes(id);
    const names = Object.keys(H);
    // 주제별 문맥
    const ctx = t => {
      const S = assign[t.id], I = ipOf(H[S]);
      const c = { sec, has, H, S, I, CLI: sec === 1 ? 'CLI' : 'CLIENT', FW: !!H.FW, gw: H.FW ? '10.10.10.1' : '' };
      if (sec === 1) {
        c.webIp = has('l-web') ? ipOf(H[assign['l-web']]) : I;
        c.dnsIp = has('l-dns') ? ipOf(H[assign['l-dns']]) : ipOf(H.SRV1) || '10.10.10.10';
        c.lanHosts = names.filter(n => H[n].ips.some(x => x.startsWith('10.10.10.'))).map(n => ({ n, ip: H[n].ips.find(x => x.startsWith('10.10.10.')).split('/')[0] }));
        c.natS = 'SRV1'; c.natI = ipOf(H.SRV1); c.natPort = assign['l-ssh'] === 'SRV1' ? 2222 : 22;
        const p = { tcp: [assign['l-ssh'] === S ? 2222 : 22], udp: [] };
        for (const [id, v] of Object.entries(PORTS)) if (has(id) && assign[id] === S && id !== 'l-ssh') { p.tcp.push(...(v.tcp || [])); p.udp.push(...(v.udp || [])); }
        if (has('l-nat') && S === 'SRV1' && !p.tcp.includes(c.natPort)) p.tcp.push(c.natPort);
        p.tcp = [...new Set(p.tcp)].sort((a, b) => a - b); p.udp = [...new Set(p.udp)].sort((a, b) => a - b);
        c.ports = p; c.portText = [...p.tcp.map(x => `TCP ${x}`), ...p.udp.map(x => `UDP ${x}`)].join(', ');
      } else if (sec === 2) {
        c.webIp = has('w-iis') ? ipOf(H[assign['w-iis']]) : ipOf(H.SRV1) || '10.20.10.10';
        c.srvs = names.filter(n => /^SRV\d/.test(n)).map(n => ({ n, ip: ipOf(H[n]) }));
        c.members = names.filter(n => n !== 'DC1');
      } else {
        c.devs = names; c.routers = names.filter(n => /^R\d/.test(n));
      }
      return c;
    };
    const items = []; // 채점 항목
    const reqBlocks = [], ansParts = [];
    ids.forEach((id, k) => {
      const t = T[id], c = ctx(t);
      const g = t.grade(c).filter(x => x.parts.length);
      const nos = g.map(x => { items.push(Object.assign({ topic: id, tTitle: t.title }, x)); return items.length; });
      reqBlocks.push({ key: KOR[k], t, lines: t.req(c), host: assign[id] });
      const body = t.ans(c).trim(), chk = nos.map(n => ({ no: n, title: items[n - 1].title, parts: items[n - 1].parts }));
      ansParts.push(`## ${KOR[k]}. ${t.title}  ${nos.map(n => `[${n}]`).join(' ')}\n\n${body}\n\n${CH.notes(body, chk).join('\n')}`);
    });
    const total = items.reduce((a, x) => a + x.pts, 0);
    const minutes = ids.reduce((a, id) => a + T[id].min, 0);
    const time = hm(Math.ceil(minutes / 30) * 30);
    const lv = { L1: 0, L2: 0, L3: 0 }; ids.forEach(id => lv[T[id].lv]++);

    // ── 토폴로지(구성도·구성표) — package-core의 기출풍 그림 그대로 ──
    const segs = new Map();
    const seg = net => { if (!segs.has(net)) { const [a, b] = net.split('.').map(Number); segs.set(net, { net, pub: !(a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)), members: [] }); } return segs.get(net); };
    const topo = { hosts: [], segs: [], backbone: null, links: [] };
    for (const n of names) {
      const h = H[n];
      const th = { name: n, role: h.role, l2: !!h.l2, via: '', uplink: h.uplink || [], mgmtIfs: [], ip6: [], dhcp: !!h.dhcp, ifs: [] };
      for (const x of h.ips) { const net = netOf(x); seg(net).members.push(n); th.ifs.push({ ip: x.split('/')[0], len: +x.split('/')[1], net }); }
      if (h.dhcp) { const net = sec === 1 ? LAB[1].lan : LAB[2].lan; seg(net).members.push(n); th.ifs.push({ ip: 'DHCP', len: 24, net }); }
      if (h.l2) topo.links.push(...h.uplink.map(u => [n, u]));
      topo.hosts.push(th);
    }
    topo.segs = [...segs.values()];
    const svg = D.topoSvg(topo);
    const services = Object.fromEntries(names.map(n => [n, H[n].svc]));
    const sysTbl = D.systemTable(topo, services);
    // 구성표 Note: 3과제 루프백·연결, 1과제 외부 호스트
    sysTbl.rows.forEach(r => { const c0 = r[0]; if (!c0) return; const h = H[c0.t]; if (!h) return; const nt = r[r.length - 1]; if (!nt) return;
      const extra = [...(h.lo || []), h.note || ''].filter(Boolean).join('\n'); if (extra) nt.t = [nt.t, extra].filter(Boolean).join('\n'); });

    // ── 과제지 ──
    const B = [];
    B.push({ title: `2027 WSC 학습용 실습 과제 — ${LAB[sec].name}` }, { cover: sec, time });
    B.push({ h2: '1. 과제 소개' }, { h3: '가. 과제 개요' });
    B.push({ p: `학습용 실습 과제입니다. ${eul(ids.map(id => T[id].title).join(', '))} 구성합니다. 예상 소요 ${hm(minutes)}, 배점 ${total}점.`, lv: 0, mk: '', cont: true });
    B.push({ h3: '나. 소프트웨어 요구사항' }, ...D.SW[sec].map((s, i) => ({ p: `${i + 1}) ${s}`, lv: 0, mk: `${i + 1})` })));
    const notes = [...D.NOTICE[sec], '시스템 구축 진행 시 암호가 필요할 경우 "Skill39**"을 기본값으로 사용합니다.',
      ...(sec === 1 ? ['패키지는 설치 DVD(/media/cdrom)를 저장소로 사용합니다.'] : []),
      ...(sec === 2 ? ['모든 Windows 장비의 방화벽은 인바운드 허용 규칙 "pass"로 열고 IPv6는 사용하지 않습니다.'] : []),
      ...(sec === 3 ? ['인터페이스 주소는 부록 구성표대로 미리 설정되어 있습니다(지급 토폴로지).'] : []),
      '특별하게 지정되지 않은 옵션 또는 설정은 시스템이 추천하는 기본값을 사용합니다.'];
    B.push({ h3: '다. 주의 사항' }, ...notes.map((s, i) => ({ p: `${i + 1}) ${s}`, lv: 0, mk: `${i + 1})` })));
    B.push({ pb: 1 }, { h2: '2. 과제 요구사항' });
    for (const r of reqBlocks) {
      B.push({ h3: `${r.key}. ${r.t.title}`, lv: 0 });
      r.lines.forEach((l, i) => B.push({ p: `${i + 1}) ${l}`, lv: 0, mk: `${i + 1})` }));
    }
    B.push({ pb: 1 }, { h2: '3. 부록' }, { h3: '가. 네트워크 구성도' }, { raw: `<div class="topo">${svg}</div>` });
    B.push({ h3: '나. 시스템 구성표' }, { tbl: sysTbl, lv: 0, mk: '' });

    // ── 채점기준표 ──
    const S = [];
    S.push({ title: `2027 WSC 학습용 실습 과제 채점기준표 — ${LAB[sec].name}` }, { cover: sec, time }, { h2: '1. 배점 항목' });
    let rows = ''; const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    ids.forEach((id, k) => {
      const its = items.map((x, i) => [x, i + 1]).filter(([x]) => x.topic === id);
      its.forEach(([x, no], j) => { rows += '<tr>' + (j === 0 ? `<td rowspan="${its.length}" class="c">${k + 1}</td><td rowspan="${its.length}" class="c">${esc(T[id].title)}</td>` : '') + `<td class="c">${no}</td><td>${esc(x.title)}</td><td class="c">${x.pts.toFixed(2)}</td></tr>`; });
    });
    rows += `<tr><td colspan="4" class="c">합계</td><td class="c">${total.toFixed(2)}</td></tr>`;
    S.push({ score: `<table class="q score"><tr><th>번호</th><th>제목</th><th>채점<br>번호</th><th>내용</th><th style="width:10%">배점</th></tr>${rows}</table>` }, { pb: 1 });
    const human = re => re.replace(/^\^|\$$/g, '').replace(/\\s\*|\\s\+/g, ' ').replace(/\\d\+|\\d/g, 'N').replace(/\\S\+/g, '…').replace(/\[1-9\]\\d\*/g, 'N').replace(/\\(.)/g, '$1').replace(/\(\?:?([^)]*)\)/g, '$1');
    const grade = [{ no: '주의사항', body: D.GRADE_NOTICE.flatMap((n, i) => [...(i ? [{ t: '' }] : []), ...n.split('\n').map(t => ({ t }))]) }];
    items.forEach((x, i) => {
      const body = [];
      for (const p of x.parts) { body.push({ dev: p.dev }); p.cmds.forEach(cm => body.push({ t: cm, cmd: true })); body.push({ t: '→ 출력에 다음이 있어야 함: ' + p.expect.map(human).join(' / ') }); }
      grade.push({ no: String(i + 1), body });
    });
    S.push({ grade });

    // ── 채점스크립트 ──
    const L = [`# 2027 WSC 학습용 실습 — ${LAB[sec].name} 채점 스크립트 (${ids.join(', ')})`, '# 장비는 각 번호의 "# 장비:"/"## 장비" 줄, "# 기대:" = 출력에 있어야 할 내용(정규식, 자동 판정)', ''];
    items.forEach((x, i) => {
      L.push(`# ${i + 1}번`, `# 배점: ${x.pts}`);
      const multi = x.parts.length > 1;
      for (const p of x.parts) {
        L.push(multi ? `## ${p.dev}` : `# 장비: ${p.dev}`);
        if (p.time) L.push(`# 시간: ${p.time}`);
        p.expect.forEach(e => L.push(`# 기대: ${e}`));
        p.cmds.forEach(cm => L.push(cm));
      }
      L.push('');
    });

    // ── 모범답안 ──
    const A = [`# 모범답안 — 학습용 실습 (${LAB[sec].name})`, '', '> 위에서부터 차례로 따라 합니다. 장비 이름(SRV1, CLI …) 아래의 명령은 그 장비에서 치고, 파일 경로 아래의 상자는 그 파일에 적을 내용입니다. 절마다 끝에 확인 방법과 쓴 명령의 역할이 있습니다.', ''];
    const linux = names.filter(n => !H[n].l2 && sec === 1), win = names.filter(n => sec === 2);
    if (sec === 1) A.push('## 0. 기본 구성', '', host(linux) + sh(`mkdir -p /media/cdrom
sed -i '\\#^/dev/sr0#d' /etc/fstab
echo '/dev/sr0 /media/cdrom iso9660 ro,nofail 0 0' >> /etc/fstab
mountpoint -q /media/cdrom || mount /media/cdrom
apt-get -o Acquire::cdrom::AutoDetect=false update || true
${apt('openssh-server curl bind9-dnsutils')}`), '');
    if (sec === 2) A.push('## 0. 기본 구성', '', host(win) + gui(['방화벽 → 인바운드 규칙 → 새 규칙 → 사용자 지정 → 모든 프로그램·프로토콜 → 허용 → 이름 pass', '어댑터 속성 → TCP/IPv6 체크 해제', has('w-ad') || has('w-dns') ? '어댑터 IPv4 속성 → 기본 DNS 서버 10.20.10.10 (DC1은 127.0.0.1 대신 자기 주소)' : '전원 옵션 → 디스플레이 끄기 "안 함"'])
      + ps(`powercfg /x monitor-timeout-ac 0
powercfg /x standby-timeout-ac 0
if (-not (Get-NetFirewallRule -DisplayName pass -ErrorAction Ignore)) { New-NetFirewallRule -DisplayName pass -Direction Inbound -Action Allow | Out-Null }
Disable-NetAdapterBinding -Name "*" -ComponentID ms_tcpip6
${has('w-ad') || has('w-dns') ? 'Get-NetAdapter | Where-Object Status -eq Up | Set-DnsClientServerAddress -ServerAddresses 10.20.10.10' : ''}`), '');
    if (sec === 3) {
      A.push('## 0. 기본 구성 (지급 토폴로지의 인터페이스 주소)', '');
      for (const n of names) {
        const h = H[n]; const cfg = [`no ip domain-lookup`];
        if (n === 'ISP') cfg.push('interface GigabitEthernet0/0\n ip address 211.100.30.1 255.255.255.252\n no shutdown', 'interface Loopback0\n ip address 211.100.31.1 255.255.255.255', 'ip route 211.100.32.0 255.255.255.248 211.100.30.2');
        if (n === 'R1') {
          cfg.push('interface Loopback0\n ip address 1.1.1.1 255.255.255.255');
          if (H.ISP) cfg.push('interface GigabitEthernet0/0\n ip address 211.100.30.2 255.255.255.252\n no shutdown');
          cfg.push(has('c-vlan') ? 'interface GigabitEthernet0/1\n no shutdown' : 'interface GigabitEthernet0/1\n ip address 10.30.10.1 255.255.255.0\n no shutdown');
          if (H.R2) cfg.push('interface GigabitEthernet0/2\n ip address 10.30.12.1 255.255.255.252\n no shutdown');
        }
        if (n === 'R2') cfg.push('interface Loopback0\n ip address 2.2.2.2 255.255.255.255', 'interface Loopback1\n ip address 10.30.40.1 255.255.255.0', 'interface GigabitEthernet0/0\n ip address 10.30.12.2 255.255.255.252\n no shutdown');
        if (h.l2) cfg.push('interface range GigabitEthernet0/0 - 3\n no shutdown');
        A.push(host(n) + ios(cfg.join('\n')), '');
      }
    }
    A.push(...ansParts);

    // ── 3과제 CML 토폴로지 yaml ──
    const yaml = sec === 3 ? cmlYaml(names, H, `2027 WSC 학습용 실습 (${ids.join(', ')})`) : '';
    // 토폴로지.json (풀이 랩 plan.js가 DHCP 장비 구간을 찾는 데 씀)
    const topoJson = JSON.stringify({ hosts: topo.hosts.map(h => ({ name: h.name, role: h.role, dhcp: h.dhcp, via: '', l2: h.l2, ifs: h.ifs })), segs: topo.segs.map(s => ({ net: s.net, members: s.members, backbone: false })), backbone: null }, null, 1);
    const slug = 'P-' + (ids.length > 1 ? ids.filter(id => id !== 'c-basic') : ids).map(id => id.replace(/^[lwc]-/, '')).join('-') + (opts.vmCount ? `-v${opts.vmCount}` : '');
    const vms = sec === 3 ? 0 : names.length;
    const mem = sec === 1 ? names.length * 2 : names.reduce((a, n) => a + (n === 'CLIENT' ? 4 : 2), 0);
    const src = [`# 출처 — 학습용 실습 (${LAB[sec].name})`, '', '- 기출을 섞지 않은 학습용 실습 과제(tools/practice-core.js에서 생성). 요구사항·채점·모범답안은 직접 작성한 것',
      `- 주제: ${ids.map(id => `${id} ${T[id].title}(${T[id].lv}, ${T[id].min}분)`).join(', ')}`,
      `- 장비: ${names.join(', ')}${sec !== 3 ? ` (VM ${vms}대, 메모리 약 ${mem}GB${opts.vmCount ? `, 요청 ${opts.vmCount}대` : ''})` : ' (CML 노드)'}`,
      `- 주소: 고정 대역 ${sec === 1 ? '10.10.10.0/24, 외부 211.100.10.0/24' : sec === 2 ? '10.20.10.0/24' : '10.30.x.x, ISP 211.100.30.0/30 · 211.100.31.1(인터넷) · 211.100.32.0/29(정적 NAT)'}`,
      `- 서비스 배치: ${ids.map(id => `${T[id].title} → ${assign[id]}`).join(', ')}`,
      `- 난이도 L1 ${lv.L1} · L2 ${lv.L2} · L3 ${lv.L3}, 예상 소요 ${hm(minutes)}, 배점 ${total}점`];
    const names2 = ids.filter(id => ids.length < 2 || id !== 'c-basic').map(id => T[id].title);
    const title = `실습 ${sec}과제 — ${names2.slice(0, 3).join(', ')}${names2.length > 3 ? ` 외 ${names2.length - 3}개` : ''}`;
    return {
      section: sec, topics: ids, slug, title, hosts: names, assign, total, minutes, time, vms, items: items.map(x => ({ title: x.title, pts: x.pts, cat: T[x.topic].cat })),
      taskMd: D.toMd(B), gradeMd: D.toMd(S), scriptTxt: L.join('\n'), answerMd: A.join('\n'), sourceMd: src.join('\n'), svg, yaml, topoJson,
      taskHtml: D.page('과제지_' + title, D.toHtml(B)), gradeHtml: D.page('채점기준표_' + title, D.toHtml(S)),
    };
  }

  // CML 내보내기 형식 yaml (tasks/3과제/T-3/토폴로지.yaml과 같은 꼴)
  function cmlYaml(names, H, title) {
    const nodes = names.map((n, i) => ({ n, id: `n${i}`, def: H[n].l2 ? 'iosvl2' : 'iosv', x: { ISP: 0, R1: 0, R2: 320, SW1: 0, SW2: 320 }[n] || 0, y: { ISP: -240, R1: 0, R2: 0, SW1: 240, SW2: 240 }[n] || 0 }));
    const ifl = def => def === 'iosvl2' ? Array.from({ length: 16 }, (_, s) => `GigabitEthernet${Math.floor(s / 4)}/${s % 4}`) : Array.from({ length: 16 }, (_, s) => `GigabitEthernet0/${s}`);
    const idOf = (n, lbl) => { const nd = nodes.find(x => x.n === n); return [nd.id, 'i' + (ifl(nd.def).indexOf(lbl) + 1)]; };
    const L = [];
    const link = (a, ai, b, bi) => { if (!H[a] || !H[b]) return; const [n1, i1] = idOf(a, ai), [n2, i2] = idOf(b, bi); L.push({ n1, i1, n2, i2, label: `${a}-${ai}<->${b}-${bi}` }); };
    link('ISP', 'GigabitEthernet0/0', 'R1', 'GigabitEthernet0/0');
    link('R1', 'GigabitEthernet0/1', 'SW1', 'GigabitEthernet0/0');
    link('R1', 'GigabitEthernet0/2', 'R2', 'GigabitEthernet0/0');
    link('SW1', 'GigabitEthernet0/1', 'SW2', 'GigabitEthernet0/1');
    link('SW1', 'GigabitEthernet0/2', 'SW2', 'GigabitEthernet0/2');
    const o = ['annotations: []', 'nodes:'];
    for (const nd of nodes) {
      o.push('  - boot_disk_size: null', '    configuration: |-', `      hostname ${nd.n}`, '    cpu_limit: null', '    cpus: null', '    data_volume: null', '    hide_links: false', `    id: ${nd.id}`, '    image_definition: null', `    label: ${nd.n}`, `    node_definition: ${nd.def}`, '    ram: null', '    tags: []', `    x: ${nd.x}`, `    y: ${nd.y}`, '    interfaces:', '      - id: i0', '        label: Loopback0', '        type: loopback');
      ifl(nd.def).forEach((l, s) => o.push(`      - id: i${s + 1}`, `        label: ${l}`, `        slot: ${s}`, '        type: physical'));
    }
    o.push('links:');
    L.forEach((l, k) => o.push(`  - id: l${k}`, `    n1: ${l.n1}`, `    n2: ${l.n2}`, `    i1: ${l.i1}`, `    i2: ${l.i2}`, '    conditioning: {}', `    label: "${l.label}"`));
    o.push('lab:', "  description: ''", "  notes: ''", `  title: "${title}"`, '  version: 0.2.1', '');
    return o.join('\n');
  }

  // 화면용 주제 목록
  const list = sec => ORDER.filter(id => T[id].sec === +sec).map(id => ({ id, title: T[id].title, cat: T[id].cat, lv: T[id].lv, min: T[id].min, deps: T[id].deps || [], needs: T[id].needs || [] }));
  return { build, list, LAB, T };
});
