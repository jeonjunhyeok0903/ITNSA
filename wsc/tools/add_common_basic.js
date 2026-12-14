// 기출 솔루션 기본 설정 장에 "공통 기본 설정" 블록 넣기 (사용자 노션 예시 자료의 Basic Config 방식)
// node tools/add_common_basic.js   (이미 "### 공통 기본 설정"이 있는 장은 건너뜀)
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..', '기출솔루션');

const LINUX = `### 공통 기본 설정 — 모든 Linux 호스트 (먼저 한 번)
- 패키지 설치
\`\`\`bash
apt install vim ssh net-tools open-vm-tools curl dnsutils tcpdump psmisc nmap rsyslog -y
//GUI 클라이언트는 open-vm-tools-desktop 도 같이
\`\`\`
- vim · SSH 기본 설정
\`\`\`bash
echo "set si ic nu" >> /etc/vim/vimrc
echo "permitrootlogin yes" >> /etc/ssh/sshd_config
systemctl restart ssh
\`\`\`
- 라우팅하는 호스트(라우터·방화벽 역할)
\`\`\`bash
echo "net.ipv4.ip_forward=1" >> /etc/sysctl.d/sysctl.conf
sysctl --system
\`\`\`
// \`set si ic nu\` = smartindent · ignorecase · number(줄 번호). 과제에서 root SSH 로그인 제한을 요구하면 permitrootlogin 줄은 넣지 않는다(sshd는 처음 나온 값을 쓴다).
`;

const WINDOWS = `### 공통 기본 설정 — 모든 Windows 호스트 (먼저 한 번)
\`GUI\`
1. 전원: 설정 → 시스템 → 전원 → 화면 끄기·절전 "안 함" (Server: 제어판 → 전원 옵션 → 디스플레이 끄기 "안 함")
2. 방화벽: 고급 보안이 포함된 Windows Defender 방화벽 → 인바운드 규칙 → 새 규칙 → 사용자 지정 → 모든 프로그램 · 모든 프로토콜 → 연결 허용 → 이름 \`pass\`
3. IPv6 끄기(과제가 IPv6를 안 쓸 때): 어댑터 속성 → "인터넷 프로토콜 버전 6(TCP/IPv6)" 체크 해제
4. 이름: 서버 관리자 → 로컬 서버 → 컴퓨터 이름 → 변경 → 재부팅

- \`CLI\` (관리자 PowerShell)
\`\`\`powershell
powercfg /x monitor-timeout-ac 0
powercfg /x standby-timeout-ac 0
New-NetFirewallRule -DisplayName pass -Direction Inbound -Action Allow
Disable-NetAdapterBinding -Name "*" -ComponentID ms_tcpip6
Rename-Computer -NewName <호스트명> -Restart
\`\`\`
// IPv6를 쓰는 과제면 GUI 3번과 Disable-NetAdapterBinding 줄은 뺀다.
// 과제가 방화벽 규칙 자체를 채점하면 \`pass\` 규칙 대신 요구된 규칙만 연다.
`;

const CISCO = (pt) => `### 공통 기본 설정 — 모든 Cisco 장비 (먼저 한 번)
\`\`\`
conf t
line con 0
 exec-timeout 0 0
 logging synchronous
 exit
clock timezone KST 9
end
\`\`\`
- ASA는 \`clock timezone KST 9\` 만.
// 과제에서 값을 정한 항목(시간대·vty exec-timeout 등)은 과제 값이 우선.${pt ? ' Packet Tracer에서 지원하지 않는 명령은 건너뛴다.' : ''} 채점 전 모든 장비 \`do wr\`.
`;

const VM = `- VM 공통 (예시 자료 방식): Linux \`echo "set si ic nu" >> /etc/vim/vimrc\` · \`echo "permitrootlogin yes" >> /etc/ssh/sshd_config\` / Windows \`powercfg /x monitor-timeout-ac 0\` · \`powercfg /x standby-timeout-ac 0\` · \`New-NetFirewallRule -DisplayName pass -Direction Inbound -Action Allow\`
`;

// [id, 장 제목 시작, 위치(start|end), 블록]
const T = [
  ['2020-1', '## 1. 네트워크 기본', 'start', LINUX],
  ['2021-1', '## 1. 네트워크 · 라우팅 · NAT', 'start', LINUX],
  ['2022-1', '## 1. 네트워크 · 라우팅 · NAT/NAPT', 'start', LINUX],
  ['2023-1', '## 1. 라우팅 · iptables NAT', 'start', LINUX],
  ['2024-1', '## 1. 공통', 'start', LINUX],
  ['2020-2', '## 1. 기본 — IP · 이름 · 라우팅', 'start', WINDOWS],
  ['2021-2', '## 1. 기본 구성 · 라우팅', 'start', WINDOWS],
  ['2022-2', '## 1. 네트워크 · 라우팅 · NAT', 'start', WINDOWS],
  ['2023-2', '## 0. 2024-2 대비 달라진 점', 'end', WINDOWS],
  ['2024-2', '## 1. 기본 · 라우팅', 'start', WINDOWS],
  ['2025-2', '## 1. 기본 구성 (모든 Windows)', 'start', WINDOWS + '\n' + LINUX.replace('모든 Linux 호스트', 'Ansible-SRV (Debian)').replace(/- 라우팅하는 호스트[\s\S]*?sysctl --system\n```\n/, '')],
  ['2021-3', '## 0. 장비 · 주소', 'end', CISCO(false) + VM],
  ['2022-3', '## 0. 구성', 'end', CISCO(false) + VM],
  ['2023-3', '## 0. 재구성한 주소표', 'end', CISCO(false) + VM],
  ['2024-3', '## 0. 연결 · 주소', 'end', CISCO(false) + VM],
  ['2021-4', '## 1. 기본 설정', 'start', CISCO(true)],
  ['2022-4', '## 1. 기본 · enable 암호', 'start', CISCO(true)],
  ['2023-4', '## 1. 기본', 'start', CISCO(true)],
  ['2024-4', '## 1. 기본 · NTP', 'start', CISCO(true)],
  ['2025-4', '## 0. 주소 설계', 'end', CISCO(true)],
];

for (const [id, head, pos, block] of T) {
  const f = path.join(root, id, '솔루션.md');
  const L = fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n').split('\n');
  const s = L.findIndex((l) => l.startsWith(head));
  if (s < 0) { console.log(id, '장 못 찾음', head); continue; }
  let e = s + 1; while (e < L.length && !L[e].startsWith('## ')) e++;
  if (L.slice(s, e).some((l) => l.startsWith('### 공통 기본 설정'))) { console.log(id, '이미 있음'); continue; }
  const B = block.trimEnd().split('\n');
  if (pos === 'start') {
    let k = s + 1; while (k < e && L[k].trim() === '') k++;
    const needHead = k < e && !L[k].startsWith('### ');
    L.splice(s + 1, 0, '', ...B, ...(needHead ? ['', '### 이 과제 설정'] : []), '');
  } else {
    let k = e; while (k > s + 1 && (L[k - 1].trim() === '' || L[k - 1].trim() === '---')) k--;
    L.splice(k, 0, '', ...B);
  }
  fs.writeFileSync(f, L.join('\n'));
  console.log(id, '추가', pos);
}
