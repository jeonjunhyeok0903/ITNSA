/**
 * 지원하는 IOS 명령 목록. 한 줄 = 명령 하나.
 *
 * 줄 앞 표시:
 *   cml: / pt:            해당 환경에서만        router: / switch: / l3:   장비 종류 제한 (l3 = 라우터 또는 L3 스위치)
 *   store:                기본으로 켜져 있는 기능 → "no …"가 설정에 남는다
 *   both:                 켠 것과 끈 것 모두 설정에 남는다
 *   >모드                 이 명령을 치면 해당 설정 모드로 들어간다
 *   @처리기               device.ts의 전용 처리 함수
 * 패턴 문법은 grammar.ts 참고.
 */

export interface ModeSpec {
  prompt: string;
  commands: string;
  /** 목록에 없는 명령도 그대로 받아들이는 모드 (드물게 쓰는 설정) */
  raw?: boolean;
}

const IPV4 = "{ any | host <ip> | <ip> <ip:A.B.C.D> }";
const SRC = "{ any | host <ip> | <ip> [ <ip:A.B.C.D> ] }";
const P =
  "{ <num:0-65535> | www | ftp | ftp-data | telnet | smtp | domain | pop3 | tftp | snmp | snmptrap | ntp | syslog | bootps | bootpc | isakmp | non500-isakmp | bgp | rip | tacacs | ldap }";
const PORT = `[ { { eq | neq | gt | lt } ${P} | range ${P} ${P} } ]`;
const PROTO = "{ ip | tcp | udp | icmp | gre | esp | ahp | ospf | eigrp | igmp | pim | ipinip | <num:0-255> }";
const TAIL =
  "{ established | log | log-input | echo | echo-reply | unreachable | time-exceeded | ttl-exceeded | port-unreachable | packet-too-big | fragments | syn | ack | fin | rst | dscp <word> | precedence <word> | time-range <word> }*";
const STD = `{ permit | deny } ${SRC} [ log ]`;
const EXT = `{ permit | deny } ${PROTO} ${IPV4} ${PORT} ${IPV4} ${PORT} ${TAIL}`;
const REDIST =
  "{ connected | static | rip [ <word:WORD> ] | ospf <num:1-65535> | ospfv3 <num:1-65535> | eigrp <num:1-65535> | bgp <asn> | isis }";
const REDIST_OPT =
  "{ metric { transparent | <num>+ } | metric-type { 1 | 2 } | subnets | tag <num> | route-map <word> | include-connected | match { internal | external { 1 | 2 }* | nssa-external { 1 | 2 }* }* }*";
const PASSIVE = "@passive passive-interface { default | <if> }";
const DISTRIBUTE = "distribute-list { <word> | prefix <word> | route-map <word> } { in | out } [ <if> ]";
const DEFINFO = "default-information # originate { always | metric <num> | metric-type { 1 | 2 } | route-map <word> }*";
const PEER = "{ <ip> | <ip6> | <word> }";
const BGP_AF = `
  neighbor ${PEER} remote-as # <asn>
  cml: both: neighbor ${PEER} activate
  cml: neighbor ${PEER} peer-group [ <word> ]
  cml: neighbor ${PEER} update-source # <if>
  cml: neighbor ${PEER} next-hop-self [ all ]
  cml: neighbor ${PEER} route-reflector-client
  cml: neighbor ${PEER} password # [ { 0 | 7 } ] <line>
  cml: neighbor ${PEER} timers # <num:0-65535> <num:0-65535>
  cml: neighbor ${PEER} ebgp-multihop # [ <num:1-255> ]
  cml: neighbor ${PEER} route-map <word> { in | out }
  cml: neighbor ${PEER} prefix-list <word> { in | out }
  cml: neighbor ${PEER} distribute-list <word> { in | out }
  cml: neighbor ${PEER} filter-list <num:1-500> { in | out }
  cml: neighbor ${PEER} weight # <num:0-65535>
  cml: neighbor ${PEER} default-originate [ route-map <word> ]
  cml: neighbor ${PEER} send-community [ { both | extended | standard } ]
  cml: neighbor ${PEER} soft-reconfiguration inbound
  cml: neighbor ${PEER} description # <line>
  cml: neighbor ${PEER} shutdown
  cml: neighbor ${PEER} local-as # <asn> { no-prepend | replace-as | dual-as }*
  cml: neighbor ${PEER} remove-private-as
  cml: neighbor ${PEER} allowas-in # [ <num:1-10> ]
  cml: neighbor ${PEER} maximum-prefix # <num>
  cml: neighbor ${PEER} disable-connected-check
  cml: neighbor ${PEER} ttl-security hops <num:1-254>
  network <ip> [ mask <ip> ] [ route-map <word> ]
  cml: network <ip6prefix> [ route-map <word> ]
  cml: aggregate-address <ip> <ip> { summary-only | as-set | suppress-map <word> | attribute-map <word> }*
  redistribute ${REDIST} # ${REDIST_OPT}
  cml: maximum-paths # <num:1-32>
  cml: maximum-paths ibgp # <num:1-32>
  cml: default-information originate
  cml: distance bgp # <num:1-255> <num:1-255> <num:1-255>
  ${DISTRIBUTE}
  store: auto-summary
  synchronization
`;
const EIGRP_TOP = `
  ${DISTRIBUTE}
  redistribute ${REDIST} # ${REDIST_OPT}
  variance # <num:1-128>
  maximum-paths # <num:1-32>
  default-metric # <num> <num> <num> <num> <num>
  distance eigrp # <num:1-255> <num:1-255>
  metric weights # <num>+
  offset-list <word> { in | out } <num> [ <if> ]
  traffic-share balanced
  timers active-time # <num>
`;
const AFI = "{ ipv4 | ipv6 | vpnv4 } [ { unicast | multicast } ] [ vrf <word> ]";

