import type { Problem, Track } from "@/cm/core/types";

/**
 * 학습 화면의 "실습" 탭에 나오는 짧은 실습들: 배운 개념 하나를 명령 몇 줄로 쳐 본다.
 * 장비 한 대만 흉내 내므로 상대 장비와의 통신은 다루지 않는다.
 * 더하거나 고치면 `npm run test:practice`로 정답이 시뮬레이터에서 실제로 통과하는지 확인한다.
 */
export interface PracticeStep {
  /** 할 일 */
  task: string;
  /** 정답 명령 (한 줄에 하나) */
  cmds: string[];
  /** 왜 이렇게 하는지 */
  why: string;
}
export interface Practice {
  id: string;
  title: string;
  track: Track;
  /** 주제 이름에 있으면 이 실습을 보여 주는 낱말 */
  words: string[];
  /** 개념 한 줄 */
  concept: string;
  /** 구성도: 장비와 연결선을 번갈아. *가 붙은 것이 지금 만지는 장비 */
  map: string[];
  steps: PracticeStep[];
  /** 끝나고 쳐 볼 확인 명령과 볼 곳 */
  look: [cmd: string, what: string];
  device?: string;
  env?: Problem["env"];
  /** 미리 넣어 두는 기본 구성 */
  setup?: string[];
}

const ip = (port: string, addr: string, mask = "255.255.255.0") => [`interface ${port}`, `ip address ${addr} ${mask}`, "no shutdown"];
const base = (host: string, ...lines: string[]) => ["enable", "configure terminal", `hostname ${host}`, ...lines, "end", "disable"];
const CONF = ["enable", "configure terminal"];
const DOMAIN = [
  "Install-WindowsFeature AD-Domain-Services -IncludeManagementTools",
  "Install-ADDSForest -DomainName study.local -SafeModeAdministratorPassword (ConvertTo-SecureString 'Study1234!' -AsPlainText -Force) -Force",
];

const SWITCH: Practice[] = [
  {
    id: "vlan",
    title: "VLAN 나누기",
    track: "cisco-pt",
    device: "switch",
    words: ["vlan", "브이랜", "가상 랜", "브로드캐스트 도메인", "스위치", "스위칭"],
    concept: "VLAN은 스위치 한 대를 여러 개의 네트워크로 나눕니다. 번호를 만들고, 포트를 그 번호에 넣습니다.",
    map: ["PC-A", "F0/1", "*SW1", "F0/2", "PC-B"],
    setup: base("SW1"),
    steps: [
      { task: "VLAN 10을 만들고 이름을 SALES로 정하기", cmds: [...CONF, "vlan 10", "name SALES"], why: "VLAN은 먼저 만들어 둬야 포트를 넣을 수 있습니다. 이름은 사람이 알아보기 위한 것입니다." },
      { task: "VLAN 20을 만들고 이름을 DEV로 정하기", cmds: ["vlan 20", "name DEV"], why: "다른 VLAN끼리는 라우터를 거치지 않으면 통신하지 못합니다." },
      { task: "F0/1을 액세스 포트로 하고 VLAN 10에 넣기", cmds: ["interface FastEthernet0/1", "switchport mode access", "switchport access vlan 10"], why: "PC를 꽂는 포트는 VLAN 하나에만 속하는 액세스 포트로 씁니다." },
      { task: "F0/2를 액세스 포트로 하고 VLAN 20에 넣기", cmds: ["interface FastEthernet0/2", "switchport mode access", "switchport access vlan 20"], why: "PC-A와 PC-B가 서로 다른 VLAN이 되어 브로드캐스트가 섞이지 않습니다." },
    ],
    look: ["do show vlan brief", "VLAN 10에 Fa0/1, VLAN 20에 Fa0/2가 있는지"],
  },
  {
    id: "trunk",
    title: "트렁크로 VLAN 여러 개 나르기",
    track: "cisco-pt",
    device: "switch",
    words: ["트렁크", "trunk", "802.1q", "dot1q", "태깅", "네이티브 vlan", "vlan"],
    concept: "트렁크는 선 하나로 여러 VLAN을 나릅니다. 프레임에 VLAN 번호표(802.1Q 태그)를 붙여 구분합니다.",
    map: ["PC들", "F0/1-10", "*SW1", "G0/1 트렁크", "SW2"],
    setup: base("SW1", "vlan 10", "name SALES", "vlan 20", "name DEV", "vlan 99", "name NATIVE"),
    steps: [
      { task: "G0/1을 트렁크 포트로 바꾸기", cmds: [...CONF, "interface GigabitEthernet0/1", "switchport mode trunk"], why: "스위치끼리 잇는 포트는 여러 VLAN이 지나가야 하므로 트렁크로 씁니다." },
      { task: "네이티브 VLAN을 99로 바꾸기", cmds: ["switchport trunk native vlan 99"], why: "네이티브 VLAN은 태그 없이 지나갑니다. 양쪽 스위치가 같아야 하고, 쓰지 않는 번호로 두는 편이 안전합니다." },
      { task: "VLAN 10, 20, 99만 지나가게 하기", cmds: ["switchport trunk allowed vlan 10,20,99"], why: "필요한 VLAN만 허용하면 쓸데없는 브로드캐스트가 넘어가지 않습니다." },
    ],
    look: ["do show interfaces trunk", "G0/1의 네이티브 VLAN이 99이고 허용 VLAN이 10,20,99인지"],
  },
  {
    id: "etherchannel",
    title: "EtherChannel로 선 묶기",
    track: "cisco-pt",
    device: "switch",
    words: ["etherchannel", "이더채널", "lacp", "pagp", "링크 애그리게이션", "링크 통합", "포트 채널", "port-channel"],
    concept: "EtherChannel은 선 여러 개를 하나처럼 묶습니다. 대역폭이 늘고, 한 가닥이 끊겨도 계속 통신합니다.",
    map: ["*SW1", "F0/1 + F0/2", "SW2"],
    setup: base("SW1"),
    steps: [
      { task: "F0/1과 F0/2를 LACP(active)로 그룹 1에 묶기", cmds: [...CONF, "interface range FastEthernet0/1 - 2", "channel-group 1 mode active"], why: "active는 LACP로 먼저 묶자고 제안합니다. 상대는 active나 passive면 됩니다." },
      { task: "묶인 Port-channel 1을 트렁크로 만들기", cmds: ["interface Port-channel 1", "switchport mode trunk"], why: "묶은 뒤에는 개별 포트가 아니라 Port-channel에 설정해야 두 포트가 똑같이 맞춰집니다." },
    ],
    look: ["do show etherchannel summary", "Po1 줄에 Fa0/1, Fa0/2가 있는지"],
  },
  {
    id: "stp",
    title: "STP 루트 브리지 정하기",
    track: "cisco-pt",
    device: "switch",
    words: ["stp", "rstp", "스패닝", "spanning", "루트 브리지", "루프 방지", "portfast", "bpdu"],
    concept: "STP는 스위치 사이의 고리(루프)를 막습니다. 우선순위 값이 가장 낮은 스위치가 기준점인 루트 브리지가 됩니다.",
    map: ["PC", "F0/1", "*SW1 (루트)", "G0/1", "SW2"],
    setup: base("SW1", "vlan 10", "name SALES"),
    steps: [
      { task: "VLAN 10의 STP 우선순위를 4096으로 낮추기", cmds: [...CONF, "spanning-tree vlan 10 priority 4096"], why: "기본값은 32768입니다. 더 낮은 값을 주면 이 스위치가 루트로 뽑힙니다. 4096의 배수만 쓸 수 있습니다." },
      { task: "PC가 꽂힌 F0/1에 PortFast 켜기", cmds: ["interface FastEthernet0/1", "spanning-tree portfast"], why: "PC 포트는 루프가 생길 일이 없으므로 기다리는 시간(약 30초)을 건너뜁니다." },
      { task: "F0/1에 BPDU Guard 켜기", cmds: ["spanning-tree bpduguard enable"], why: "누가 이 포트에 스위치를 꽂으면 포트를 꺼서 루프와 루트 변경을 막습니다." },
    ],
    look: ["do show running-config | include spanning-tree", "우선순위와 F0/1의 portfast, bpduguard 줄"],
  },
  {
    id: "port-security",
    title: "포트 보안으로 낯선 PC 막기",
    track: "cisco-pt",
    device: "switch",
    words: ["포트 보안", "port security", "port-security", "mac 플러딩", "mac flooding", "스위치 보안"],
    concept: "포트 보안은 포트에 붙을 수 있는 MAC 주소 수를 제한합니다. MAC 플러딩 공격과 낯선 기기를 막습니다.",
    map: ["PC-A", "F0/1", "*SW1"],
    setup: base("SW1"),
    steps: [
      { task: "F0/1을 액세스 포트로 만들기", cmds: [...CONF, "interface FastEthernet0/1", "switchport mode access"], why: "포트 보안은 자동 협상 상태의 포트에서는 켜지지 않습니다. 먼저 액세스로 고정합니다." },
      { task: "포트 보안 켜기", cmds: ["switchport port-security"], why: "이 줄이 없으면 아래 값들을 넣어도 실제로 동작하지 않습니다." },
      { task: "MAC 주소를 최대 2개까지만 허용하기", cmds: ["switchport port-security maximum 2"], why: "기본값은 1개입니다. 전화기와 PC를 함께 꽂는 자리라면 2개가 필요합니다." },
      { task: "연결된 MAC을 자동으로 외우게 하기(sticky)", cmds: ["switchport port-security mac-address sticky"], why: "처음 붙은 기기의 주소를 설정에 넣어 줍니다. 손으로 적지 않아도 됩니다." },
      { task: "위반하면 막고 기록만 남기기(restrict)", cmds: ["switchport port-security violation restrict"], why: "기본값 shutdown은 포트를 꺼 버립니다. restrict는 낯선 기기의 프레임만 버리고 횟수를 셉니다." },
    ],
    look: ["do show running-config | include port-security", "F0/1 아래의 port-security 줄"],
  },
];

