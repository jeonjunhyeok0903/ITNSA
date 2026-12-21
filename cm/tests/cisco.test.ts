import { describe, expect, it } from "vitest";
import { expandItems, grade, sameLine, simAt, startSim } from "@/core/engine";
import type { Problem } from "@/core/types";
import { createCisco, IosDevice, usedInterfaces } from "@/modules/cisco";
import { expandVlans, formatVlans, normalizeIp6 } from "@/modules/cisco/grammar";

const dev = (platform: "cml" | "pt" = "cml", device = "router", ...lines: string[]) => {
  const d = new IosDevice(platform, device);
  run(d, ...lines);
  return d;
};
const run = (d: IosDevice, ...lines: string[]) => lines.map((l) => d.exec(l)).at(-1) ?? "";
const conf = (platform: "cml" | "pt", device: string, ...lines: string[]) => dev(platform, device, "enable", "configure terminal", ...lines);
const cfg = (d: IosDevice) => d.exec("do show running-config");

describe("IOS 모드와 프롬프트", () => {
  it("모드를 오갈 때 프롬프트가 바뀐다", () => {
    const d = dev();
    expect(d.prompt()).toBe("Router>");
    run(d, "en");
    expect(d.prompt()).toBe("Router#");
    run(d, "conf t", "host R1");
    expect(d.prompt()).toBe("R1(config)#");
    run(d, "int g0/0");
    expect(d.prompt()).toBe("R1(config-if)#");
    run(d, "router ospf 1"); // 하위 모드에서 전역 명령
    expect(d.prompt()).toBe("R1(config-router)#");
    run(d, "exit");
    expect(d.prompt()).toBe("R1(config)#");
    run(d, "line vty 0 4", "end");
    expect(d.prompt()).toBe("R1#");
  });
  it("서브인터페이스·range 프롬프트", () => {
    const d = conf("cml", "router", "int g0/0.10");
    expect(d.prompt()).toBe("Router(config-subif)#");
    const s = conf("cml", "switch", "int range g0/0 - 3 , g1/0");
    expect(s.prompt()).toBe("Switch(config-if-range)#");
  });
  it("Ctrl+Z는 입력한 줄을 실행하고 빠져나온다", () => {
    const d = conf("cml", "router", "int g0/0");
    d.ctrlZ("description WAN");
    expect(d.prompt()).toBe("Router#");
    expect(d.exec("show running-config interface g0/0")).toContain(" description WAN");
  });
});

describe("IOS 오류 메시지", () => {
  it("잘못된 입력 위치를 ^로 가리킨다", () => {
    const d = conf("cml", "router", "int g0/0");
    const out = d.exec("ip addres 1.1.1.1 255.255.255.0"); // 고유 약어라 통과
    expect(out).toBe("");
    const bad = d.exec("ip address 1.1.1.x 255.255.255.0");
    expect(bad).toContain("% Invalid input detected at '^' marker.");
    expect(bad.split("\n")[0].indexOf("^")).toBe("Router(config-if)#".length + "ip address ".length);
    expect(d.failed).toBe(true);
  });
  it("불완전·모호한 명령", () => {
    const d = conf("cml", "router");
    expect(d.exec("hostname")).toBe("% Incomplete command.\n");
    run(d, "end");
    expect(d.exec("co")).toContain("% Ambiguous command:");
  });
  it("없는 exec 명령은 도메인 조회를 시도하고, no ip domain-lookup이면 바로 끝난다", () => {
    const d = dev("cml", "router", "enable");
    expect(d.exec("asdf")).toContain('Translating "asdf"...domain server');
    run(d, "conf t", "no ip domain-lookup", "end");
    expect(d.exec("asdf")).not.toContain("domain server");
  });
  it("show는 설정 모드에서 do 없이는 안 된다", () => {
    const d = conf("cml", "router");
    expect(d.exec("show version")).toContain("% Invalid input");
    expect(d.exec("do sh ver")).toContain("Cisco IOS Software");
  });
});

