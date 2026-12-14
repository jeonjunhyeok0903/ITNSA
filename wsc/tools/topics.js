#!/usr/bin/env node
// 기출 과제지에서 기술 키워드를 탐지해 "연도 × 기술" 출제 매트릭스를 만든다.
// 사용법: node tools/topics.js            → analysis/topic_matrix.md + data/topic_matrix.json 생성
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const cat = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/catalog.json'), 'utf8'));

// 섹션별 기술 사전: [표시명, 정규식]
const DICT = {
  1: [
    ['네트워크/라우팅(ip_forward)', /ip_forward|포워딩|라우팅/i],
    ['iptables', /iptables/i], ['nftables', /nftables|\bnft\b/i], ['NAT/포트포워딩', /\bNAT\b|NAPT|masquerade|DNAT|SNAT|포트 ?포워딩/i],
    ['IPv6', /IPv6|dual stack/i], ['DHCP', /DHCP/i], ['DNS(BIND)', /\bDNS\b|bind9?/i], ['DNSSEC', /DNSSEC/i], ['NTP/chrony', /\bNTP\b|chrony/i],
    ['CA(OpenSSL)', /인증 ?기관|\bCA\b|openssl/i], ['SSH CA/키 인증', /ssh-keygen|SSH ?CA|공개키|개인키|키 기반/i],
    ['LDAP', /LDAP/i], ['Kerberos', /kerberos/i], ['Samba', /samba|smb/i], ['NFS', /\bNFS\b/i], ['RAID', /RAID|mdadm/i], ['LVM', /\bLVM\b|logical volume/i], ['iSCSI', /iSCSI/i],
    ['Mail(Postfix)', /postfix/i], ['Dovecot(IMAP)', /dovecot|IMAP/i], ['Webmail(Roundcube)', /roundcube|webmail/i],
    ['Apache', /apache/i], ['Nginx', /nginx/i], ['HAProxy', /haproxy/i], ['Keepalived(VRRP)', /keepalived|VRRP/i], ['Squid/프록시', /squid|투명 프록시|forward proxy/i],
    ['OpenVPN', /openvpn/i], ['WireGuard', /wireguard/i], ['IPsec(strongSwan)', /ipsec|strongswan|libreswan/i],
    ['Docker', /docker|컨테이너/i], ['Kubernetes', /kubernetes|kubeadm|k8s/i], ['KVM/QEMU', /KVM|qemu|libvirt/i],
    ['Ansible', /ansible/i], ['Git/Gitea', /\bgit\b|gitea|gitlab/i], ['CI/CD(Jenkins 등)', /CI\/CD|jenkins|drone/i],
    ['MySQL/MariaDB', /mysql|mariadb/i], ['PostgreSQL', /postgres/i], ['InfluxDB', /influx/i],
    ['Prometheus', /prometheus/i], ['Grafana', /grafana/i], ['Zabbix', /zabbix/i], ['Icinga/Nagios', /icinga|nagios/i],
    ['Syslog/rsyslog', /syslog/i], ['백업(rsync/borg 등)', /rsync|백업|backup|borg/i], ['FTP', /\bFTP|vsftpd|proftpd/i],
    ['Cockpit', /cockpit/i], ['Fail2ban', /fail2ban/i], ['systemd 서비스/타이머', /systemd|timer/i], ['cron', /cron/i], ['PAM/로그인 정책', /\bPAM\b|motd|issue/i],
  ],
  2: [
    ['AD DS', /Active Directory|AD DS|도메인 컨트롤러|\bDC\b/i], ['RODC', /RODC|읽기 전용 도메인/i], ['AD 트러스트/포리스트', /trust|트러스트|신뢰 관계|forest|포리스트/i], ['AD 사이트', /사이트 및 서비스|AD ?site/i],
    ['DNS', /\bDNS\b/i], ['DHCP', /DHCP/i], ['DHCP Failover', /failover|장애 조치/i], ['IPAM', /IPAM/i],
    ['AD CS(인증서)', /AD ?CS|인증 ?기관|certificate|인증서/i], ['GPO', /GPO|그룹 정책|Group Policy/i], ['LAPS', /LAPS/i],
    ['파일 서버/공유', /파일 서버|공유 폴더|SMB|file share/i], ['FSRM(할당량/차단)', /FSRM|할당량|quota|파일 차단|file screen/i], ['DFS', /\bDFS/i], ['Storage Spaces/RAID', /storage space|저장소 공간|RAID|미러/i], ['iSCSI', /iSCSI/i], ['Dedup', /중복 제거|dedup/i],
    ['IIS', /IIS/i], ['ARR/URL Rewrite', /ARR|Application Request Routing|URL ?Rewrite|requestRouter|rewrite_amd64/i], ['NLB', /\bNLB\b|부하 분산/i], ['Failover Cluster', /cluster|클러스터/i],
    ['RDS', /RDS|원격 데스크톱|Remote Desktop/i], ['RRAS/VPN', /RRAS|VPN|라우팅 및 원격/i], ['NPS/RADIUS', /NPS|RADIUS/i], ['Always On VPN', /Always ?On/i], ['DirectAccess', /DirectAccess/i],
    ['Hyper-V', /Hyper-V/i], ['WSUS', /WSUS/i], ['WDS', /\bWDS\b|배포 서비스/i], ['Print Server', /프린터|print/i], ['Windows Backup', /Windows Server Backup|wbadmin|백업/i], ['BitLocker', /bitlocker/i],
    ['PowerShell 스크립트', /powershell|\.ps1/i], ['Ansible(Windows)', /ansible/i], ['OpenSSH', /openssh|\bSSH\b/i], ['Linux 연동', /linux|debian/i], ['방화벽(Windows Firewall)', /방화벽|firewall/i], ['NTP/W32Time', /\bNTP\b|w32tm|시간 동기/i], ['FTP', /\bFTP/i], ['SMTP/메일', /SMTP|메일/i], ['사용자 대량생성(CSV)', /csv|bulk/i], ['Sysprep/템플릿', /sysprep/i], ['Windows Admin Center', /Admin Center|WAC/i], ['Web Application Proxy/ADFS', /ADFS|Web Application Proxy/i],
  ],
  3: [
    ['VLAN/Trunk', /VLAN|trunk/i], ['VTP', /\bVTP/i], ['STP(RSTP/MST)', /spanning|STP|MST|RSTP|PVST/i], ['EtherChannel(LACP/PAgP)', /etherchannel|LACP|PAgP|port-channel/i],
    ['HSRP', /HSRP/i], ['VRRP', /VRRP/i], ['GLBP', /GLBP/i], ['RIP', /\bRIP/i], ['EIGRP', /EIGRP/i], ['OSPFv2', /OSPF(?!v3)/i], ['OSPFv3', /OSPFv3/i], ['BGP', /\bBGP/i], ['IS-IS', /IS-IS|isis/i],
    ['재분배', /redistribut|재분배/i], ['경로 필터/Route-map', /route-map|prefix-list|distribute-list|경로 필터/i], ['PBR', /\bPBR\b|policy.?based|정책 기반 라우팅/i],
    ['IPv6', /IPv6/i], ['DHCP/DHCPv6', /DHCP/i], ['NAT/PAT', /\bNAT\b|\bPAT\b|overload/i], ['ACL', /\bACL|access-list|액세스 리스트/i],
    ['GRE', /\bGRE\b/i], ['IPsec/VTI', /IPsec|crypto|VTI/i], ['DMVPN', /DMVPN|NHRP|mGRE/i], ['MPLS/L3VPN', /MPLS|\bLDP\b/i], ['VRF', /\bVRF/i], ['PPP/CHAP/PAP', /\bPPP|CHAP|PAP/i], ['PPPoE', /PPPoE/i], ['Frame-Relay', /frame.?relay/i],
    ['QoS', /QoS|policy-map|class-map/i], ['SNMP', /SNMP/i], ['Syslog', /syslog|logging/i], ['NTP', /\bNTP/i], ['AAA/RADIUS/TACACS', /AAA|RADIUS|TACACS/i], ['802.1X', /802\.1X|dot1x/i],
    ['포트 보안', /port.?security|포트 ?보안/i], ['DHCP Snooping/DAI', /snooping|ARP inspection|DAI/i], ['SSH/관리 접근', /\bSSH/i], ['NetFlow', /netflow/i], ['IP SLA/Tracking', /IP ?SLA|track/i], ['EEM', /\bEEM\b|event manager/i],
    ['ZBF(Zone-Based FW)', /zone-based|zone-pair|ZBF/i], ['ASA', /\bASA\b/i], ['Wireless(WLC/AP)', /WLC|wireless|무선|SSID/i], ['서버 연동(Linux/Windows)', /linux|windows|debian|zabbix|서버/i], ['CML/가상 토폴로지', /CML|yaml|topology/i], ['NAT64/IPv6 전환(6to4·6over4)', /NAT64|6over4|6to4|ISATAP/i], ['Anycast', /anycast/i], ['AnyConnect/SSL VPN', /anyconnect|SSL ?VPN/i], ['장비 백업/자동화(archive·TFTP·Ansible)', /archive|TFTP|ansible|자동화/i], ['배너/기본 구성', /banner|배너/i], ['VoIP(CME)', /VoIP|telephony|ephone|CME|CIPC/i], ['Storm-control', /storm.?control/i],
  ],
};
DICT[4] = DICT[3].concat([
  ['트러블슈팅(장애 해결)', /트러블|troubleshoot|장애|오류를 찾아|잘못 구성/i], ['Packet Tracer 활동(PKA)', /\.pka|activity|완성도|completion/i],
  ['IoT/Home Gateway', /IoT|home gateway|홈 게이트웨이/i], ['서버 서비스(PT: DNS/HTTP/Email/FTP)', /HTTP|e-?mail|FTP|DNS/i], ['패스워드 복구/보안 설정', /password recovery|패스워드 복구|enable secret|service password/i],
]);