/** user EXEC. 처리기는 device.ts, show는 show.ts */
export const EXEC_USER = `
  @enable enable [ <num:0-15> ]
  @logout exit
  @logout logout
  @logout quit
  @ping ping <word> [ <line> ]
  @ping ping ip <word> [ <line> ]
  @trace traceroute <word>
  @noop terminal { length <num:0-512> | width <num:0-512> | monitor | no monitor }
  @remote telnet <word> [ <num:1-65535> ]
  @remote ssh <line>
  @show show version
  @show show clock
  @show show history
  @show show privilege
  @show show users
  @show show flash:
  @show show ip interface brief
  @show show ip interface [ <if> ]
  @show show ipv6 interface brief
  @show show ip route [ { connected | static | ospf | eigrp | bgp | rip | summary | <ip> } ]
  @show show ipv6 route
  @show show interfaces [ <if> ]
  switch: @show show interfaces { status | trunk | switchport }
  switch: @show show interfaces <if> { switchport | status | trunk }
  switch: @show show vlan [ { brief | id <num:1-4094> } ]
  switch: @show show etherchannel [ { summary | port-channel } ]
  switch: @show show spanning-tree [ { summary | vlan <num:1-4094> } ]
  switch: @show show vtp { status | password }
  switch: @show show mac address-table [ dynamic ]
  switch: @show show port-security [ interface <if> ]
  switch: @show show ip dhcp snooping [ binding ]
  @show show cdp [ { neighbors [ detail ] | interface | entry <word> } ]
  @show show ntp { status | associations }
  @show show arp
`;
export const EXEC_PRIV = `
  @conf configure [ terminal ]
  @disable disable
  @copy copy running-config { startup-config | <word> }
  @copy copy startup-config { running-config | <word> }
  @copy copy <word> { running-config | startup-config | <word> }
  @write write [ { memory | erase | terminal } ]
  @erase erase { startup-config | nvram: }
  @erase delete <word>
  @noop dir [ <word> ]
  @reload reload
  @clockset clock set <time> { <num:1-31> <word:MONTH> | <word:MONTH> <num:1-31> } <num:1993-2035>
  @noop clear <line>
  @noop debug <line>
  @noop undebug <line>
  @noop test <line>
  cml: @noop crypto pki { authenticate | enroll } <word>
  switch: @noop vtp primary [ { vlan | mst } ] [ force ]
  @show show running-config [ { all | interface <if> | full } ]
  @show show startup-config
  @show show protocols
  @show show ip protocols
  @show show access-lists [ <word> ]
  @show show ip access-lists [ <word> ]
  @show show ip nat { translations | statistics }
  @show show ip dhcp { pool | binding | conflict | server statistics }
  @show show ip ospf [ <num:1-65535> ]
  @show show ip ospf { neighbor | database | interface [ brief ] }
  @show show ip eigrp { neighbors | topology | interfaces }
  @show show ip rip database
  @show show ip bgp [ { summary | neighbors } ]
  @show show ip ssh
  @show show ssh
  @show show crypto { key mypubkey rsa | isakmp { sa | policy } | ipsec { sa | transform-set } | map | ikev2 sa | session }
  @show show standby [ brief ]
  cml: @show show vrrp [ brief ]
  cml: @show show glbp [ brief ]
  cml: @show show route-map
  cml: @show show ip prefix-list
  cml: @show show zone security
  cml: @show show zone-pair security
  cml: @show show policy-map type inspect zone-pair [ sessions ]
  cml: @show show dmvpn
  cml: @show show ip nhrp
  cml: @show show ip sla { statistics | summary }
  cml: @show show track
  @show show logging
  @show show snmp
  @show show aaa { servers | sessions }
  @show show inventory
  @show show frame-relay { map | pvc | lmi }
  pt: router: @show show ephone
  pt: router: @show show telephony-service
`;