describe("도움말과 자동완성", () => {
  const d = conf("cml", "router");
  it("? 로 이어질 단어를 보여준다", () => {
    expect(d.help("ho")).toContain("hostname");
    const out = d.help("router ")!;
    for (const w of ["ospf", "eigrp", "bgp", "rip"]) expect(out).toContain(w);
    expect(d.help("router ospf ")).toContain("<1-65535>");
    expect(d.help("ip routing ")).toContain("<cr>");
  });
  it("Tab은 유일할 때만 완성한다", () => {
    expect(d.complete("hostn").line).toBe("hostname ");
    expect(d.complete("int").line).toBe("interface ");
    expect(d.complete("interface gig").line).toBe("interface GigabitEthernet");
    expect(d.complete("ip d").line).toBe("ip d");
    expect(d.complete("do sh").line).toBe("do show ");
  });
});

describe("running-config", () => {
  it("입력한 설정이 정규화돼 보인다", () => {
    const d = conf("cml", "router", "ho R1", "int g0/0", "ip add 10.0.0.1 255.255.255.0", "no sh", "des LAN", "router ospf 1", "net 10.0.0.0 0.0.0.255 a 0");
    const out = cfg(d);
    expect(out).toContain("hostname R1");
    expect(out).toMatch(/interface GigabitEthernet0\/0\n description LAN\n ip address 10\.0\.0\.1 255\.255\.255\.0\n!/);
    expect(out).toMatch(/router ospf 1\n network 10\.0\.0\.0 0\.0\.0\.255 area 0/);
    expect(out.indexOf("interface Gig")).toBeLessThan(out.indexOf("router ospf"));
    expect(out).toMatch(/interface GigabitEthernet0\/1\n no ip address\n shutdown/);
  });
  it("같은 설정을 다시 치면 교체되고, no로 지워진다", () => {
    const d = conf("cml", "router", "int g0/0", "ip address 10.0.0.1 255.255.255.0", "ip address 10.0.0.2 255.255.255.0");
    expect(cfg(d)).not.toContain("10.0.0.1");
    run(d, "no ip address");
    expect(cfg(d)).not.toContain("10.0.0.2");
    run(d, "router ospf 1", "exit", "no router ospf 1");
    expect(cfg(d)).not.toContain("router ospf");
    expect(d.exec("no ip")).toBe("% Incomplete command.\n");
  });
  it("비밀번호는 해시로, service password-encryption이면 타입 7로 보인다", () => {
    const d = conf("cml", "router", "enable secret Skill39**", "line con 0", "password cisco");
    expect(cfg(d)).toMatch(/enable secret 5 \$1\$/);
    expect(cfg(d)).toContain(" password cisco");
    run(d, "service password-encryption");
    expect(cfg(d)).toMatch(/ password 7 [0-9A-F]+/);
  });
  it("username은 권한과 비밀번호를 따로 넣어도 합쳐진다", () => {
    const d = conf("cml", "router", "username admin privilege 15", "username admin secret Skill39**");
    expect(d.facts().some((f) => f.text === "username admin privilege 15 secret Skill39**")).toBe(true);
  });
  it("| include / section", () => {
    const d = conf("cml", "router", "router ospf 1", "router-id 1.1.1.1", "end");
    expect(d.exec("show running-config | section ospf")).toBe("router ospf 1\n router-id 1.1.1.1\n");
    expect(d.exec("sh run | i hostname")).toBe("hostname Router\n");
  });
  it("배너는 여러 줄로도 입력된다", () => {
    const d = conf("cml", "router", "banner motd #", "Hello", "World#");
    expect(d.facts().some((f) => f.text === "banner motd Hello\nWorld")).toBe(true);
    expect(d.prompt()).toBe("Router(config)#");
  });
});