const ROUTER: Practice[] = [
  {
    id: "inter-vlan",
    title: "VLAN 사이 라우팅 (Router-on-a-Stick)",
    track: "cisco-pt",
    device: "router",
    words: ["inter-vlan", "inter vlan", "인터 vlan", "vlan 간", "vlan 라우팅", "router-on-a-stick", "서브인터페이스", "vlan"],
    concept: "VLAN끼리 통신하려면 라우터가 필요합니다. 인터페이스 하나를 서브인터페이스로 나눠 VLAN마다 게이트웨이를 둡니다.",
    map: ["VLAN 10 · 20", "", "SW1", "G0/0 트렁크", "*R1"],
    setup: base("R1", "interface GigabitEthernet0/0", "no shutdown"),
    steps: [
      { task: "G0/0.10을 만들고 VLAN 10 태그를 쓰기", cmds: [...CONF, "interface GigabitEthernet0/0.10", "encapsulation dot1Q 10"], why: "서브인터페이스는 태그 번호를 먼저 정해야 IP 주소를 넣을 수 있습니다." },
      { task: "G0/0.10에 192.168.10.1/24 넣기", cmds: ["ip address 192.168.10.1 255.255.255.0"], why: "이 주소가 VLAN 10에 있는 PC들의 기본 게이트웨이가 됩니다." },
      { task: "G0/0.20을 만들고 VLAN 20 태그를 쓰기", cmds: ["interface GigabitEthernet0/0.20", "encapsulation dot1Q 20"], why: "점 뒤의 번호는 VLAN 번호와 달라도 되지만, 같게 두면 헷갈리지 않습니다." },
      { task: "G0/0.20에 192.168.20.1/24 넣기", cmds: ["ip address 192.168.20.1 255.255.255.0"], why: "두 대역이 모두 라우터에 직접 연결되므로 별도 경로 없이 서로 오갈 수 있습니다." },
    ],
    look: ["do show ip interface brief", "G0/0.10과 G0/0.20에 주소가 들어갔는지"],
  },
  {
    id: "static-route",
    title: "정적 경로와 기본 경로",
    track: "cisco-pt",
    device: "router",
    words: ["정적 라우팅", "정적 경로", "static", "기본 경로", "default route", "디폴트 라우트", "라우팅", "라우터", "라우팅 테이블"],
    concept: "라우터는 모르는 네트워크로 가는 패킷을 버립니다. 정적 경로는 가는 길을 사람이 직접 적어 주는 방법입니다.",
    map: ["192.168.1.0/24", "G0/0", "*R1", "10.0.0.0/30", "R2", "", "192.168.2.0/24"],
    setup: base("R1", ...ip("GigabitEthernet0/0", "192.168.1.1"), ...ip("GigabitEthernet0/1", "10.0.0.1", "255.255.255.252")),
    steps: [
      { task: "192.168.2.0/24로 가는 길을 R2(10.0.0.2)로 정하기", cmds: [...CONF, "ip route 192.168.2.0 255.255.255.0 10.0.0.2"], why: "목적지 네트워크, 서브넷 마스크, 다음에 넘겨줄 라우터(next hop) 순서로 적습니다." },
      { task: "나머지 모든 목적지도 10.0.0.2로 보내기(기본 경로)", cmds: ["ip route 0.0.0.0 0.0.0.0 10.0.0.2"], why: "0.0.0.0/0은 모든 주소와 맞습니다. 더 자세히 맞는 경로가 없을 때만 쓰입니다." },
    ],
    look: ["do show running-config | include ip route", "ip route 두 줄 (실제로 통신하려면 R2에도 돌아오는 경로가 있어야 합니다)"],
  },
  {
    id: "ospf",
    title: "OSPF 켜기",
    track: "cisco-pt",
    device: "router",
    words: ["ospf", "링크 상태", "link state", "동적 라우팅", "라우팅 프로토콜", "라우팅"],
    concept: "OSPF는 라우터끼리 연결 정보를 나눠 가장 비용이 낮은 길을 스스로 계산합니다.",
    map: ["192.168.1.0/24", "G0/0", "*R1", "G0/1 · 10.0.0.0/30", "R2"],
    setup: base("R1", ...ip("GigabitEthernet0/0", "192.168.1.1"), ...ip("GigabitEthernet0/1", "10.0.0.1", "255.255.255.252")),
    steps: [
      { task: "OSPF 프로세스 1을 켜고 라우터 ID를 1.1.1.1로 정하기", cmds: [...CONF, "router ospf 1", "router-id 1.1.1.1"], why: "라우터 ID는 OSPF 안에서 쓰는 이름이라 라우터마다 달라야 합니다. 프로세스 번호는 라우터끼리 달라도 됩니다." },
      { task: "192.168.1.0/24를 영역 0으로 알리기", cmds: ["network 192.168.1.0 0.0.0.255 area 0"], why: "서브넷 마스크가 아니라 반대로 뒤집은 와일드카드 마스크를 씁니다." },
      { task: "R2와 잇는 10.0.0.0/30도 영역 0으로 알리기", cmds: ["network 10.0.0.0 0.0.0.3 area 0"], why: "이 대역에서 OSPF가 켜져야 R2와 이웃을 맺습니다. 양쪽 영역 번호가 같아야 합니다." },
      { task: "PC 쪽 G0/0으로는 OSPF 인사(Hello)를 보내지 않기", cmds: ["passive-interface GigabitEthernet0/0"], why: "PC만 있는 쪽에는 Hello가 필요 없습니다. 네트워크는 계속 알리면서 Hello만 멈춥니다." },
    ],
    look: ["do show running-config | section router ospf", "router ospf 1 아래 설정 (상대 R2가 없는 연습이라 이웃은 생기지 않습니다)"],
  },
  {
    id: "eigrp",
    title: "EIGRP 켜기",
    track: "cisco-pt",
    device: "router",
    words: ["eigrp", "거리 벡터", "dual 알고리즘"],
    concept: "EIGRP는 대역폭과 지연으로 길을 고르고, 예비 경로를 미리 계산해 둬서 빨리 복구합니다.",
    map: ["192.168.1.0/24", "G0/0", "*R1", "G0/1 · 10.0.0.0/30", "R2"],
    setup: base("R1", ...ip("GigabitEthernet0/0", "192.168.1.1"), ...ip("GigabitEthernet0/1", "10.0.0.1", "255.255.255.252")),
    steps: [
      { task: "AS 번호 100으로 EIGRP를 켜고 자동 요약 끄기", cmds: [...CONF, "router eigrp 100", "no auto-summary"], why: "OSPF 프로세스 번호와 달리 AS 번호는 이웃과 같아야 합니다. 자동 요약은 나뉜 서브넷에서 길을 잘못 알릴 수 있어 끕니다." },
      { task: "192.168.1.0/24 알리기", cmds: ["network 192.168.1.0 0.0.0.255"], why: "와일드카드를 적으면 그 대역의 인터페이스에서만 켜집니다." },
      { task: "10.0.0.0/30 알리기", cmds: ["network 10.0.0.0 0.0.0.3"], why: "R2와 이어진 대역이 들어가야 이웃을 맺습니다." },
    ],
    look: ["do show running-config | section router eigrp", "router eigrp 100 아래 설정"],
  },
  {
    id: "bgp",
    title: "BGP 이웃 맺기",
    track: "cisco-cml",
    device: "router",
    words: ["bgp", "as 번호", "자율 시스템", "외부 라우팅"],
    concept: "BGP는 서로 다른 회사나 통신사(AS) 사이에서 경로를 주고받습니다. 이웃을 손으로 지정해야 합니다.",
    map: ["*R1 (AS 65001)", "203.0.113.0/30", "ISP (AS 65002)"],
    setup: base("R1", ...ip("GigabitEthernet0/0", "192.168.1.1"), ...ip("GigabitEthernet0/1", "203.0.113.2", "255.255.255.252")),
    steps: [
      { task: "AS 65001로 BGP를 켜고 라우터 ID를 1.1.1.1로 정하기", cmds: [...CONF, "router bgp 65001", "bgp router-id 1.1.1.1"], why: "64512~65534는 내부에서 자유롭게 쓰는 사설 AS 번호입니다." },
      { task: "이웃 203.0.113.1(AS 65002) 등록하기", cmds: ["neighbor 203.0.113.1 remote-as 65002"], why: "상대 AS 번호가 내 것과 다르면 eBGP, 같으면 iBGP가 됩니다." },
      { task: "192.168.1.0/24를 알리기", cmds: ["network 192.168.1.0 mask 255.255.255.0"], why: "BGP의 network는 인터페이스를 켜는 명령이 아닙니다. 라우팅 테이블에 똑같은 경로가 있을 때만 알립니다." },
    ],
    look: ["do show running-config | section router bgp", "router bgp 65001 아래 설정"],
  },
  {
    id: "nat",
    title: "PAT로 인터넷 나가기",
    track: "cisco-pt",
    device: "router",
    words: ["nat", "pat", "주소 변환", "사설 ip", "공인 ip", "오버로드"],
    concept: "PAT는 사설 주소를 쓰는 여러 PC가 공인 주소 하나를 함께 쓰게 합니다. 포트 번호로 누구의 통신인지 구분합니다.",
    map: ["192.168.1.0/24", "G0/0 안쪽", "*GW", "G0/1 바깥쪽", "인터넷"],
    setup: base("GW", ...ip("GigabitEthernet0/0", "192.168.1.1"), ...ip("GigabitEthernet0/1", "203.0.113.2", "255.255.255.252")),
    steps: [
      { task: "G0/0을 NAT 안쪽으로 정하기", cmds: [...CONF, "interface GigabitEthernet0/0", "ip nat inside"], why: "사설 주소를 쓰는 쪽이 inside입니다." },
      { task: "G0/1을 NAT 바깥쪽으로 정하기", cmds: ["interface GigabitEthernet0/1", "ip nat outside"], why: "패킷이 inside에서 outside로 나갈 때 주소가 바뀝니다. 한쪽만 지정하면 동작하지 않습니다." },
      { task: "ACL 1로 바꿀 주소 192.168.1.0/24 고르기", cmds: ["access-list 1 permit 192.168.1.0 0.0.0.255"], why: "여기서 ACL은 막는 용도가 아니라 변환할 주소를 고르는 용도입니다." },
      { task: "ACL 1의 주소를 G0/1 주소로 바꾸기(overload)", cmds: ["ip nat inside source list 1 interface GigabitEthernet0/1 overload"], why: "overload가 있어야 주소 하나를 포트 번호로 나눠 여럿이 씁니다." },
    ],
    look: ["do show running-config | include nat|access-list", "ip nat 줄 3개와 access-list 1"],
  },
  {
    id: "acl",
    title: "ACL로 웹만 허용하기",
    track: "cisco-pt",
    device: "router",
    words: ["acl", "접근 제어", "접근 통제", "access list", "access-list", "패킷 필터", "방화벽"],
    concept: "ACL은 위에서부터 차례로 비교해 처음 맞는 줄에서 끝납니다. 맞는 줄이 없으면 마지막에 자동으로 막힙니다.",
    map: ["192.168.1.0/24", "G0/0", "*R1", "G0/1", "서버 10.0.0.10"],
    setup: base("R1", ...ip("GigabitEthernet0/0", "192.168.1.1"), ...ip("GigabitEthernet0/1", "10.0.0.1")),
    steps: [
      { task: "확장 ACL WEB-ONLY를 만들고 192.168.1.0/24 → 10.0.0.10의 HTTP(80) 허용하기", cmds: [...CONF, "ip access-list extended WEB-ONLY", "permit tcp 192.168.1.0 0.0.0.255 host 10.0.0.10 eq 80"], why: "확장 ACL은 출발지, 목적지, 프로토콜, 포트까지 봅니다. 출발지를 먼저 적습니다." },
      { task: "HTTPS(443)도 허용하기", cmds: ["permit tcp 192.168.1.0 0.0.0.255 host 10.0.0.10 eq 443"], why: "허용 줄을 막는 줄보다 먼저 적어야 합니다." },
      { task: "그 밖에 10.0.0.10으로 가는 것은 모두 막기", cmds: ["deny ip any host 10.0.0.10"], why: "이 줄을 위에 적으면 웹까지 막힙니다. 순서가 중요한 이유입니다." },
      { task: "나머지 통신은 허용하기", cmds: ["permit ip any any"], why: "이 줄이 없으면 맨 끝의 보이지 않는 deny에 걸려 서버 말고 다른 곳도 못 갑니다." },
      { task: "G0/0으로 들어오는 방향에 ACL 걸기", cmds: ["interface GigabitEthernet0/0", "ip access-group WEB-ONLY in"], why: "ACL은 만들기만 해서는 동작하지 않습니다. 확장 ACL은 출발지 가까이에 겁니다." },
    ],
    look: ["do show access-lists", "네 줄의 순서가 위와 같은지"],
  },
  {
    id: "dhcp-router",
    title: "라우터로 DHCP 나눠 주기",
    track: "cisco-pt",
    device: "router",
    words: ["dhcp", "자동 할당", "ip 할당", "dora"],
    concept: "DHCP는 PC에 IP 주소, 게이트웨이, DNS를 자동으로 나눠 줍니다.",
    map: ["PC들", "G0/0", "*R1 (DHCP)"],
    setup: base("R1", ...ip("GigabitEthernet0/0", "192.168.1.1")),
    steps: [
      { task: "192.168.1.1 ~ 192.168.1.10은 나눠 주지 않기", cmds: [...CONF, "ip dhcp excluded-address 192.168.1.1 192.168.1.10"], why: "라우터나 서버처럼 고정 주소를 쓰는 장비와 겹치지 않게 먼저 빼 둡니다." },
      { task: "풀 LAN을 만들고 192.168.1.0/24 나눠 주기", cmds: ["ip dhcp pool LAN", "network 192.168.1.0 255.255.255.0"], why: "DHCP 풀에서는 와일드카드가 아니라 서브넷 마스크를 씁니다." },
      { task: "게이트웨이로 192.168.1.1 알려 주기", cmds: ["default-router 192.168.1.1"], why: "이 값이 없으면 PC가 주소는 받아도 다른 네트워크로 나가지 못합니다." },
      { task: "DNS 서버로 8.8.8.8 알려 주기", cmds: ["dns-server 8.8.8.8"], why: "DNS가 없으면 ping 8.8.8.8은 되는데 이름으로는 접속되지 않습니다." },
    ],
    look: ["do show running-config | section ip dhcp", "ip dhcp pool LAN 아래 세 줄"],
  },
  {
    id: "hsrp",
    title: "HSRP로 게이트웨이 이중화",
    track: "cisco-pt",
    device: "router",
    words: ["hsrp", "vrrp", "fhrp", "게이트웨이 이중화", "이중화", "고가용성"],
    concept: "HSRP는 라우터 두 대가 가상 IP 하나를 함께 씁니다. 한 대가 꺼져도 PC의 게이트웨이는 그대로입니다.",
    map: ["PC들 (GW 192.168.1.254)", "G0/0", "*R1 (Active)", "", "R2 (Standby)"],
    setup: base("R1", ...ip("GigabitEthernet0/0", "192.168.1.1")),
    steps: [
      { task: "G0/0에서 HSRP 그룹 1의 가상 IP를 192.168.1.254로 정하기", cmds: [...CONF, "interface GigabitEthernet0/0", "standby 1 ip 192.168.1.254"], why: "PC에는 실제 주소가 아니라 이 가상 IP를 게이트웨이로 넣습니다. R2에도 같은 그룹과 가상 IP를 씁니다." },
      { task: "우선순위를 110으로 올리기", cmds: ["standby 1 priority 110"], why: "기본값은 100입니다. 더 높은 쪽이 Active가 됩니다." },
      { task: "복구되면 Active를 다시 가져오게 하기(preempt)", cmds: ["standby 1 preempt"], why: "이 줄이 없으면 R1이 되살아나도 R2가 계속 Active로 남습니다." },
    ],
    look: ["do show running-config | include standby", "G0/0 아래 standby 1 세 줄"],
  },
  {
    id: "gre",
    title: "GRE 터널 만들기",
    track: "cisco-pt",
    device: "router",
    words: ["gre", "터널링", "터널", "tunnel", "vpn"],
    concept: "GRE는 패킷을 다른 패킷으로 감싸 멀리 있는 라우터와 직접 연결된 것처럼 만듭니다. 암호화는 하지 않습니다.",
    map: ["192.168.1.0/24", "", "*R1 203.0.113.1", "인터넷", "R2 198.51.100.1", "", "192.168.2.0/24"],
    setup: base("R1", ...ip("GigabitEthernet0/0", "192.168.1.1"), ...ip("GigabitEthernet0/1", "203.0.113.1"), "ip route 0.0.0.0 0.0.0.0 203.0.113.254"),
    steps: [
      { task: "Tunnel 0을 만들고 172.16.0.1/30 넣기", cmds: [...CONF, "interface Tunnel 0", "ip address 172.16.0.1 255.255.255.252"], why: "터널 안에서만 쓰는 주소입니다. R2의 터널은 같은 대역의 172.16.0.2가 됩니다." },
      { task: "터널 출발지를 G0/1, 도착지를 198.51.100.1로 정하기", cmds: ["tunnel source GigabitEthernet0/1", "tunnel destination 198.51.100.1"], why: "바깥을 감쌀 때 쓰는 실제 공인 주소입니다. 도착지까지 가는 경로가 먼저 있어야 터널이 켜집니다." },
      { task: "192.168.2.0/24는 터널 건너편(172.16.0.2)으로 보내기", cmds: ["exit", "ip route 192.168.2.0 255.255.255.0 172.16.0.2"], why: "터널을 만들어도 경로가 없으면 패킷이 터널로 들어가지 않습니다." },
    ],
    look: ["do show running-config | section interface Tunnel", "interface Tunnel0 아래 세 줄"],
  },
  {
    id: "ipsec",
    title: "IPsec 사이트 간 VPN",
    track: "cisco-pt",
    device: "router",
    words: ["ipsec", "isakmp", "ike", "사이트 간", "site-to-site", "site to site", "vpn"],
    concept: "IPsec VPN은 두 단계입니다. 1단계(IKE)에서 서로를 확인하고, 2단계에서 실제 데이터를 암호화합니다.",
    map: ["192.168.1.0/24", "", "*R1 203.0.113.1", "암호화", "R2 198.51.100.1", "", "192.168.2.0/24"],
    setup: base("R1", ...ip("GigabitEthernet0/0", "192.168.1.1"), ...ip("GigabitEthernet0/1", "203.0.113.1"), "ip route 0.0.0.0 0.0.0.0 203.0.113.254"),
    steps: [
      { task: "1단계 정책 10: AES 256, 사전 공유 키, DH 그룹 5", cmds: [...CONF, "crypto isakmp policy 10", "encryption aes 256", "authentication pre-share", "group 5"], why: "양쪽 라우터의 정책 값이 같아야 1단계가 맺어집니다." },
      { task: "상대 198.51.100.1과 쓸 공유 키를 Study1234로 정하기", cmds: ["exit", "crypto isakmp key Study1234 address 198.51.100.1"], why: "서로를 확인하는 암호입니다. 상대편에도 같은 키를 넣고, 주소는 내 공인 주소로 적습니다." },
      { task: "2단계 변환 집합 TS: AES 256 + SHA", cmds: ["crypto ipsec transform-set TS esp-aes 256 esp-sha-hmac"], why: "esp-aes는 내용을 숨기고, esp-sha-hmac은 중간에 바뀌지 않았는지 확인합니다." },
      { task: "ACL 110으로 암호화할 통신 고르기 (192.168.1.0/24 → 192.168.2.0/24)", cmds: ["access-list 110 permit ip 192.168.1.0 0.0.0.255 192.168.2.0 0.0.0.255"], why: "여기에 맞는 통신만 VPN으로 갑니다. 상대편은 출발지와 목적지를 거꾸로 적습니다." },
      { task: "암호화 맵 VPN 10에 상대, TS, ACL 110 묶기", cmds: ["crypto map VPN 10 ipsec-isakmp", "set peer 198.51.100.1", "set transform-set TS", "match address 110"], why: "지금까지 만든 조각(누구와, 어떻게, 무엇을)을 하나로 묶습니다." },
      { task: "바깥 인터페이스 G0/1에 맵 붙이기", cmds: ["interface GigabitEthernet0/1", "crypto map VPN"], why: "붙이기 전에는 아무 일도 일어나지 않습니다. 인터페이스 하나에 맵은 하나만 붙습니다." },
    ],
    look: ["do show running-config | section crypto", "crypto로 시작하는 줄 (상대가 없는 연습이라 실제로 연결되지는 않습니다)"],
  },
  {
    id: "ssh-router",
    title: "장비에 SSH로만 접속하게 하기",
    track: "cisco-pt",
    device: "router",
    words: ["ssh", "telnet", "텔넷", "원격 접속", "원격 관리", "장비 보안"],
    concept: "Telnet은 암호가 그대로 보입니다. SSH는 모두 암호화하므로 장비 원격 접속은 SSH만 열어 둡니다.",
    map: ["관리자 PC", "SSH 22", "*R1"],
    setup: base("R1", ...ip("GigabitEthernet0/0", "192.168.1.1")),
    steps: [
      { task: "도메인 이름을 study.local로 정하기", cmds: [...CONF, "ip domain-name study.local"], why: "RSA 키 이름이 [호스트 이름].[도메인]으로 만들어져서 키보다 먼저 필요합니다." },
      { task: "사용자 admin(권한 15)을 암호 Study1234로 만들기", cmds: ["username admin privilege 15 secret Study1234"], why: "password 대신 secret을 쓰면 암호가 해시로 저장됩니다." },
      { task: "2048비트 RSA 키 만들기", cmds: ["crypto key generate rsa general-keys modulus 2048"], why: "키가 생기면 SSH가 켜집니다. SSH 버전 2는 768비트 이상이 필요합니다." },
      { task: "SSH 버전 2만 쓰기", cmds: ["ip ssh version 2"], why: "버전 1은 약점이 알려져 있어 쓰지 않습니다." },
      { task: "원격 접속(vty 0~4)은 로컬 계정으로, SSH만 허용하기", cmds: ["line vty 0 4", "login local", "transport input ssh"], why: "transport input ssh가 Telnet을 막습니다. login local은 위에서 만든 계정으로 확인합니다." },
    ],
    look: ["do show running-config | section line vty", "line vty 0 4 아래 두 줄"],
  },
];

