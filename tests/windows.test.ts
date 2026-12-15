/** PowerShell 시뮬레이터와 GUI 순서 퀴즈 */
import { beforeEach, describe, expect, it } from "vitest";
import { grade, startSim } from "@/core/engine";
import { guiChoices, guiText, sameGui } from "@/core/gui";
import type { Problem } from "@/core/types";
import { BUILTIN, makeSim } from "@/modules";
import { WindowsSim } from "@/modules/windows";

let w: WindowsSim;
const run = (...lines: string[]) => lines.map((l) => w.exec(l)).join("");
const facts = () => w.facts().map((f) => `${f.group} :: ${f.text}`);
const domain = () => run("Install-WindowsFeature AD-Domain-Services", "Install-ADDSForest -DomainName skill39.local -SafeModeAdministratorPassword (ConvertTo-SecureString 'Skill39**' -AsPlainText -Force) -Force");
beforeEach(() => {
  w = new WindowsSim({ hostname: "DC1", disks: ["20G", "10G"] });
});

describe("자동완성 후보 (Tab은 하나씩, Ctrl+Space는 목록)", () => {
  it("명령: 첫 후보부터 이름 순서", () => {
    const { head, list } = w.candidates("new-netip");
    expect(head).toBe("");
    expect(list[0]).toBe("New-NetIPAddress");
    expect(list.length).toBeGreaterThan(1);
  });
  it("앞부분은 그대로 두고 마지막 낱말만 바꾼다", () => {
    expect(w.candidates("New-NetIPAddress -Pref")).toEqual({ head: "New-NetIPAddress ", list: ["-PrefixLength"] });
    expect(w.candidates("Get-Process | sort-o")).toEqual({ head: "Get-Process | ", list: ["Sort-Object"] });
  });
  it("빈칸이 든 이름은 따옴표로 감싼다", () => {
    expect(w.candidates("cd C:\\Program").list).toContain("'C:\\Program Files'");
  });
  it("후보가 없으면 빈 목록", () => {
    expect(w.candidates("no-such-command").list).toEqual([]);
  });
});

describe("언어", () => {
  it.each([
    ['$a = 3; "값 $a, $($a * 2)"', "값 3, 6\n"],
    ["'$a'", "$a\n"],
    ["1..3 | % { \"u{0:d2}\" -f $_ }", "u01\nu02\nu03\n"],
    ["'b','a','b' | sort -Unique", "a\nb\n"],
    ["if (2 -gt 1) { 'yes' } else { 'no' }", "yes\n"],
    ["foreach ($i in 1..4) { if ($i -eq 3) { break }; $i }", "1\n2\n"],
    ["$h = @{a=1; b='x'}; $h.b; $h['a']", "x\n1\n"],
    ["'a b c' -split ' ' -join '-'", "a-b-c\n"],
    ["function f($x, $y = 5) { $x + $y }; f 1; f -x 1 -y 2", "6\n3\n"],
    ["1GB / 1MB", "1024\n"],
    ["'hello'.ToUpper().Replace('L','1')", "HE11O\n"],
    ["(1,2,3 | Measure-Object -Sum).Sum", "6\n"],
    ["try { Get-Item C:\\none } catch { 'caught' }", "caught\n"],
  ])("%s", (src, out) => expect(w.exec(src)).toBe(out));

  it("괄호가 닫힐 때까지 이어서 받는다", () => {
    expect(w.exec("1..2 | % {")).toBe("");
    expect(w.prompt()).toBe(">> ");
    expect(w.exec('  "n$_" }')).toBe("n1\nn2\n");
    run('@"', "한 줄", "두 줄");
    expect(w.prompt()).toBe(">> ");
    expect(w.exec('"@ | Set-Content C:\\a.txt')).toBe("");
    expect(w.readFile("C:\\a.txt")).toBe("한 줄\n두 줄\n");
  });
  it("백틱으로 줄을 잇는다", () => {
    run("New-NetIPAddress -InterfaceAlias Ethernet0 `", "  -IPAddress 10.0.0.1 -PrefixLength 8");
    expect(facts()).toContain("네트워크 Ethernet0 :: -IPAddress 10.0.0.1 -PrefixLength 8");
  });
});