describe("인터페이스와 스위치", () => {
  it("서브인터페이스는 encapsulation이 먼저", () => {
    const d = conf("cml", "router", "int g0/0.10");
    expect(d.exec("ip address 10.0.0.1 255.255.255.0")).toContain("only allowed if that");
    run(d, "encapsulation dot1Q 10");
    expect(d.exec("ip address 10.0.0.1 255.255.255.0")).toBe("");
  });
  it("겹치는 대역과 잘못된 마스크", () => {
    const d = conf("cml", "router", "int g0/0", "ip address 10.0.0.1 255.255.255.0", "int g0/1");
    expect(d.exec("ip address 10.0.0.2 255.255.255.0")).toContain("overlaps with GigabitEthernet0/0");
    expect(d.exec("ip address 10.1.0.2 255.0.255.0")).toContain("Bad mask");
  });
  it("L2 포트에는 IP를 줄 수 없고 no switchport 후엔 된다", () => {
    const d = conf("cml", "switch", "int g0/1");
    expect(d.exec("ip address 10.0.0.1 255.255.255.0")).toContain("% Invalid input");
    run(d, "no switchport");
    expect(d.exec("ip address 10.0.0.1 255.255.255.0")).toBe("");
  });
  it("IOSvL2는 encapsulation 없이 trunk가 거부되고, 2960에는 그 명령이 없다", () => {
    const cml = conf("cml", "switch", "int g0/1");
    expect(cml.exec("switchport mode trunk")).toContain("Command rejected");
    run(cml, "switchport trunk encapsulation dot1q");
    expect(cml.exec("switchport mode trunk")).toBe("");
    const pt = conf("pt", "switch", "int f0/1");
    expect(pt.exec("switchport trunk encapsulation dot1q")).toContain("% Invalid input");
    expect(pt.exec("switchport mode trunk")).toBe("");
  });
  it("access vlan은 없는 VLAN을 만들고 show vlan brief에 포트가 보인다", () => {
    const d = conf("pt", "switch", "vlan 10", "name SALES", "int range f0/1-2", "switchport mode access");
    run(d, "switchport access vlan 10", "int f0/3");
    expect(d.exec("switchport access vlan 20")).toContain("Creating vlan 20");
    const out = d.exec("do show vlan brief");
    expect(out).toMatch(/10\s+SALES\s+active\s+Fa0\/1, Fa0\/2/);
    expect(out).toMatch(/20\s+VLAN0020\s+active\s+Fa0\/3/);
  });
  it("trunk allowed vlan add/remove", () => {
    const d = conf("pt", "switch", "int g0/1", "switchport trunk allowed vlan 10,20", "switchport trunk allowed vlan add 30", "switchport trunk allowed vlan remove 10");
    expect(cfg(d)).toContain("switchport trunk allowed vlan 20,30");
  });
  it("channel-group이 Port-channel을 만든다", () => {
    const d = conf("cml", "switch", "int range g0/0-1");
    expect(d.exec("channel-group 1 mode active")).toContain("Creating a port-channel interface");
    expect(d.exec("do show etherchannel summary")).toMatch(/1\s+Po1\(SU\)\s+LACP\s+Gi0\/0\(P\) Gi0\/1\(P\)/);
  });
  it("show ip route는 켜진 인터페이스와 닿는 정적 경로만 보여준다", () => {
    const d = conf("cml", "router", "int g0/0", "ip address 10.0.0.1 255.255.255.0");
    expect(d.exec("do show ip route")).not.toContain("10.0.0.0/24");
    run(d, "no shutdown", "ip route 0.0.0.0 0.0.0.0 10.0.0.254", "ip route 9.9.9.0 255.255.255.0 8.8.8.8");
    const out = d.exec("do show ip route");
    expect(out).toContain("C        10.0.0.0/24 is directly connected, GigabitEthernet0/0");
    expect(out).toContain("S*       0.0.0.0/0 [1/0] via 10.0.0.254");
    expect(out).not.toContain("9.9.9.0");
  });
  it("vty 0 15는 0-4와 5-15로 나뉘고, 중간을 자르면 구간이 쪼개진다", () => {
    const d = conf("cml", "router", "line vty 0 15", "login local");
    expect(cfg(d)).toMatch(/line vty 0 4\n login local\n(!\n)?line vty 5 15\n login local/);
    run(d, "line vty 0 2", "transport input ssh");
    expect(cfg(d)).toMatch(/line vty 0 2\n login local\n transport input ssh/);
    expect(cfg(d)).toMatch(/line vty 3 4\n login local\n!/);
  });
});