const LINUX: Practice[] = [
  {
    id: "linux-dns",
    title: "BIND9에 DNS 레코드 넣기",
    track: "linux",
    env: { hostname: "ns1" },
    words: ["dns", "도메인 네임", "도메인 이름", "bind", "네임 서버", "레코드", "이름 풀이"],
    concept: "DNS는 이름을 IP 주소로 바꿔 줍니다. A는 이름 → 주소, CNAME은 별명, MX는 메일 서버를 알려 줍니다.",
    map: ["PC", "이름 물어보기", "*ns1 (BIND9)"],
    setup: [
      "apt install -y bind9 bind9-dnsutils",
      `echo 'zone "study.local" { type master; file "/etc/bind/db.study.local"; };' >> /etc/bind/named.conf.local`,
      "echo '$TTL 604800' > /etc/bind/db.study.local",
      "echo '@ IN SOA ns1.study.local. root.study.local. ( 1 604800 86400 2419200 604800 )' >> /etc/bind/db.study.local",
      "echo '@ IN NS ns1.study.local.' >> /etc/bind/db.study.local",
      "echo 'ns1 IN A 192.168.10.10' >> /etc/bind/db.study.local",
    ],
    steps: [
      { task: "존 파일 /etc/bind/db.study.local 끝에 A 레코드 추가: web → 192.168.10.20", cmds: ["echo 'web IN A 192.168.10.20' >> /etc/bind/db.study.local"], why: ">>는 파일 끝에 덧붙입니다. >를 쓰면 있던 내용이 지워집니다. nano나 vim으로 고쳐도 됩니다." },
      { task: "별명 www가 web을 가리키게 하기(CNAME)", cmds: ["echo 'www IN CNAME web' >> /etc/bind/db.study.local"], why: "서버 주소가 바뀌어도 web의 A 레코드만 고치면 www도 따라갑니다." },
      { task: "메일 서버를 mail.study.local.로 알리기(MX, 우선순위 10)", cmds: ["echo '@ IN MX 10 mail.study.local.' >> /etc/bind/db.study.local"], why: "@는 도메인 자신입니다. 끝의 점을 빼면 mail.study.local.study.local이 됩니다." },
      { task: "mail의 A 레코드 추가: 192.168.10.30", cmds: ["echo 'mail IN A 192.168.10.30' >> /etc/bind/db.study.local"], why: "MX는 이름만 알려 주므로 그 이름의 주소도 있어야 합니다." },
      { task: "named 다시 시작하기", cmds: ["systemctl restart named"], why: "존 파일을 고쳐도 다시 읽기 전까지는 예전 내용으로 답합니다." },
    ],
    look: ["dig @127.0.0.1 www.study.local", "ANSWER에 CNAME과 192.168.10.20이 함께 나오는지"],
  },
  {
    id: "linux-web",
    title: "Apache로 웹 페이지 띄우기",
    track: "linux",
    env: { hostname: "web" },
    setup: ["apt install -y curl"],
    words: ["웹 서버", "apache", "아파치", "http", "nginx"],
    concept: "웹 서버는 요청이 오면 문서 폴더(DocumentRoot)의 파일을 돌려줍니다. Apache의 기본 폴더는 /var/www/html입니다.",
    map: ["브라우저", "HTTP 80", "*web (Apache)"],
    steps: [
      { task: "apache2 설치하기", cmds: ["apt install -y apache2"], why: "데비안은 설치하면 서비스가 바로 켜지고 80번 포트를 엽니다." },
      { task: "첫 화면 /var/www/html/index.html의 내용을 Hello Study로 바꾸기", cmds: ["echo 'Hello Study' > /var/www/html/index.html"], why: "주소만 입력하면 index.html을 찾아 보여 줍니다." },
    ],
    look: ["curl http://localhost", "Hello Study가 나오는지"],
  },
  {
    id: "linux-user",
    title: "사용자와 파일 권한",
    track: "linux",
    words: ["권한", "퍼미션", "permission", "chmod", "chown", "사용자 관리", "사용자 계정", "리눅스 사용자", "소유자"],
    concept: "리눅스 권한은 소유자, 그룹, 그 밖의 사람에게 각각 읽기(4), 쓰기(2), 실행(1)을 줍니다. 합친 숫자로 씁니다.",
    map: ["kim, 그룹 dev", "접근", "*서버 /srv/dev"],
    steps: [
      { task: "그룹 dev 만들기", cmds: ["groupadd dev"], why: "여러 사람에게 같은 권한을 줄 때는 사람마다 주지 않고 그룹으로 묶습니다." },
      { task: "사용자 kim 만들기: 홈 폴더 있음, 셸 /bin/bash, 보조 그룹 dev", cmds: ["useradd -m -s /bin/bash -G dev kim"], why: "-m은 홈 폴더, -s는 셸, -G는 추가로 들어갈 그룹입니다." },
      { task: "폴더 /srv/dev를 만들고 그룹을 dev로 바꾸기", cmds: ["mkdir -p /srv/dev", "chgrp dev /srv/dev"], why: "폴더의 그룹이 dev여야 그룹 권한이 kim에게 적용됩니다." },
      { task: "소유자와 그룹만 모든 권한, 나머지는 접근 금지(770)", cmds: ["chmod 770 /srv/dev"], why: "7 = 4+2+1(모두 가능), 0 = 아무것도 못 함. 폴더에서 실행(x)은 들어갈 수 있다는 뜻입니다." },
    ],
    look: ["ls -ld /srv/dev", "drwxrwx---와 그룹 dev"],
  },
  {
    id: "linux-firewall",
    title: "iptables로 포트 막기",
    track: "linux",
    setup: ["apt install -y iptables"],
    words: ["iptables", "방화벽", "firewall", "netfilter", "패킷 필터"],
    concept: "방화벽은 기본을 '모두 막기'로 두고 필요한 것만 엽니다. 이미 시작된 통신의 응답은 따로 허용해야 합니다.",
    map: ["바깥", "들어오는 통신", "*서버 (INPUT)"],
    steps: [
      { task: "자기 자신(lo)에서 오는 통신 허용하기", cmds: ["iptables -A INPUT -i lo -j ACCEPT"], why: "서버 안의 프로그램끼리 127.0.0.1로 통신하므로 막으면 여러 서비스가 멈춥니다." },
      { task: "이미 맺어진 연결(ESTABLISHED,RELATED) 허용하기", cmds: ["iptables -A INPUT -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT"], why: "서버가 먼저 보낸 요청의 응답이 돌아올 수 있게 합니다." },
      { task: "SSH(TCP 22)와 HTTP(TCP 80) 허용하기", cmds: ["iptables -A INPUT -p tcp --dport 22 -j ACCEPT", "iptables -A INPUT -p tcp --dport 80 -j ACCEPT"], why: "기본 정책을 막기로 바꾸기 전에 SSH부터 열어야 접속이 끊기지 않습니다." },
      { task: "나머지 들어오는 통신은 모두 막기(기본 정책 DROP)", cmds: ["iptables -P INPUT DROP"], why: "-P는 어느 규칙에도 맞지 않을 때의 처리입니다." },
    ],
    look: ["iptables -S", "-P INPUT DROP과 ACCEPT 네 줄"],
  },
  {
    id: "linux-nat",
    title: "리눅스 서버로 NAT 하기",
    track: "linux",
    env: { hostname: "fw", interfaces: ["ens33", "ens37"] },
    setup: ["apt install -y iptables"],
    words: ["nat", "pat", "마스커레이드", "masquerade", "포트 포워딩", "주소 변환"],
    concept: "리눅스도 라우터가 될 수 있습니다. 나갈 때는 MASQUERADE로 출발지를, 들어올 때는 DNAT으로 목적지를 바꿉니다.",
    map: ["10.0.10.0/24", "ens33", "*fw", "ens37", "인터넷"],
    steps: [
      { task: "/etc/sysctl.d/99-forward.conf에 net.ipv4.ip_forward=1을 적고 적용하기", cmds: ["echo 'net.ipv4.ip_forward=1' > /etc/sysctl.d/99-forward.conf", "sysctl --system"], why: "기본값으로는 다른 곳으로 가는 패킷을 넘겨주지 않습니다. 파일에 적어야 재부팅해도 유지됩니다." },
      { task: "10.0.10.0/24가 ens37로 나갈 때 주소 바꾸기(MASQUERADE)", cmds: ["iptables -t nat -A POSTROUTING -s 10.0.10.0/24 -o ens37 -j MASQUERADE"], why: "나가기 직전(POSTROUTING)에 출발지를 ens37의 주소로 바꿉니다." },
      { task: "ens37로 들어온 TCP 80을 웹 서버 10.0.10.20으로 넘기기(DNAT)", cmds: ["iptables -t nat -A PREROUTING -i ens37 -p tcp --dport 80 -j DNAT --to-destination 10.0.10.20"], why: "들어오자마자(PREROUTING) 목적지를 바꿔야 경로를 올바로 찾습니다. 이것이 포트 포워딩입니다." },
    ],
    look: ["iptables -t nat -S", "POSTROUTING과 PREROUTING 줄"],
  },
  {
    id: "linux-lvm",
    title: "LVM으로 디스크 나누기",
    track: "linux",
    env: { disks: ["10G"] },
    setup: ["apt install -y lvm2"],
    words: ["lvm", "볼륨", "파티션", "디스크 관리", "파일 시스템", "마운트"],
    concept: "LVM은 디스크(PV)를 큰 통(VG)에 모으고, 필요한 만큼 잘라(LV) 씁니다. 나중에 크기를 늘리기 쉽습니다.",
    map: ["/dev/sdb 10G", "PV → VG → LV", "*서버 /data"],
    steps: [
      { task: "/dev/sdb를 물리 볼륨(PV)으로 만들고, 볼륨 그룹 vg0에 넣기", cmds: ["pvcreate /dev/sdb", "vgcreate vg0 /dev/sdb"], why: "pvcreate는 LVM이 쓸 디스크라고 표시하는 일입니다. 디스크를 더 사면 같은 그룹에 넣어 전체 용량을 늘립니다." },
      { task: "논리 볼륨 data를 5G로 만들기", cmds: ["lvcreate -L 5G -n data vg0"], why: "-L은 크기, -n은 이름입니다. /dev/vg0/data로 나타납니다." },
      { task: "ext4로 포맷하기", cmds: ["mkfs.ext4 /dev/vg0/data"], why: "파일 시스템이 있어야 파일을 저장할 수 있습니다. 이미 쓰던 볼륨에 하면 내용이 사라집니다." },
      { task: "/data 폴더를 만들고 마운트하기", cmds: ["mkdir -p /data", "mount /dev/vg0/data /data"], why: "마운트해야 폴더로 보입니다. 재부팅해도 유지하려면 /etc/fstab에도 적습니다." },
    ],
    look: ["lsblk", "sdb 아래의 vg0-data가 /data에 마운트됐는지"],
  },
  {
    id: "linux-ssh",
    title: "SSH 서버 안전하게 하기",
    track: "linux",
    setup: ["apt install -y openssh-server"],
    words: ["ssh", "openssh", "원격 접속", "서버 보안"],
    concept: "SSH 서버는 공격을 많이 받는 곳입니다. root로 바로 들어오지 못하게 하는 것이 첫걸음입니다.",
    map: ["관리자", "SSH 2222", "*서버"],
    steps: [
      { task: "/etc/ssh/sshd_config.d/study.conf에 Port 2222 적기", cmds: ["echo 'Port 2222' > /etc/ssh/sshd_config.d/study.conf"], why: "원래 설정 파일을 고치지 않고 이 폴더에 따로 두면 되돌리기 쉽습니다." },
      { task: "같은 파일에 root 로그인 금지(PermitRootLogin no) 추가하기", cmds: ["echo 'PermitRootLogin no' >> /etc/ssh/sshd_config.d/study.conf"], why: "일반 계정으로 들어온 뒤 권한을 올리면 누가 했는지 기록이 남습니다." },
      { task: "설정 문법을 검사하고 SSH 다시 시작하기", cmds: ["sshd -t", "systemctl restart ssh"], why: "문법이 틀린 채 다시 시작하면 원격 접속이 막힙니다. 먼저 검사하는 습관이 중요합니다." },
    ],
    look: ["cat /etc/ssh/sshd_config.d/study.conf", "두 줄이 모두 있는지"],
  },
  {
    id: "linux-nfs",
    title: "NFS로 폴더 공유하기",
    track: "linux",
    setup: ["apt install -y nfs-kernel-server"],
    words: ["nfs", "파일 공유", "파일 서버", "공유 폴더"],
    concept: "NFS는 리눅스끼리 폴더를 공유합니다. /etc/exports에 어느 폴더를, 누구에게, 어떤 권한으로 줄지 적습니다.",
    map: ["192.168.10.0/24", "NFS", "*서버 /srv/nfs"],
    steps: [
      { task: "공유할 폴더 /srv/nfs 만들기", cmds: ["mkdir -p /srv/nfs"], why: "-p는 중간 폴더까지 함께 만들고, 이미 있어도 오류를 내지 않습니다." },
      { task: "/etc/exports에 192.168.10.0/24만 읽기·쓰기(rw,sync,no_subtree_check)로 적기", cmds: ["echo '/srv/nfs 192.168.10.0/24(rw,sync,no_subtree_check)' >> /etc/exports"], why: "주소와 괄호 사이를 띄우면 뜻이 달라져 누구에게나 열립니다." },
      { task: "공유 목록 다시 읽기", cmds: ["exportfs -ra"], why: "서비스를 다시 시작하지 않고 /etc/exports를 적용합니다." },
    ],
    look: ["cat /etc/exports", "공유 줄이 맞는지"],
  },
];