describe("cmdlet 호출", () => {
  it("없는 명령·매개변수는 실제와 같은 문구로 거부한다", () => {
    expect(w.exec("Get-Foo")).toContain("The term 'Get-Foo' is not recognized");
    expect(w.failed).toBe(true);
    expect(w.exec("Get-Service -Foo 1")).toContain("A parameter cannot be found that matches parameter name 'Foo'");
    expect(w.exec("New-NetIPAddress 10.0.0.1 -InterfaceI 4 -Pre 24")).not.toContain("cannot be found");
    expect(w.failed).toBe(false);
  });
  it("역할을 설치해야 그 역할의 cmdlet을 쓸 수 있다", () => {
    expect(w.exec("Add-DnsServerPrimaryZone a.com -ZoneFile a.com.dns")).toContain("not recognized");
    expect(w.exec("Install-WindowsFeature DSN")).toContain("not valid: 'DSN'");
    expect(w.exec("Install-WindowsFeature dns -IncludeManagementTools")).toContain("DNS Server");
    w.exec("Add-DnsServerPrimaryZone a.com -ZoneFile a.com.dns");
    expect(w.failed).toBe(false);
    expect(facts()).toContain("DNS 영역 :: DNS 영역 a.com");
  });
  it("필수 매개변수가 빠지면 물어본다", () => {
    expect(w.exec("Rename-Computer")).toContain("Supply values for the following parameters");
    expect(w.prompt()).toBe("NewName: ");
    expect(w.exec("SRV9")).toContain("WARNING");
    expect(w.prompt()).toMatch(/^PS C:/);
    w.exec("Restart-Computer");
    expect(w.exec("hostname")).toBe("SRV9\n");
  });
  it("정답에만 있는 cmdlet은 배워서 인정한다", () => {
    const s = new WindowsSim();
    s.learn(["Set-FooBar -Name x -On", "Set-Service W32Time -NewThing 3", "footool.exe /a b"]);
    for (const l of ["Set-FooBar -Name x -On", "Set-Service W32Time -NewThing 3", "footool /a b"]) {
      s.exec(l);
      expect(`${l} ${s.failed}`).toBe(`${l} false`);
    }
  });
});