describe("CML과 PT의 차이", () => {
  const only = ["zone security IN", "class-map type inspect match-any CM", "route-map RM permit 10", "router eigrp SKILL", "enable algorithm-type scrypt secret x", "crypto ikev2 proposal P"];
  it.each(only)("%s 는 CML에서만 된다", (line) => {
    const c = conf("cml", "router");
    c.exec(line);
    expect(c.failed).toBe(false);
    const p = conf("pt", "router");
    p.exec(line);
    expect(p.failed).toBe(true);
  });
  it("인터페이스 이름이 다르다", () => {
    expect(conf("pt", "switch", "int f0/24").prompt()).toContain("config-if");
    expect(conf("cml", "switch", "int f0/24").failed).toBe(true);
    expect(conf("cml", "switch", "int g3/3").failed).toBe(false);
  });
  it("전화 설정은 PT 라우터에서", () => {
    expect(conf("pt", "router", "telephony-service", "max-dn 5").failed).toBe(false);
    expect(conf("cml", "router", "telephony-service").failed).toBe(true);
  });
});

describe("대화형 명령", () => {
  it("RSA 키는 hostname과 도메인이 있어야 하고 크기를 물어본다", () => {
    const d = conf("cml", "router");
    expect(d.exec("crypto key generate rsa")).toContain("hostname other than Router");
    run(d, "hostname R1");
    expect(d.exec("crypto key generate rsa")).toContain("domain-name first");
    run(d, "ip domain-name skill39.net", "crypto key generate rsa");
    expect(d.prompt()).toContain("How many bits");
    run(d, "2048");
    expect(d.rsa).toBe(2048);
    expect(d.exec("do show ip ssh")).toContain("SSH Enabled");
  });
  it("copy run start 후 reload해도 설정이 남는다", () => {
    const d = conf("cml", "router", "hostname R1", "end", "copy run start");
    expect(d.prompt()).toBe("Destination filename [startup-config]? ");
    run(d, "", "reload", "");
    expect(d.prompt()).toBe("R1>");
  });
  it("enable secret을 걸면 비밀번호를 묻는다", () => {
    const d = conf("cml", "router", "enable secret abc", "end", "disable", "enable");
    expect(d.prompt()).toBe("Password: ");
    run(d, "abc");
    expect(d.prompt()).toBe("Router#");
  });
});

describe("값 정규화", () => {
  it("VLAN 목록과 IPv6", () => {
    expect(formatVlans(expandVlans("30,10,11,12"))).toBe("10-12,30");
    expect(normalizeIp6("2001:0db8:0:0:0:0:0:1")).toBe("2001:DB8::1");
    expect(normalizeIp6("1:2:3")).toBeNull();
  });
  it("정답에 나오는 모듈 포트를 장비에 추가한다", () => {
    const answer = ["int range g1/0/1 - 3", "int s0/3/0.41 point-to-point", "tunnel source GigabitEthernet9"];
    expect(usedInterfaces({ answer })).toEqual(["GigabitEthernet1/0/1", "GigabitEthernet1/0/2", "GigabitEthernet1/0/3", "Serial0/3/0", "GigabitEthernet9"]);
    expect(createCisco({ track: "cisco-cml", answer }).ifName("g1/0/2")).toBe("GigabitEthernet1/0/2");
  });
});

// ---------- 채점 ----------

const problem = (answer: string[], extra: Partial<Problem> = {}): Problem => ({ id: "t", track: "cisco-cml", title: "t", category: "t", description: "t", answer, ...extra });
const solve = (p: Problem, ...lines: string[]) => {
  const sim = startSim(p, createCisco);
  for (const l of lines) {
    sim.settle(l);
    sim.exec(l);
  }
  sim.settle(null);
  return grade(p, createCisco, sim);
};