const WINDOWS: Practice[] = [
  {
    id: "win-ad",
    title: "AD에 OU와 사용자 만들기",
    track: "windows",
    env: { hostname: "DC1" },
    setup: DOMAIN,
    words: ["active directory", "액티브 디렉", "active-directory", "ad ds", "도메인 컨트롤러", "디렉터리 서비스", "조직 구성 단위"],
    concept: "Active Directory는 회사의 사용자와 컴퓨터를 한곳에서 관리합니다. OU는 폴더, 그룹은 권한을 주는 묶음입니다.",
    map: ["도메인 study.local", "", "*DC1"],
    steps: [
      { task: "도메인 바로 아래에 OU Sales 만들기", cmds: ["New-ADOrganizationalUnit -Name Sales -Path 'DC=study,DC=local'"], why: "경로는 안쪽부터 바깥쪽 순서로 적습니다. study.local은 DC=study,DC=local입니다." },
      { task: "Sales OU 안에 글로벌 그룹 SalesTeam 만들기", cmds: ["New-ADGroup -Name SalesTeam -GroupScope Global -Path 'OU=Sales,DC=study,DC=local'"], why: "OU로는 파일 권한을 줄 수 없습니다. 권한은 그룹에 줍니다." },
      { task: "Sales OU에 사용자 kim 만들기 (암호 Study1234!, 바로 사용 가능)", cmds: ["New-ADUser -Name kim -Path 'OU=Sales,DC=study,DC=local' -AccountPassword (ConvertTo-SecureString 'Study1234!' -AsPlainText -Force) -Enabled $true"], why: "암호는 글자 그대로 넣을 수 없어 SecureString으로 바꿉니다. -Enabled를 빼면 꺼진 계정이 됩니다." },
      { task: "kim을 SalesTeam에 넣기", cmds: ["Add-ADGroupMember -Identity SalesTeam -Members kim"], why: "OU에 있는 것과 그룹의 구성원인 것은 별개입니다." },
    ],
    look: ["Get-ADGroupMember SalesTeam", "kim이 나오는지"],
  },
  {
    id: "win-dns",
    title: "Windows DNS 영역과 레코드",
    track: "windows",
    env: { hostname: "NS1" },
    words: ["dns", "도메인 네임", "도메인 이름", "네임 서버", "레코드"],
    concept: "DNS 서버는 영역(zone)마다 레코드를 보관합니다. 정방향은 이름 → 주소, 역방향은 주소 → 이름입니다.",
    map: ["PC", "이름 물어보기", "*NS1 (DNS)"],
    steps: [
      { task: "DNS 역할을 관리 도구와 함께 설치하기", cmds: ["Install-WindowsFeature DNS -IncludeManagementTools"], why: "-IncludeManagementTools가 있어야 DNS 관리자와 PowerShell 명령이 함께 깔립니다." },
      { task: "주 영역 study.local 만들기 (파일 study.local.dns)", cmds: ["Add-DnsServerPrimaryZone -Name study.local -ZoneFile study.local.dns"], why: "주 영역은 내용을 직접 고칠 수 있는 원본입니다." },
      { task: "A 레코드 web → 192.168.10.20 추가하기", cmds: ["Add-DnsServerResourceRecordA -ZoneName study.local -Name web -IPv4Address 192.168.10.20"], why: "이름에는 web만 적습니다. 뒤의 study.local은 영역 이름이 붙습니다." },
      { task: "별명 www → web.study.local 추가하기(CNAME)", cmds: ["Add-DnsServerResourceRecordCName -ZoneName study.local -Name www -HostNameAlias web.study.local"], why: "별명은 주소가 아니라 다른 이름을 가리킵니다." },
    ],
    look: ["Get-DnsServerResourceRecord -ZoneName study.local", "web과 www가 있는지"],
  },
  {
    id: "win-dhcp",
    title: "Windows DHCP 범위 만들기",
    track: "windows",
    env: { hostname: "DC1" },
    setup: DOMAIN,
    words: ["dhcp", "자동 할당", "ip 할당"],
    concept: "DHCP 서버는 범위(scope) 안의 주소를 빌려줍니다. 도메인에서는 AD의 허가를 받은 서버만 나눠 줄 수 있습니다.",
    map: ["PC들", "주소 요청", "*DC1 (DHCP)"],
    steps: [
      { task: "DHCP 역할을 관리 도구와 함께 설치하기", cmds: ["Install-WindowsFeature DHCP -IncludeManagementTools"], why: "역할을 설치해야 Dhcp 명령을 쓸 수 있습니다." },
      { task: "AD에서 DC1.study.local(192.168.10.10) 허가하기", cmds: ["Add-DhcpServerInDC -DnsName DC1.study.local -IPAddress 192.168.10.10"], why: "허가받지 않은 DHCP 서버가 엉뚱한 주소를 뿌리는 사고를 막습니다." },
      { task: "범위 LAN: 192.168.10.100 ~ 192.168.10.200, 255.255.255.0", cmds: ["Add-DhcpServerv4Scope -Name LAN -StartRange 192.168.10.100 -EndRange 192.168.10.200 -SubnetMask 255.255.255.0"], why: "서버처럼 고정 주소를 쓰는 장비는 이 범위 밖에 둡니다." },
      { task: "게이트웨이 192.168.10.1과 DNS 192.168.10.10 알려 주기", cmds: ["Set-DhcpServerv4OptionValue -ScopeId 192.168.10.0 -Router 192.168.10.1 -DnsServer 192.168.10.10"], why: "ScopeId는 범위의 네트워크 주소입니다. 게이트웨이는 3번, DNS는 6번 옵션입니다." },
    ],
    look: ["Get-DhcpServerv4Scope", "LAN 범위가 Active인지"],
  },
  {
    id: "win-iis",
    title: "IIS로 웹 사이트 만들기",
    track: "windows",
    env: { hostname: "WEB1" },
    words: ["iis", "웹 서버", "http"],
    concept: "IIS는 Windows의 웹 서버입니다. 사이트마다 폴더, 포트, 호스트 이름을 정해 한 서버에서 여러 사이트를 엽니다.",
    map: ["브라우저", "HTTP 80", "*WEB1 (IIS)"],
    steps: [
      { task: "IIS를 관리 도구와 함께 설치하기", cmds: ["Install-WindowsFeature Web-Server -IncludeManagementTools"], why: "IIS의 역할 이름은 Web-Server입니다." },
      { task: "폴더 C:\\web을 만들고 index.html에 Hello Study 넣기", cmds: ["New-Item C:\\web -ItemType Directory", "Set-Content C:\\web\\index.html 'Hello Study'"], why: "사이트가 보여 줄 파일이 있는 폴더입니다." },
      { task: "사이트 study 만들기: C:\\web, 포트 80, 호스트 이름 www.study.local", cmds: ["New-Website -Name study -PhysicalPath C:\\web -Port 80 -HostHeader www.study.local"], why: "호스트 이름이 다르면 같은 80번 포트로 여러 사이트를 열 수 있습니다." },
    ],
    look: ["Get-Website", "study가 있는지"],
  },
  {
    id: "win-gpo",
    title: "그룹 정책 만들어 연결하기",
    track: "windows",
    env: { hostname: "DC1" },
    setup: [...DOMAIN, "New-ADOrganizationalUnit -Name Sales -Path 'DC=study,DC=local'"],
    words: ["그룹 정책", "gpo", "group policy"],
    concept: "그룹 정책(GPO)은 설정을 한 번 만들어 여러 컴퓨터와 사용자에게 내려보냅니다. OU에 연결해야 적용됩니다.",
    map: ["OU Sales의 사용자들", "정책 적용", "*DC1"],
    steps: [
      { task: "GPO Deny-CMD 만들기", cmds: ["New-GPO -Name Deny-CMD"], why: "만들기만 한 GPO는 아직 아무에게도 적용되지 않습니다." },
      { task: "명령 프롬프트 막기: HKCU\\Software\\Policies\\Microsoft\\Windows\\System의 DisableCMD = 1 (DWord)", cmds: ["Set-GPRegistryValue -Name Deny-CMD -Key 'HKCU\\Software\\Policies\\Microsoft\\Windows\\System' -ValueName DisableCMD -Type DWord -Value 1"], why: "HKCU로 시작하면 컴퓨터가 아니라 사용자에게 적용되는 정책입니다." },
      { task: "Sales OU에 연결하기", cmds: ["New-GPLink -Name Deny-CMD -Target 'OU=Sales,DC=study,DC=local'"], why: "연결한 OU와 그 아래에 있는 사용자에게만 적용됩니다." },
    ],
    look: ["Get-GPO -All", "Deny-CMD가 있는지"],
  },
];

export const PRACTICES: Practice[] = [...SWITCH, ...ROUTER, ...LINUX, ...WINDOWS];