describe("상태", () => {
  it("디스크를 파이프 한 줄로 초기화하고 포맷한다", () => {
    expect(w.exec("New-Partition 1 -UseMaximumSize -DriveLetter E")).toContain("not been initialized");
    w.exec("Get-Disk 1 | Initialize-Disk -PartitionStyle GPT -PassThru | New-Partition -UseMaximumSize -DriveLetter E | Format-Volume -FileSystem NTFS -NewFileSystemLabel Data -Confirm:$false");
    expect(w.failed).toBe(false);
    expect(facts()).toEqual(expect.arrayContaining(["디스크 1 :: GPT 초기화", "디스크 1 :: E: 20GB", "디스크 1 :: E: NTFS 포맷, 레이블 Data"]));
    expect(w.exec("New-SmbShare Share E:\\Share")).toContain("cannot find the path");
    run("mkdir E:\\Share", "New-SmbShare Share E:\\Share -FullAccess Everyone");
    expect(facts()).toContain("공유 Share :: -FullAccess Everyone");
    const n = w.sys.disks.length;
    expect(w.addDisk("5G")).toContain(String(n));
    expect(w.exec("Get-Disk")).toContain("5GB");
  });
  it("도메인이 있어야 AD 개체를 만들 수 있고, 잘못된 위치·약한 암호는 거부한다", () => {
    run("Install-WindowsFeature AD-Domain-Services");
    expect(w.exec("New-ADUser a")).toContain("Unable to find a default server");
    domain();
    expect(w.sys.domain?.dc).toBe(true);
    expect(w.exec("New-ADUser a -Path 'OU=None,DC=skill39,DC=local'")).toContain("object not found");
    expect(w.exec("New-ADUser a -AccountPassword (ConvertTo-SecureString 'abc' -AsPlainText -Force)")).toContain("password does not meet");
    run("New-ADOrganizationalUnit Sales", "New-ADUser kim -Path 'OU=Sales,DC=skill39,DC=local' -AccountPassword (ConvertTo-SecureString 'Skill39**' -AsPlainText -Force) -Enabled 1", "New-ADGroup g Global", "Get-ADUser kim | % { Add-ADGroupMember g $_ }");
    expect(facts()).toContain("AD 그룹 g :: 구성원 kim");
    expect(w.exec("Get-ADUser -Filter \"Name -like 'k*'\" | ft Name, Enabled")).toMatch(/kim\s+True/);
  });
  it("DNS 레코드와 PTR이 조회된다", () => {
    run("Install-WindowsFeature DNS", "Add-DnsServerPrimaryZone a.com -ZoneFile a.dns", "Add-DnsServerPrimaryZone -NetworkId 10.1.1.0/24 -ZoneFile r.dns", "Add-DnsServerResourceRecordA a.com www 10.1.1.5 -CreatePtr", "Add-DnsServerResourceRecordCName a.com web www.a.com");
    expect(w.exec("nslookup web.a.com")).toContain("10.1.1.5");
    expect(facts()).toContain("DNS 레코드 1.1.10.in-addr.arpa :: 5 PTR www.a.com.");
  });
  it("Set-ItemProperty와 reg add는 같은 결과다", () => {
    const [a, b] = [new WindowsSim(), new WindowsSim()];
    a.exec("Set-ItemProperty HKLM:\\SOFTWARE\\X -Name V -Value 1 -Type DWord");
    b.exec("reg add HKLM\\SOFTWARE\\X /v V /t REG_DWORD /d 1 /f");
    expect(a.facts().map((f) => f.key)).toEqual(b.facts().map((f) => f.key));
  });
  it("diskpart는 자기 프롬프트에서 한 줄씩 받는다", () => {
    w.exec("diskpart");
    expect(w.prompt()).toContain("DISKPART>");
    run("sel disk 1", "clean");
    w.exec("exit");
    expect(w.prompt()).toMatch(/^PS /);
    expect(facts()).toEqual(expect.arrayContaining(["diskpart :: select disk 1", "diskpart :: clean"]));
  });
});

describe("같은 뜻의 줄", () => {
  it.each([
    ["Install-WindowsFeature AD-Domain-Services,DNS -IncludeManagementTools", "install-windowsfeature -includem -name dns, ad-domain-services"],
    ["New-Item C:\\web -ItemType Directory", "ni -ItemType directory -Path 'C:\\web'"],
    ["1..3 | % { New-ADUser \"u$_\" }", "1..3|ForEach-Object {New-ADUser -Name \"u$_\"}"],
    ["New-GPO a | Out-Null", "new-gpo -Name a"],
    ["netsh /c \"interface show\"", "netsh  /c 'interface show'"],
  ])("%s = %s", (a, b) => expect(w.canonical(a)).toBe(w.canonical(b)));
  it.each([
    ["New-ADUser a", "New-ADUser b"],
    ["ConvertTo-SecureString 'Skill39**' -AsPlainText -Force", "ConvertTo-SecureString 'skill39**' -AsPlainText -Force"],
    ["Get-Disk 1 | Initialize-Disk", "Initialize-Disk 1"],
    ["Rename-Computer A -Restart", "Rename-Computer A"],
  ])("%s ≠ %s", (a, b) => expect(w.canonical(a)).not.toBe(w.canonical(b)));
  it("조회 명령을 구분한다", () => {
    for (const q of ["Get-Disk | ft", "ipconfig /all", "Get-ADUser -Filter *", "netsh interface show interface"]) expect(`${q} ${w.isQuery(q)}`).toBe(`${q} true`);
    for (const q of ["Get-Disk | Initialize-Disk", "New-GPO a", "'x' > a.txt", "$a = 1"]) expect(`${q} ${w.isQuery(q)}`).toBe(`${q} false`);
  });
});