export const MODES: Record<string, ModeSpec> = {
  config: {
    prompt: "config",
    commands: `
  @exitConfig exit
  hostname # <word>
  store: ip domain-lookup [ source-interface <if> ]
  store: ip domain lookup [ source-interface <if> ]
  ip domain-name # <word>
  ip domain name # <word>
  ip name-server <ip>+
  ip host <word> <ip>+
  ipv6 host <word> <ip6>+
  enable secret # [ level <num:1-15> ] [ { 0 | 5 | 8 | 9 } ] <line:LINE>
  cml: enable algorithm-type { md5 | scrypt | sha256 } secret # <line>
  enable password # [ level <num:1-15> ] [ { 0 | 7 } ] <line:LINE>
  service password-encryption
  store: service timestamps { debug | log } [ { datetime { msec | localtime | show-timezone | year }* | uptime } ]
  store: service dhcp
  store: service pad
  service sequence-numbers
  service tcp-keepalives-in
  service tcp-keepalives-out
  @banner banner { motd | login | exec } <line:LINE>
  cml: @username username <word> { privilege <num:0-15> | view <word> | algorithm-type { md5 | scrypt | sha256 } | nopassword }* [ { secret | password } [ { 0 | 5 | 7 | 8 | 9 } ] <line:LINE> ]
  pt: @username username <word> { privilege <num:0-15> | view <word> | nopassword }* [ { secret | password } [ { 0 | 5 | 7 } ] <line:LINE> ]
  @rsa crypto key generate rsa [ { general-keys | usage-keys } { label <word> | modulus <num:360-4096> | exportable }* ]
  cml: @rsa crypto key generate rsa { label <word> | modulus <num:360-4096> | exportable }*
  cml: @rsa crypto key generate ec keysize <num:256-521> [ label <word> ]
  @rsazero crypto key zeroize rsa
  ip ssh version # { 1 | 2 }
  ip ssh time-out # <num:1-120>
  ip ssh authentication-retries # <num:0-5>
  cml: ip ssh server algorithm { mac | encryption | kex | hostkey | authentication } # <word>+
  cml: ip ssh client algorithm { mac | encryption | kex } # <word>+
  cml: ip ssh source-interface # <if>
  cml: ip ssh rsa keypair-name # <word>
  cml: ip ssh dh min size # <num>
  cml: >raw ip ssh pubkey-chain
  cml: ip scp server enable
  ip http server
  ip http secure-server
  ip http authentication # { local | enable | aaa }
  ip http access-class # <word>
  ip ftp username # <word>
  ip ftp password # <line>
  ip ftp source-interface # <if>
  ip tftp source-interface # <if>
  ip route <ip> <ip:A.B.C.D> { <ip> | <if> [ <ip> ] | dhcp } { <num:1-255> | name <word> | permanent | tag <num> | track <num:1-1000> }*
  cml: ip route vrf <word> <ip> <ip:A.B.C.D> { <ip> | <if> [ <ip> ] } [ <num:1-255> ]
  ipv6 route <ip6prefix> { <ip6> | <if> [ <ip6> ] } [ <num:1-254> ]
  l3: both: ip routing
  ip default-gateway # <ip>
  ip default-network # <ip>
  ip classless
  ip subnet-zero
  both: ip cef [ distributed ]
  both: ipv6 cef
  store: ip source-route
  ip multicast-routing [ distributed ]
  ip forward-protocol { nd | udp <word> }
  ip flow-export version # <num:1-10>
  ip flow-export destination <ip> <num:1-65535>
  ip flow-export source # <if>
  ipv6 unicast-routing
  ip dhcp excluded-address <ip> [ <ip> ]
  >dhcp ip dhcp pool <word>
  switch: ip dhcp snooping
  switch: @vlanset ip dhcp snooping vlan <vlans>
  switch: store: ip dhcp snooping information option
  switch: store: ip dhcp snooping verify mac-address
  switch: ip dhcp snooping database # <word>
  cml: ip dhcp relay information trust-all
  switch: @vlanset ip arp inspection vlan <vlans>
  switch: ip arp inspection validate # { src-mac | dst-mac | ip }*
  switch: ip arp inspection filter <word> vlan <vlans>
  ip nat inside source list <word> # { interface <if> | pool <word> } [ overload ]
  cml: ip nat inside source route-map <word> # { interface <if> | pool <word> } [ overload ]
  ip nat inside source static <ip> { <ip> | interface <if> } { extendable | no-alias | redundancy <word> | mapping-id <num> }*
  ip nat inside source static { tcp | udp } <ip> <num:1-65535> { <ip> | interface <if> } <num:1-65535> [ extendable ]
  cml: ip nat inside source static network <ip> <ip> <ip:A.B.C.D>
  ip nat outside source static <ip> <ip> [ add-route ]
  ip nat outside source list <word> pool <word>
  ip nat pool <word> # <ip> <ip> { netmask <ip> | prefix-length <num:1-32> }
  ip nat translation timeout # <num>
  >nacl-std ip access-list standard <word>
  >nacl-ext ip access-list extended <word>
  cml: ip access-list resequence <word> <num> <num>
  @acl access-list <num:1-99> { remark <line> | ${STD} }
  @acl access-list <num:1300-1999> { remark <line> | ${STD} }
  @acl access-list <num:100-199> { remark <line> | ${EXT} }
  @acl access-list <num:2000-2699> { remark <line> | ${EXT} }
  >nacl6 ipv6 access-list <word>
  cml: @prefixlist ip prefix-list <word> [ seq <num> ] { permit | deny } <prefix> { ge <num:1-32> | le <num:1-32> }*
  cml: ip prefix-list <word> description <line>
  cml: ipv6 prefix-list <word> [ seq <num> ] { permit | deny } <ip6prefix> { ge <num:1-128> | le <num:1-128> }*
  cml: ip as-path access-list <num:1-500> { permit | deny } <line>
  cml: ip community-list { <num:1-500> | standard <word> | expanded <word> } { permit | deny } <word>+
  cml: ip bgp-community new-format
  cml: >route-map route-map <word> [ { permit | deny } ] [ <num:0-65535> ]
  l3: >ospf router ospf <num:1-65535> [ vrf <word> ]
  l3: >eigrp router eigrp <num:1-65535>
  l3: cml: >eigrp-named router eigrp <word>
  l3: >rip router rip
  l3: >bgp router bgp <asn>
  l3: cml: >ospfv3 router ospfv3 <num:1-65535>
  l3: >ospf6 ipv6 router ospf <num:1-65535>
  l3: >eigrp6 ipv6 router eigrp <num:1-65535>
  l3: >rip6 ipv6 router rip <word>
  >dhcp6 ipv6 dhcp pool <word>
  cml: ipv6 local pool <word> <ip6prefix> <num:0-128>
  ip local pool <word> # <ip> [ <ip> ]
  cml: ip dns server
  cml: ipv6 nat prefix <ip6prefix>
  ipv6 nat v4v6 source { <ip> <ip6> | list <word> pool <word> }
  ipv6 nat v6v4 source { <ip6> <ip> | list <word> { pool <word> | interface <if> } [ overload ] }
  ipv6 nat v6v4 pool <word> <ip> <ip> prefix-length <num:1-32>
  cml: nat64 <line>
  >keychain key chain <word>
  cml: >track track <num:1-1000> { interface <if> { line-protocol | ip routing } | ip sla <num> [ { reachability | state } ] | ip route <ip> <ip> { reachability | metric threshold } | list boolean { and | or } }
  cml: >ipsla ip sla <num>
  cml: ip sla schedule <num> # { life { forever | <num> } | start-time { now | <time> | pending | after <time> } | recurring | ageout <num> }*
  cml: ip sla responder
  @ifrange interface range <ifrange:IFNAME-RANGE>
  @interface interface <if>
  router: @interface interface <if> { point-to-point | multipoint }
  cml: @interface interface <if> type tunnel
  switch: @vlan vlan <vlans>
  switch: spanning-tree mode # { pvst | rapid-pvst }
  pt: router: spanning-tree mode # { pvst | rapid-pvst }
  cml: switch: spanning-tree mode # mst
  switch: spanning-tree vlan <vlans> # priority <num:0-61440>
  switch: spanning-tree vlan <vlans> # root { primary | secondary } [ diameter <num:2-7> ]
  switch: spanning-tree vlan <vlans> { hello-time | forward-time | max-age } # <num:1-40>
  switch: store: spanning-tree vlan <vlans>
  switch: store: spanning-tree extend system-id
  switch: spanning-tree portfast default
  switch: spanning-tree portfast bpduguard default
  switch: spanning-tree portfast bpdufilter default
  switch: cml: spanning-tree portfast edge default
  switch: cml: spanning-tree portfast edge bpduguard default
  switch: cml: spanning-tree portfast edge bpdufilter default
  switch: cml: spanning-tree loopguard default
  switch: cml: spanning-tree pathcost method # { long | short }
  switch: cml: >mst spanning-tree mst configuration
  switch: cml: spanning-tree mst <vlans> # priority <num:0-61440>
  switch: cml: spanning-tree mst <vlans> # root { primary | secondary }
  switch: @vtp vtp mode # { server | client | transparent }
  switch: cml: @vtp vtp mode # off
  switch: @vtp vtp domain # <word>
  switch: @vtp vtp password # <word> [ hidden ]
  switch: @vtp vtp version # { 1 | 2 }
  switch: cml: @vtp vtp version # 3
  switch: @vtp vtp pruning
  switch: errdisable recovery cause <word>
  switch: errdisable recovery interval # <num:30-86400>
  switch: port-channel load-balance # { src-ip | dst-ip | src-mac | dst-mac | src-dst-ip | src-dst-mac }
  switch: mls qos
  switch: mac address-table aging-time # <num>
  switch: mac address-table static <mac> vlan <num:1-4094> interface <if>
  switch: monitor session <num:1-66> { source | destination } { interface <ifrange> | vlan <vlans> | remote vlan <num> }
  switch: dot1x system-auth-control
  switch: sdm prefer <word>+
  ntp server <word> # { source <if> | prefer | key <num> | version <num:1-4> }*
  ntp peer <ip> # { source <if> | prefer | key <num> }*
  ntp master # [ <num:1-15> ]
  ntp authenticate
  ntp authentication-key <num> # { md5 | hmac-sha2-256 | hmac-sha1 } <word> [ <num> ]
  ntp trusted-key <num>
  ntp source # <if>
  ntp update-calendar
  cml: ntp access-group { peer | serve | serve-only | query-only } # <word>
  clock timezone # <word> <word:HOURS> [ <num:0-59> ]
  clock summer-time # <word> recurring [ <line> ]
  logging host <ip> [ transport <word> port <num> ]
  logging <ip>
  logging trap # [ { emergencies | alerts | critical | errors | warnings | notifications | informational | debugging | <num:0-7> } ]
  store: logging console [ { <num:0-7> | <word> } ]
  logging buffered # [ <num:8-2147483647> ] [ { emergencies | alerts | critical | errors | warnings | notifications | informational | debugging | <num:0-7> } ]
  logging monitor # [ <word> ]
  store: logging on
  logging userinfo
  logging facility # <word>
  logging source-interface # <if>
  logging origin-id # { hostname | ip | string <word> }
  snmp-server community <word> # { ro | rw | view <word> }* [ <word:ACL> ]
  snmp-server location # <line>
  snmp-server contact # <line>
  snmp-server host <ip> [ traps ] [ version { 1 | 2c | 3 { auth | noauth | priv } } ] <word>+
  snmp-server enable traps [ <word>+ ]
  cml: snmp-server group <word> { v1 | v2c | v3 { auth | noauth | priv } } { read <word> | write <word> | notify <word> | access <word> }*
  cml: snmp-server user <word> <word> v3 [ auth { md5 | sha } <word> [ priv { des | 3des | aes { 128 | 192 | 256 } } <word> ] ]
  cml: snmp-server view <word> <word> { included | excluded }
  cml: snmp-server trap-source # <if>
  cml: snmp-server ifindex persist
  aaa new-model
  aaa authentication login { default | <word> } # <word>+
  aaa authentication enable default # <word>+
  aaa authentication ppp { default | <word> } # <word>+
  aaa authentication dot1x default # <word>+
  aaa authorization { exec | network | commands <num:0-15> } { default | <word> } # <word>+
  aaa authorization console
  aaa authorization config-commands
  aaa accounting { exec | network | connection | system | commands <num:0-15> | dot1x } { default | <word> } # <word>+
  aaa session-id common
  cml: aaa server radius dynamic-author
  >aaa-group aaa group server { radius | tacacs+ } <word>
  >radius radius server <word>
  >radius tacacs server <word>
  radius-server host <ip> # { auth-port <num> | acct-port <num> | key <word> }*
  radius-server key # <line>
  tacacs-server host <ip> # { key <word> | single-connection }*
  tacacs-server key # <line>
  cml: radius-server { attribute <line> | vsa send [ <word> ] }
  ip radius source-interface # <if>
  ip tacacs source-interface # <if>
  login block-for # <num> attempts <num> within <num>
  login delay # <num:1-10>
  login quiet-mode access-class # <word>
  login on-failure [ log ]
  login on-success [ log ]
  security passwords min-length # <num:0-16>
  security authentication failure rate # <num> [ log ]
  cml: privilege { exec | configure | interface } level <num:0-15> <line>
  >view parser view <word> [ superview ]
  store: cdp run
  cdp timer # <num:5-254>
  cdp holdtime # <num:10-255>
  lldp run
  @line line { console | aux } <num:0-0>
  @line line vty <num:0-15> [ <num:1-15> ]
  >isakmp crypto isakmp policy <num:1-10000>
  crypto isakmp enable
  crypto isakmp key # [ { 0 | 6 } ] <word> address <ip> [ <ip> ]
  cml: crypto isakmp key # <word> hostname <word>
  crypto isakmp keepalive # <num> [ <num> ] [ { periodic | on-demand } ]
  >ike-group crypto isakmp client configuration group <word>
  cml: >raw crypto isakmp profile <word>
  cml: >raw crypto keyring <word>
  >trans crypto ipsec transform-set <word> # <word>+
  cml: >ipsecprof crypto ipsec profile <word>
  crypto ipsec security-association lifetime seconds # <num>
  >cmap crypto map <word> <num:1-65535> ipsec-isakmp
  crypto map <word> <num:1-65535> ipsec-isakmp dynamic <word>
  >cmap crypto map <word> <num:1-65535>
  crypto map <word> client { authentication list <word> | configuration address { respond | initiate } }
  crypto map <word> isakmp authorization list <word>
  crypto map <word> local-address <if>
  >cmap crypto dynamic-map <word> <num:1-65535>
  cml: >ike2prop crypto ikev2 proposal <word>
  cml: >ike2pol crypto ikev2 policy <word>
  cml: >ike2ring crypto ikev2 keyring <word>
  cml: >ike2prof crypto ikev2 profile <word>
  cml: >raw crypto ikev2 authorization policy <word>
  cml: crypto ikev2 dpd <num> <num> { periodic | on-demand }
  cml: >pki crypto pki trustpoint <word>
  cml: crypto pki { authenticate | enroll } <word>
  cml: >raw crypto pki certificate map <word> <num>
  cml: >raw crypto pki server <word>
  cml: crypto pki export <word> <line>
  cml: crypto pki import <word> <line>
  cml: >raw crypto ikev2 client flexvpn <word>
  cml: >raw redundancy
  cml: >raw application redundancy
  cml: >cm class-map type inspect [ { match-all | match-any } ] <word>
  >cm class-map [ { match-all | match-any } ] <word>
  cml: >pm policy-map type inspect <word>
  >pm policy-map <word>
  cml: >zone zone security <word>
  cml: >zonepair zone-pair security <word> source { self | <word> } destination { self | <word> }
  cml: >vrf vrf definition <word>
  cml: >raw ip vrf <word>
  cml: >raw archive
  cml: >raw event manager applet <word>
  cml: >raw flow { exporter | record | monitor } <word>
  license boot module <word> technology-package <word> [ disable ]
  license boot level <word>
  boot system <line>
  config-register # <word>
  cml: alias exec <word> # <line>
  frame-relay switching
  vpdn enable
  >raw vpdn-group <word>
  >raw bba-group pppoe { global | <word> }
  pt: router: >tel telephony-service
  pt: router: >edn ephone-dn <num:1-288> [ dual-line ]
  pt: router: >ephone ephone <num:1-100>
  >raw dial-peer voice <num> { voip | pots }
  >raw voice service voip
  cml: >raw voice register { global | dn <num> | pool <num> }
  pt: ptp mode <word>
`,
  },

  if: {
    prompt: "config-if",
    commands: `
  description # <line:LINE>
  @l3 ip address # <ip> <ip:A.B.C.D>
  @l3 ip address <ip> <ip:A.B.C.D> secondary
  @l3 ip address # { dhcp | negotiated }
  @shutdown shutdown
  mtu # <num:64-18000>
  bandwidth # <num:1-10000000>
  delay # <num:1-16777215>
  clock rate # <num>
  duplex # { auto | full | half }
  speed # { auto | 10 | 100 | 1000 }
  negotiation auto
  media-type # <word>
  both: keepalive [ <num> ] [ <num> ]
  load-interval # <num>
  store: cdp enable
  store: lldp transmit
  store: lldp receive
  switch: @switchport switchport
  switch: switchport mode # access
  switch: @trunkmode switchport mode # trunk
  switch: switchport mode # dynamic { auto | desirable }
  switch: cml: switchport mode # private-vlan { host | promiscuous }
  switch: switchport nonegotiate
  switch: @accessvlan switchport access vlan # <num:1-4094>
  switch: @accessvlan switchport voice vlan # <num:1-4094>
  switch: l3: switchport trunk encapsulation # { dot1q | isl | negotiate }
  switch: switchport trunk native vlan # <num:1-4094>
  switch: @allowed switchport trunk allowed vlan # { <vlans> | all | none | add <vlans> | remove <vlans> | except <vlans> }
  switch: switchport trunk pruning vlan # { <vlans> | none }
  switch: switchport port-security
  switch: switchport port-security maximum # <num:1-8192>
  switch: switchport port-security violation # { protect | restrict | shutdown }
  switch: switchport port-security mac-address <mac>
  switch: switchport port-security mac-address sticky [ <mac> ]
  switch: switchport port-security aging time # <num:0-1440>
  switch: switchport port-security aging type # { absolute | inactivity }
  switch: cml: switchport protected
  switch: cml: switchport block { multicast | unicast }
  @channel channel-group # <num:1-255> mode { on | active | passive | auto | desirable } [ non-silent ]
  switch: channel-protocol # { lacp | pagp }
  switch: cml: lacp port-priority # <num>
  switch: cml: lacp rate # { fast | normal }
  switch: spanning-tree portfast # [ { disable | trunk } ]
  switch: cml: spanning-tree portfast # edge [ trunk ]
  switch: spanning-tree bpduguard # { enable | disable }
  switch: spanning-tree bpdufilter # { enable | disable }
  switch: spanning-tree guard # { root | loop | none }
  switch: spanning-tree cost # <num>
  switch: spanning-tree port-priority # <num:0-240>
  switch: spanning-tree vlan <vlans> { cost | port-priority } # <num>
  switch: spanning-tree link-type # { point-to-point | shared }
  switch: storm-control { broadcast | multicast | unicast } level # <word> [ <word> ]
  switch: storm-control action # { shutdown | trap }
  switch: ip dhcp snooping trust
  switch: ip dhcp snooping limit rate # <num>
  switch: ip arp inspection trust
  switch: ip arp inspection limit rate # <num>
  switch: cml: ip verify source [ port-security ]
  switch: dot1x pae { authenticator | supplicant | both }
  switch: dot1x port-control # { auto | force-authorized | force-unauthorized }
  switch: authentication port-control # { auto | force-authorized | force-unauthorized }
  switch: cml: authentication <line>
  switch: cml: mab
  switch: mls qos trust # [ { cos | dscp | device <word> } ]
  @encap encapsulation # dot1Q <num:1-4094> [ native ]
  encapsulation # { ppp | hdlc | frame-relay [ ietf ] }
  frame-relay map ip <ip> <num:16-1007> [ broadcast ] [ { cisco | ietf } ]
  frame-relay interface-dlci <num:16-1007>
  frame-relay lmi-type # { ansi | cisco | q933a }
  store: frame-relay inverse-arp
  ppp authentication # { chap | pap }*
  ppp chap hostname # <word>
  ppp chap password # [ { 0 | 7 } ] <word>
  ppp pap sent-username # <word> password [ { 0 | 7 } ] <word>
  ppp multilink
  ppp ipcp dns request
  pppoe enable [ group <word> ]
  pppoe-client dial-pool-number # <num:1-255>
  dialer pool # <num:1-255>
  dialer-group # <num:1-255>
  dialer persistent
  peer default ip address pool <word>
  ip helper-address <ip>
  ip nat { inside | outside }
  ip access-group <word> { in | out }
  ip mtu # <num:68-9216>
  ip tcp adjust-mss # <num:500-1460>
  ip unnumbered # <if>
  store: ip proxy-arp
  store: ip redirects
  store: ip unreachables
  store: ip split-horizon [ eigrp <num:1-65535> ]
  store: ip route-cache [ cef ]
  ip directed-broadcast
  ip virtual-reassembly { in | out }*
  ip summary-address eigrp <num:1-65535> <ip> <ip> # [ <num:1-255> ]
  ip summary-address rip <ip> <ip>
  ip hello-interval eigrp <num:1-65535> # <num:1-65535>
  ip hold-time eigrp <num:1-65535> # <num:1-65535>
  ip bandwidth-percent eigrp <num:1-65535> # <num:1-999999>
  ip authentication mode eigrp <num:1-65535> md5
  ip authentication key-chain eigrp <num:1-65535> # <word>
  store: ip next-hop-self eigrp <num:1-65535>
  ip rip { send | receive } version # { 1 | 2 }*
  ip rip authentication mode # { md5 | text }
  ip rip authentication key-chain # <word>
  ip ospf <num:1-65535> # area { <num> | <ip> }
  ip ospf cost # <num:1-65535>
  ip ospf priority # <num:0-255>
  ip ospf hello-interval # <num:1-65535>
  ip ospf dead-interval # <num:1-65535>
  ip ospf network # { broadcast | non-broadcast | point-to-point | point-to-multipoint [ non-broadcast ] }
  ip ospf authentication # [ { message-digest | null } ]
  ip ospf authentication-key # [ { 0 | 7 } ] <line>
  ip ospf message-digest-key <num:1-255> md5 # [ { 0 | 7 } ] <line>
  cml: ip ospf mtu-ignore
  cml: ip policy route-map # <word>
  cml: ip verify unicast { source reachable-via { rx | any } | reverse-path }
  ip pim { sparse-mode | dense-mode | sparse-dense-mode }
  cml: ip igmp <line>
  cml: ip flow { ingress | egress }
  cml: ip flow monitor <word> { input | output }
  cml: ip nhrp authentication # <word>
  cml: ip nhrp network-id # <num>
  cml: ip nhrp holdtime # <num>
  cml: ip nhrp map multicast { dynamic | <ip> | <ip6> }
  cml: ip nhrp map <ip> { <ip> | <ip6> }
  cml: redundancy { rii <num> | asymmetric-routing enable | group <num> ip <ip> <line> }
  cml: ip nhrp nhs <ip> [ nbma <ip> [ multicast ] ]
  cml: ip nhrp redirect
  cml: ip nhrp shortcut
  cml: ip nhrp registration no-unique
  ipv6 address <ip6prefix> [ { eui-64 | anycast } ]
  ipv6 address <ip6> link-local
  ipv6 address { autoconfig [ default ] | dhcp }
  ipv6 enable
  ipv6 mtu # <num>
  ipv6 ospf <num:1-65535> # area { <num> | <ip> }
  ipv6 ospf cost # <num>
  ipv6 ospf priority # <num:0-255>
  ipv6 ospf network # { broadcast | point-to-point | non-broadcast | point-to-multipoint }
  ipv6 eigrp <num:1-65535>
  ipv6 rip <word> enable
  ipv6 rip <word> default-information { originate | only }
  ipv6 nd managed-config-flag
  ipv6 nd other-config-flag
  ipv6 nd ra suppress [ all ]
  ipv6 nd prefix <ip6prefix> <word>+
  ipv6 dhcp server <word> [ rapid-commit ]
  ipv6 dhcp relay destination <ip6> [ <if> ]
  ipv6 dhcp client pd <word>
  ipv6 traffic-filter <word> { in | out }
  ipv6 nat
  cml: nat64 enable
  cml: ospfv3 <num:1-65535> { ipv4 | ipv6 } # area <num>
  cml: ospfv3 network # { broadcast | point-to-point }
  standby version # { 1 | 2 }
  standby [ <num:0-4095> ] ip # [ <ip> ]
  standby [ <num:0-4095> ] ipv6 # { autoconfig | <ip6> | <ip6prefix> }
  standby [ <num:0-4095> ] priority # <num:0-255>
  standby [ <num:0-4095> ] preempt # [ delay { minimum <num> | reload <num> | sync <num> }* ]
  standby [ <num:0-4095> ] timers # { <num> | msec <num> } { <num> | msec <num> }
  standby [ <num:0-4095> ] track <num:1-1000> # { decrement <num:1-255> | shutdown }
  standby [ <num:0-4095> ] track <if> # [ <num:1-255> ]
  standby [ <num:0-4095> ] authentication # { md5 key-string <word> | text <word> | <word> }
  standby [ <num:0-4095> ] name # <word>
  cml: vrrp <num:1-255> ip # <ip>
  cml: vrrp <num:1-255> priority # <num:1-254>
  cml: store: vrrp <num:1-255> preempt
  cml: vrrp <num:1-255> authentication # <line>
  cml: vrrp <num:1-255> track <num:1-1000> # [ decrement <num:1-255> ]
  cml: glbp <num:0-1023> ip # [ <ip> ]
  cml: glbp <num:0-1023> priority # <num:1-255>
  cml: glbp <num:0-1023> preempt
  cml: glbp <num:0-1023> load-balancing # { round-robin | weighted | host-dependent }
  cml: glbp <num:0-1023> authentication # <line>
  tunnel source # { <if> | <ip> | <ip6> }
  tunnel destination # { <ip> | dynamic | <ip6> }
  tunnel mode # { gre ip | ipv6ip [ { 6to4 | isatap | auto-tunnel } ] | gre ipv6 }
  cml: tunnel mode # { gre multipoint [ ipv6 ] | ipsec { ipv4 | ipv6 } | ipv6ip 6rd }
  tunnel key # <num>
  cml: tunnel protection ipsec profile # <word> [ shared ]
  cml: tunnel 6rd prefix # <ip6prefix>
  cml: tunnel 6rd ipv4 prefix-len # <num:0-31>
  cml: tunnel 6rd br # <ip>
  crypto map # <word>
  cml: zone-member security # <word>
  service-policy { input | output } # <word>
  cml: vrf forwarding # <word>
  snmp trap link-status
  fair-queue
  auto qos voip [ <word> ]
  cml: bfd interval <num> min_rx <num> multiplier <num>
  cml: carrier-delay # <num>
  @exit exit
`,
  },

  ospf: {
    prompt: "config-router",
    commands: `
  router-id # <ip>
  network <ip> <ip:A.B.C.D> # area { <num> | <ip> }
  ${PASSIVE}
  ${DEFINFO}
  redistribute ${REDIST} # ${REDIST_OPT}
  area { <num> | <ip> } stub # [ no-summary ]
  area { <num> | <ip> } nssa # { no-summary | default-information-originate | no-redistribution }*
  area { <num> | <ip> } authentication # [ message-digest ]
  area { <num> | <ip> } range <ip> <ip> # [ { advertise | not-advertise } ] [ cost <num> ]
  area { <num> | <ip> } virtual-link <ip> [ <line> ]
  area { <num> | <ip> } default-cost # <num>
  area { <num> | <ip> } filter-list prefix <word> { in | out }
  auto-cost reference-bandwidth # <num>
  store: log-adjacency-changes [ detail ]
  summary-address <ip> <ip> [ not-advertise ]
  maximum-paths # <num:1-32>
  default-metric # <num>
  distance # <num:1-255>
  distance ospf # { external <num:1-255> | inter-area <num:1-255> | intra-area <num:1-255> }*
  ${DISTRIBUTE}
  neighbor <ip> [ <line> ]
  max-metric router-lsa [ on-startup <num> ]
  timers throttle { spf | lsa } # <num> <num> <num>
  @exit exit
`,
  },
  ospf6: {
    prompt: "config-rtr",
    commands: `
  router-id # <ip>
  ${PASSIVE}
  ${DEFINFO}
  redistribute ${REDIST} # ${REDIST_OPT}
  area { <num> | <ip> } stub # [ no-summary ]
  area { <num> | <ip> } nssa
  area { <num> | <ip> } range <ip6prefix>
  store: log-adjacency-changes [ detail ]
  auto-cost reference-bandwidth # <num>
  @exit exit
`,
  },
  ospfv3: {
    prompt: "config-router",
    commands: `
  router-id # <ip>
  ${PASSIVE}
  area { <num> | <ip> } authentication ipsec spi <num> { md5 | sha1 } <word>
  area { <num> | <ip> } stub # [ no-summary ]
  area { <num> | <ip> } nssa
  store: log-adjacency-changes [ detail ]
  auto-cost reference-bandwidth # <num>
  >ospfv3-af address-family { ipv4 | ipv6 } unicast [ vrf <word> ]
  @exit exit
`,
  },
  "ospfv3-af": {
    prompt: "config-router-af",
    commands: `
  router-id # <ip>
  ${PASSIVE}
  ${DEFINFO}
  redistribute ${REDIST} # ${REDIST_OPT}
  area { <num> | <ip> } range <ip6prefix>
  @exit exit-address-family
  @exit exit
`,
  },
  eigrp: {
    prompt: "config-router",
    commands: `
  network <ip> [ <ip:A.B.C.D> ]
  store: auto-summary
  eigrp router-id # <ip>
  eigrp stub # { connected | static | summary | receive-only | redistributed }*
  store: eigrp log-neighbor-changes
  ${PASSIVE}
  neighbor <ip> <if>
  ${EIGRP_TOP}
  @exit exit
`,
  },
  eigrp6: {
    prompt: "config-rtr",
    commands: `
  eigrp router-id # <ip>
  router-id # <ip>
  shutdown
  ${PASSIVE}
  redistribute ${REDIST} # ${REDIST_OPT}
  @exit exit
`,
  },
  "eigrp-named": {
    prompt: "config-router",
    commands: `
  >eigrp-af address-family ${AFI} autonomous-system <num:1-65535>
  shutdown
  @exit exit
`,
  },
  "eigrp-af": {
    prompt: "config-router-af",
    commands: `
  network <ip> [ <ip:A.B.C.D> ]
  eigrp router-id # <ip>
  eigrp stub # { connected | static | summary | receive-only | redistributed }*
  neighbor { <ip> | <ip6> } <if>
  metric weights # <num>+
  >eigrp-if af-interface { default | <if> }
  >eigrp-top topology { base | <word> }
  shutdown
  @exit exit-address-family
  @exit exit
`,
  },
  "eigrp-if": {
    prompt: "config-router-af-interface",
    commands: `
  both: passive-interface
  hello-interval # <num:1-65535>
  hold-time # <num:1-65535>
  store: split-horizon
  store: next-hop-self
  summary-address { <ip> <ip> | <prefix> | <ip6prefix> } [ <num:1-255> ]
  authentication mode # { md5 | hmac-sha-256 <line> }
  authentication key-chain # <word>
  bandwidth-percent # <num>
  shutdown
  @exit exit-af-interface
  @exit exit
`,
  },
  "eigrp-top": {
    prompt: "config-router-af-topology",
    commands: `
  ${EIGRP_TOP}
  store: auto-summary
  @exit exit-af-topology
  @exit exit
`,
  },
  rip: {
    prompt: "config-router",
    commands: `
  version # { 1 | 2 }
  network <ip>
  store: auto-summary
  ${PASSIVE}
  default-information originate
  redistribute ${REDIST} # ${REDIST_OPT}
  default-metric # <num:1-16>
  timers basic # <num> <num> <num> <num>
  distance # <num:1-255>
  maximum-paths # <num:1-32>
  neighbor <ip>
  ${DISTRIBUTE}
  store: validate-update-source
  @exit exit
`,
  },
  rip6: {
    prompt: "config-rtr",
    commands: `
  redistribute ${REDIST} # ${REDIST_OPT}
  maximum-paths # <num>
  @exit exit
`,
  },
  bgp: {
    prompt: "config-router",
    commands: `
  bgp router-id # <ip>
  store: bgp log-neighbor-changes
  cml: store: bgp default ipv4-unicast
  cml: bgp asnotation dot
  cml: bgp default local-preference # <num>
  cml: bgp cluster-id # <word>
  cml: bgp confederation { identifier <asn> | peers <word>+ }
  cml: bgp bestpath <line>
  cml: bgp always-compare-med
  cml: bgp deterministic-med
  cml: bgp listen range <prefix> peer-group <word>
  cml: timers bgp # <num> <num>
  ${BGP_AF}
  cml: >bgp-af address-family ${AFI}
  @exit exit
`,
  },
  "bgp-af": {
    prompt: "config-router-af",
    commands: `
  ${BGP_AF}
  @exit exit-address-family
  @exit exit
`,
  },

  line: {
    prompt: "config-line",
    commands: `
  password # [ { 0 | 7 } ] <line:LINE>
  both: @login login # [ { local | authentication { default | <word> } } ]
  transport input # { all | none | ssh | telnet }*
  transport output # { all | none | ssh | telnet }*
  transport preferred # { none | ssh | telnet }
  exec-timeout # <num:0-35791> [ <num:0-2147483> ]
  logging synchronous
  access-class <word> { in | out } [ vrf-also ]
  ipv6 access-class <word> { in | out }
  privilege level # <num:0-15>
  store: exec
  length # <num:0-512>
  width # <num:0-512>
  history size # <num:0-256>
  session-timeout # <num>
  authorization exec # { default | <word> }
  accounting exec # { default | <word> }
  stopbits # { 1 | 1.5 | 2 }
  speed # <num>
  flowcontrol # { none | software | hardware }
  motd-banner
  autocommand # <line>
  @exit exit
`,
  },
  vlan: {
    prompt: "config-vlan",
    commands: `
  name # <word>
  state # { active | suspend }
  shutdown
  cml: private-vlan { primary | community | isolated | association <vlans> }
  cml: remote-span
  @exit exit
`,
  },
  dhcp: {
    prompt: "dhcp-config",
    commands: `
  network # <ip> [ <word:/nn or A.B.C.D> ]
  default-router # <ip>+
  dns-server # <ip>+
  domain-name # <word>
  lease # { infinite | <num:0-365> [ <num:0-23> ] [ <num:0-59> ] }
  option <num:0-254> # { ip <ip>+ | ascii <line> | hex <word> }
  netbios-name-server # <ip>+
  netbios-node-type # <word>
  next-server # <ip>
  bootfile # <word>
  host # <ip> [ <word> ]
  hardware-address # <mac>
  client-identifier # <word>
  client-name # <word>
  import all
  update arp
  @exit exit
`,
  },
  dhcp6: {
    prompt: "config-dhcpv6",
    commands: `
  address prefix <ip6prefix> [ lifetime <word> <word> ]
  prefix-delegation pool <word>
  dns-server <ip6>
  domain-name # <word>
  @exit exit
`,
  },
  "nacl-std": {
    prompt: "config-std-nacl",
    commands: `
  @ace <num:1-2147483647> ${STD}
  @ace ${STD}
  @ace remark <line>
  @exit exit
`,
  },
  "nacl-ext": {
    prompt: "config-ext-nacl",
    commands: `
  @ace <num:1-2147483647> ${EXT}
  @ace ${EXT}
  @ace remark <line>
  @exit exit
`,
  },
  nacl6: {
    prompt: "config-ipv6-acl",
    commands: `
  { permit | deny } <word> { any | host <ip6> | <ip6prefix> } [ { eq | gt | lt } <word> ] { any | host <ip6> | <ip6prefix> } [ { eq | gt | lt } <word> ] { established | log | echo-request | echo-reply | nd-na | nd-ns | router-advertisement | router-solicitation }*
  remark <line>
  @exit exit
`,
  },
  "route-map": {
    prompt: "config-route-map",
    commands: `
  match ip address # [ prefix-list ] <word>+
  match ipv6 address # [ prefix-list ] <word>+
  match ip next-hop # [ prefix-list ] <word>+
  match tag # <num>+
  match interface # <if>
  match as-path # <num>+
  match community # <word>+
  match metric # <num>
  match route-type # { internal | external [ { type-1 | type-2 } ] | local }
  match length # <num> <num>
  set metric # { <num>+ | <word> }
  set metric-type # { type-1 | type-2 | internal | external }
  set tag # <num>
  set local-preference # <num>
  set weight # <num:0-65535>
  set origin # { igp | incomplete | egp <num> }
  set as-path prepend # <asn>+
  set community # <word>+
  set ip next-hop # { verify-availability [ <ip> <num> track <num> ] | peer-address | <ip>+ }
  set ip default next-hop # <ip>+
  set ip precedence # <word>
  set interface # <if>
  set level # <word>
  continue # [ <num> ]
  description # <line>
  @exit exit
`,
  },
  keychain: {
    prompt: "config-keychain",
    commands: `
  >key key <num>
  @exit exit
`,
  },
  key: {
    prompt: "config-keychain-key",
    commands: `
  key-string # [ { 0 | 7 } ] <line>
  accept-lifetime # <line>
  send-lifetime # <line>
  cryptographic-algorithm # <word>
  @exit exit
`,
  },
  track: {
    prompt: "config-track",
    commands: `
  delay # { up <num> | down <num> }*
  object <num:1-1000> [ not ]
  @exit exit
`,
  },
  ipsla: {
    prompt: "config-ip-sla",
    commands: `
  >ipsla-echo icmp-echo <word> [ { source-ip <ip> | source-interface <if> } ]
  >ipsla-echo udp-jitter <ip> <num> [ source-ip <ip> ]
  >ipsla-echo tcp-connect <ip> <num>
  @exit exit
`,
  },
  "ipsla-echo": {
    prompt: "config-ip-sla-echo",
    commands: `
  frequency # <num:1-604800>
  timeout # <num>
  threshold # <num>
  tag # <line>
  @exit exit
`,
  },
  mst: {
    prompt: "config-mst",
    commands: `
  name # <word>
  revision # <num:0-65535>
  instance <num:0-4094> vlan # <vlans>
  @exit exit
`,
  },
  "aaa-group": {
    prompt: "config-sg-radius",
    commands: `
  server name <word>
  server <ip> { auth-port <num> | acct-port <num> }*
  ip radius source-interface # <if>
  ip tacacs source-interface # <if>
  @exit exit
`,
  },
  radius: {
    prompt: "config-radius-server",
    commands: `
  address ipv4 # <ip> { auth-port <num> | acct-port <num> }*
  address ipv6 # <ip6> { auth-port <num> | acct-port <num> }*
  key # [ { 0 | 7 } ] <line>
  timeout # <num>
  retransmit # <num>
  single-connection
  port # <num>
  @exit exit
`,
  },
  view: {
    prompt: "config-view",
    commands: `
  secret # [ { 0 | 5 } ] <line>
  commands { exec | configure | interface } { include | exclude | include-exclusive } [ all ] <line>
  view <word>
  @exit exit
`,
  },
  isakmp: {
    prompt: "config-isakmp",
    commands: `
  encryption # { aes [ { 128 | 192 | 256 } ] | 3des | des }
  hash # { sha | md5 | sha256 | sha384 | sha512 }
  authentication # { pre-share | rsa-sig | rsa-encr }
  group # { 1 | 2 | 5 | 14 | 15 | 16 | 19 | 20 | 21 | 24 }
  lifetime # <num:60-86400>
  @exit exit
`,
  },
  "ike-group": {
    prompt: "config-isakmp-group",
    commands: `
  key # <word>
  pool # <word>
  dns # <ip> [ <ip> ]
  domain # <word>
  acl # <word>
  netmask # <ip>
  wins # <ip>
  @exit exit
`,
  },
  trans: {
    prompt: "cfg-crypto-trans",
    commands: `
  mode # { tunnel | transport [ require ] }
  @exit exit
`,
  },
  ipsecprof: {
    prompt: "ipsec-profile",
    commands: `
  set transform-set # <word>+
  set ikev2-profile # <word>
  set isakmp-profile # <word>
  set pfs # [ <word> ]
  set security-association lifetime # { seconds <num> | kilobytes <num> }
  @exit exit
`,
  },
  cmap: {
    prompt: "config-crypto-map",
    commands: `
  set peer # <ip> [ default ]
  set transform-set # <word>+
  set ikev2-profile # <word>
  set isakmp-profile # <word>
  set pfs # [ <word> ]
  set security-association lifetime # { seconds <num> | kilobytes <num> }
  match address # <word>
  reverse-route [ static ]
  description # <line>
  @exit exit
`,
  },
  ike2prop: {
    prompt: "config-ikev2-proposal",
    commands: `
  encryption # <word>+
  integrity # <word>+
  prf # <word>+
  group # <num>+
  @exit exit
`,
  },
  ike2pol: {
    prompt: "config-ikev2-policy",
    commands: `
  proposal # <word>
  match { fvrf { any | <word> } | address local <ip> }
  @exit exit
`,
  },
  ike2ring: {
    prompt: "config-ikev2-keyring",
    commands: `
  >ike2peer peer <word>
  @exit exit
`,
  },
  ike2peer: {
    prompt: "config-ikev2-keyring-peer",
    commands: `
  address # { <ip> [ <ip> ] | <ip6prefix> }
  hostname # <word>
  identity # { address <ip> | fqdn <word> | key-id <word> }
  pre-shared-key # [ { 0 | 6 } ] <word>
  pre-shared-key { local | remote } # [ { 0 | 6 } ] <word>
  @exit exit
`,
  },
  ike2prof: {
    prompt: "config-ikev2-profile",
    commands: `
  match identity remote { any | address <ip> [ <ip> ] | fqdn [ domain ] <word> | email <word> | key-id <word> }
  match certificate <word>
  match address local <ip>
  match fvrf { any | <word> }
  identity local # { address <ip> | fqdn <word> | dn | email <word> | key-id <word> }
  authentication { local | remote } # { pre-share [ key <word> ] | rsa-sig | ecdsa-sig | eap [ query-identity ] }
  keyring local # <word>
  pki trustpoint <word>
  lifetime # <num>
  dpd # <num> <num> { periodic | on-demand }
  aaa authorization <line>
  aaa authentication <line>
  virtual-template # <num>
  @exit exit
`,
  },
  pki: {
    prompt: "ca-trustpoint",
    commands: `
  enrollment # { url <word> | terminal [ pem ] | selfsigned }
  subject-name # <line>
  revocation-check # <word>+
  rsakeypair # <word> [ <num> ] [ exportable ]
  eckeypair # <word>
  subject-alt-name # <word>
  hash # <word>
  eku request <word>+
  fqdn # <word>
  serial-number [ none ]
  ip-address # <word>
  auto-enroll # [ <num> ] [ regenerate ]
  @exit exit
`,
  },
  cm: {
    prompt: "config-cmap",
    commands: `
  match protocol <word> [ <line> ]
  match access-group { name <word> | <num:1-2699> }
  match any
  match class-map <word>
  match not <line>
  match ip { dscp <word>+ | precedence <word>+ | rtp <num> <num> }
  match dscp <word>+
  match cos <num>+
  match input-interface <if>
  description # <line>
  @exit exit
`,
  },
  pm: {
    prompt: "config-pmap",
    commands: `
  cml: >pmc class type inspect { class-default | <word> }
  >pmc class { class-default | <word> }
  description # <line>
  @exit exit
`,
  },
  pmc: {
    prompt: "config-pmap-c",
    commands: `
  cml: inspect # [ <word> ]
  cml: pass [ log ]
  drop [ log ]
  police <line>
  priority # { percent <num:1-100> | <num> }
  bandwidth # { percent <num:1-100> | remaining percent <num:1-100> | <num> }
  shape average # <num>
  set { dscp | ip dscp | precedence | ip precedence | cos } # <word>
  fair-queue [ <num> ]
  queue-limit # <num> [ packets ]
  random-detect [ <word> ]
  service-policy # <word>
  @exit exit
`,
  },
  zone: {
    prompt: "config-sec-zone",
    commands: `
  description # <line>
  @exit exit
`,
  },
  zonepair: {
    prompt: "config-sec-zone-pair",
    commands: `
  service-policy type inspect # <word>
  description # <line>
  @exit exit
`,
  },
  vrf: {
    prompt: "config-vrf",
    commands: `
  rd # <word>
  route-target { import | export | both } <word>
  description # <line>
  >vrf-af address-family { ipv4 | ipv6 }
  @exit exit
`,
  },
  "vrf-af": {
    prompt: "config-vrf-af",
    commands: `
  route-target { import | export | both } <word>
  @exit exit-address-family
  @exit exit
`,
  },
  tel: {
    prompt: "config-telephony",
    commands: `
  max-ephones # <num:1-42>
  max-dn # <num:1-144>
  ip source-address # <ip> [ port <num:2000-9999> ]
  auto assign <num> to <num>
  auto-reg-ephone
  create cnf-files
  keepalive # <num>
  system message # <line>
  max-conferences # <num> [ gain <num> ]
  transfer-system # <word>
  @exit exit
`,
  },
  edn: {
    prompt: "config-ephone-dn",
    commands: `
  number # <word> [ secondary <word> ]
  name # <line>
  label # <line>
  description # <line>
  call-forward { all | busy } # <word>
  call-forward noan # <word> timeout <num>
  intercom <word> [ <line> ]
  preference # <num>
  huntstop
  @exit exit
`,
  },
  ephone: {
    prompt: "config-ephone",
    commands: `
  mac-address # <mac>
  type # <word>
  button # <word>+
  device-security-mode # { none | authenticated | encrypted }
  username # <word> [ password <word> ]
  keepalive # <num>
  @exit exit
`,
  },
  raw: {
    prompt: "config-sub",
    raw: true,
    commands: `
  @exit exit
`,
  },
};