// keepRed: 적색이 정정·강조인 과제(2018)는 적색 포함 원문(.full.txt)을 읽는다
function txt(rel, keepRed) {
  if (!rel) return '';
  const full = path.join(ROOT, 'corpus', rel + '.full.txt');
  const p = keepRed && fs.existsSync(full) ? full : path.join(ROOT, 'corpus', rel + '.txt');
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
}

const result = {};
for (const sec of ['1', '2', '3', '4']) {
  const tasks = cat.tasks.filter(t => String(t.section) === sec);
  const rows = DICT[sec].map(([name, re]) => {
    const marks = tasks.map(t => {
      const body = [t.task, ...(t.variants || [])].map(f => txt(f, t.keepRed)).join('\n');
      const n = (body.match(new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g')) || []).length;
      return n;
    });
    return { name, marks };
  });
  result[sec] = { tasks: tasks.map(t => t.id), rows };
}
fs.mkdirSync(path.join(ROOT, 'analysis'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'data/topic_matrix.json'), JSON.stringify(result, null, 2), 'utf8');

const YRS = cat.tasks.map(t => t.year);
let md = `# 기출 출제 기술 매트릭스 (${Math.min(...YRS)}~${Math.max(...YRS)})\n\n`;
md += '> `node tools/topics.js` 로 자동 생성. 숫자 = 과제지 본문에서 키워드가 언급된 횟수(0이면 미출제 추정).\n';
md += '> 키워드 매칭이므로 오탐/미탐 가능 — 최종 판단은 섹션별 분석 문서(analysis/section-N.md) 참고.\n\n';
for (const sec of ['1', '2', '3', '4']) {
  const r = result[sec];
  md += `## ${sec}과제 — ${cat.sections[sec].name}\n\n`;
  md += '| 기술 | ' + r.tasks.map(id => id.slice(0, 4)).join(' | ') + ' | 출제 연수 |\n';
  md += '|---|' + r.tasks.map(() => ':-:').join('|') + '|:-:|\n';
  const sorted = [...r.rows].sort((a, b) => b.marks.filter(Boolean).length - a.marks.filter(Boolean).length);
  for (const row of sorted) {
    const years = row.marks.filter(Boolean).length;
    if (!years) continue;
    md += `| ${row.name} | ` + row.marks.map(n => n ? (n >= 5 ? '●' : '○') : '·').join(' | ') + ` | ${years} |\n`;
  }
  const never = r.rows.filter(x => !x.marks.some(Boolean)).map(x => x.name);
  if (never.length) md += `\n**미출제(후보 신기술)**: ${never.join(', ')}\n`;
  md += '\n● = 5회 이상 언급(핵심 항목) · ○ = 1~4회 언급 · · = 없음\n\n';
}
fs.writeFileSync(path.join(ROOT, 'analysis/topic_matrix.md'), md, 'utf8');
console.log(md);