describe("채점", () => {
  const p = problem([
    "enable", "configure terminal", "hostname R1", "interface GigabitEthernet0/0", " ip address 10.0.0.1 255.255.255.0", " no shutdown", " exit",
    "router ospf 1", " network 10.0.0.0 0.0.0.255 area 0", "end", "write memory",
  ]);
  it("약어와 다른 순서도 만점", () => {
    const r = solve(p, "en", "conf t", "router ospf 1", "net 10.0.0.0 0.0.0.255 ar 0", "int g0/0", "no shut", "ip add 10.0.0.1 255.255.255.0", "ho R1", "end", "copy run start");
    expect(r.lines.filter((l) => l.status !== "ok" && l.status !== "none")).toEqual([]);
    expect(r.score).toBe(r.total);
    expect(r.total).toBe(6);
  });
  it("빠진 줄과 틀린 줄을 구분하고 사용자가 친 값을 보여준다", () => {
    const r = solve(p, "en", "conf t", "ho R1", "int g0/0", "ip add 10.0.0.2 255.255.255.0");
    const by = (t: string) => r.lines.find((l) => l.item.text.trim() === t)!;
    expect(by("hostname R1").status).toBe("ok");
    expect(by("ip address 10.0.0.1 255.255.255.0")).toMatchObject({ status: "wrong", got: "ip address 10.0.0.2 255.255.255.0", group: "interface GigabitEthernet0/0" });
    expect(by("no shutdown").status).toBe("missing"); // 기본 shutdown이 안 지워짐
    expect(by("router ospf 1").status).toBe("missing");
    expect(by("enable").status).toBe("none");
  });
  it("정답에 없는 설정은 감점 없이 알려만 준다", () => {
    const r = solve(p, ...p.answer!.slice(0, -1).map(String), "conf t", "ip routing", "banner motd #hi#", "end", "wr");
    expect(r.score).toBe(r.total);
    expect(r.extra.map((f) => f.text)).toContain("banner motd hi");
  });
  it("ACL은 번호·이름 표기가 같으면 같고, permit/deny 순서는 본다", () => {
    const acl = problem(["enable", "conf t", "ip access-list extended 100", "deny tcp any host 10.0.0.1 eq www", "permit ip any any"]);
    expect(solve(acl, "en", "conf t", "access-list 100 deny tcp any 10.0.0.1 0.0.0.0 eq 80", "access-list 100 permit ip any any")).toMatchObject({ score: 3, total: 3 });
    const bad = solve(acl, "en", "conf t", "access-list 100 permit ip any any", "access-list 100 deny tcp any host 10.0.0.1 eq 80");
    expect(bad.lines.map((l) => l.status)).toContain("order");
  });
  it("interface range와 하나씩 친 것이 같다", () => {
    const q = problem(["en", "conf t", "interface range g0/0 - 1", "switchport trunk encapsulation dot1q", "switchport mode trunk"], { device: "switch" });
    const one = ["switchport trunk encapsulation dot1q", "switchport mode trunk"];
    expect(solve(q, "en", "conf t", "int g0/0", ...one, "int g0/1", ...one)).toMatchObject({ score: 2, total: 2 });
    expect(solve(q, "en", "conf t", "int g0/0", ...one).score).toBe(0);
  });
  it("시뮬레이터가 모르는 명령도 정답에 있으면 외울 수 있다", () => {
    const q = problem(["en", "conf t", "some unknown command 1", "hostname R9"]);
    expect(solve(q, "en", "conf t", "some unknown command 1", "hostname R9")).toMatchObject({ score: 2, total: 2 });
    expect(solve(q, "en", "conf t", "hostname R9").score).toBe(1);
  });
  it("준비 설정은 채점하지 않는다", () => {
    const q = problem(["en", "conf t", "int g0/0", "ip ospf 1 area 0"], { setup: ["enable", "conf t", "hostname R7", "router ospf 1", "end", "disable"] });
    const r = solve(q, "en", "conf t", "int g0/0", "ip ospf 1 area 0");
    expect(r).toMatchObject({ score: 1, total: 1 });
  });
});

describe("한 줄 훈련", () => {
  const p = problem(["enable", "configure terminal", "interface GigabitEthernet0/1", "switchport trunk encapsulation dot1q", "switchport mode trunk"], { device: "switch" });
  const items = expandItems(p.answer);
  it("그 줄 직전 상태에서 약어를 인정한다", () => {
    const sim = simAt(p, createCisco, 4);
    expect(sim.prompt()).toBe("Switch(config-if)#");
    expect(sameLine(sim, items[4], "sw mo tr")).toBe(true);
    expect(sameLine(sim, items[4], "switchport mode access")).toBe(false);
  });
  it("조회 명령은 오답으로 치지 않는다", () => {
    const sim = simAt(p, createCisco, 4);
    expect(sim.isQuery("do sh run")).toBe(true);
    expect(sim.isQuery("sh run")).toBe(false);
  });
});