describe("채점", () => {
  const p = BUILTIN.find((x) => x.id === "sample-win-adobj")!;
  it("반복문 대신 하나씩 만들어도 만점이다", () => {
    const sim = startSim(p, makeSim);
    const pw = "(ConvertTo-SecureString 'Skill39**' -AsPlainText -Force)";
    for (const [ou, names] of [["IT", ["it01", "it02", "it03"]], ["Sales", ["sales01", "sales02", "sales03", "sales04", "sales05"]]] as const) {
      sim.exec(`New-ADOrganizationalUnit -Name ${ou}`);
      sim.exec(`New-ADGroup -Path "OU=${ou},DC=skill39,DC=local" -Name ${ou} -GroupScope Global -GroupCategory Security`);
      for (const n of names) sim.exec(`New-ADUser -Name ${n} -SamAccountName ${n} -Path "OU=${ou},DC=skill39,DC=local" -PasswordNeverExpires $true -AccountPassword ${pw} -PassThru | Enable-ADAccount`);
      sim.exec(`Add-ADGroupMember ${ou} ${names.join(",")}`);
    }
    const r = grade(p, makeSim, sim);
    expect(r.lines.filter((l) => l.status !== "ok" && l.status !== "none").map((l) => `${l.status} ${l.item.text}`)).toEqual([]);
  });
  it("일부 옵션만 빠지면 무엇이 빠졌는지 알려준다", () => {
    const q = BUILTIN.find((x) => x.id === "sample-win-share")!;
    const sim = startSim(q, makeSim);
    for (const l of q.answer as string[]) sim.exec(l.replace(" -FolderEnumerationMode AccessBased", ""));
    const bad = grade(q, makeSim, sim).lines.filter((l) => l.status !== "ok" && l.status !== "none");
    expect(bad.map((l) => [l.status, l.lacks])).toEqual([["missing", ["-FolderEnumerationMode AccessBased"]]]);
  });
  it("옵션 값이 다르면 그 줄만 틀린다", () => {
    const q = BUILTIN.find((x) => x.id === "sample-win-dhcp")!;
    const sim = startSim(q, makeSim);
    for (const l of q.answer as string[]) sim.exec(l.replace("-Router 192.168.10.1 ", "-Router 192.168.10.254 "));
    const bad = grade(q, makeSim, sim).lines.filter((l) => l.status !== "ok" && l.status !== "none");
    expect(bad.map((l) => `${l.status} ${l.item.text.split(" ")[0]}`)).toEqual(["wrong Set-DhcpServerv4OptionValue"]);
  });
});

describe("GUI 순서", () => {
  const gui = BUILTIN.filter((p) => p.type === "gui");
  it("보기에는 정답이 한 번만 들어 있고 4개 이상이다", () => {
    expect(gui.length).toBeGreaterThan(0);
    for (const p of gui)
      p.gui!.forEach((s, i) => {
        const c = guiChoices(p, i, BUILTIN);
        if (s.click === undefined) return expect(c).toEqual([]);
        expect(c.filter((x) => sameGui(s, x))).toHaveLength(1);
        expect(new Set(c).size).toBe(c.length);
        expect(c.length).toBeGreaterThanOrEqual(4);
      });
  });
  it("보기를 안 적어도 다른 단계에서 채운다", () => {
    const p: Problem = { id: "g", track: "windows", type: "gui", title: "t", category: "c", description: "d", gui: [{ screen: "A", click: "하나" }, { click: "둘" }] };
    expect(guiChoices(p, 0, BUILTIN).length).toBeGreaterThanOrEqual(4);
  });
  it("값은 대소문자를 봐주지만 암호는 정확해야 한다", () => {
    expect(sameGui({ field: "NetBIOS 도메인 이름", input: "SKILL39" }, " skill39 ")).toBe(true);
    expect(sameGui({ field: "DSRM 암호", input: "Skill39**" }, "skill39**")).toBe(false);
    expect(guiText({ field: "이름", input: "CLIENT" })).toBe("이름: CLIENT");
  });
});