const ANY_SECRET = "enable (?:secret|password)|password|key|pre-shared-key(?: \\w+)?|key-string|neighbor \\S+ password|ppp chap password|ip ospf authentication-key|ip ospf message-digest-key \\d+ md5|secret";

/** 같은 뜻인 다른 표기를 하나로 (정규화된 줄에 적용) */
export const ALIASES: [RegExp, string][] = [
  [/^ip domain name\b/, "ip domain-name"],
  [/^ip domain lookup\b/, "ip domain-lookup"],
  [/^logging (\d+\.\d)/, "logging host $1"],
  [new RegExp(`^(${ANY_SECRET}) 0 `), "$1 "],
  [/^address-family (ipv4|ipv6) (?=autonomous|vrf)/, "address-family $1 unicast "],
];

/** 패턴의 # 만으로 표현하기 어려운 "같은 설정" 판정. 같은 문자열이 나오면 서로 교체된다 */
export function identity(line: string, key: string): string {
  let m: RegExpMatchArray | null;
  if ((m = line.match(/^ip access-group \S+ (in|out)$/))) return `ip access-group:${m[1]}`;
  if ((m = line.match(/^(ipv6 traffic-filter|access-class|ipv6 access-class) \S+ (in|out)/))) return `${m[1]}:${m[2]}`;
  if ((m = line.match(/^neighbor (\S+) (route-map|prefix-list|distribute-list|filter-list) \S+ (in|out)$/))) return m.slice(1).join(":");
  if (/^enable algorithm-type \w+ secret/.test(line)) return "enable secret";
  if (/^ip nat (inside|outside)$/.test(line)) return "ip nat";
  return key;
}
