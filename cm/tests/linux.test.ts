/** Linux 시뮬레이터: 셸, 편집기, 패키지, 디스크, 채점 */
import { describe, expect, it } from "vitest";
import { applyItem, expandItems, grade, startSim } from "@/core/engine";
import type { Problem, Step } from "@/core/types";
import { makeSim } from "@/modules";
import { LinuxSim } from "@/modules/linux";

const box = (env: Problem["env"] = {}) => new LinuxSim(env);
/** 여러 줄을 실행하고 마지막 출력을 돌려준다 */
const run = (s: LinuxSim, ...lines: string[]) => lines.map((l) => s.exec(l)).at(-1)!.trimEnd();
const keys = (s: LinuxSim, ...list: string[]) => {
  for (const k of list) s.screen!.key({ key: k, ctrl: false, alt: false, shift: false });
};
const type = (s: LinuxSim, text: string) => keys(s, ...text);
const ctrl = (s: LinuxSim, k: string) => s.screen!.key({ key: k, ctrl: true, alt: false, shift: false });

const problem = (answer: Step[], env?: Problem["env"]): Problem => ({ id: "t", track: "linux", title: "t", category: "t", description: "", answer, env });
/** 정답 대신 mine을 입력했을 때의 채점 결과 */
function gradeOf(answer: Step[], mine: Step[], env?: Problem["env"]) {
  const p = problem(answer, env);
  const sim = startSim(p, makeSim);
  const items = expandItems(mine);
  items.forEach((it, i) => {
    if (it.kind === "cmd") sim.settle(it.text);
    applyItem(sim, items, i);
  });
  sim.settle(null);
  return grade(p, makeSim, sim);
}
const perfect = (answer: Step[], mine: Step[], env?: Problem["env"]) => {
  const r = gradeOf(answer, mine, env);
  expect(r.lines.filter((l) => l.status !== "ok" && l.status !== "none").map((l) => `${l.status}: ${l.item.text}`)).toEqual([]);
  expect(r.total).toBeGreaterThan(0);
  expect(r.score).toBe(r.total);
};

describe("셸", () => {
  it("리다이렉션·파이프·변수·치환", () => {
    const s = box();
    expect(run(s, "cd /tmp", "echo 'b 2' > a", "echo 'a 1' >> a", "sort a | head -1 | cut -d' ' -f2")).toBe("1");
    expect(run(s, "X=$(wc -l < a); echo \"줄 $X, $((X*3))\"")).toBe("줄 2, 6");
    expect(run(s, "false && echo 1 || echo 2")).toBe("2");
    expect(run(s, "echo {a,b}{1..2} '$X' \"$HOME\"")).toBe("a1 a2 b1 b2 $X /root");
    expect(run(s, "ls /nope 2>/dev/null; echo $?")).toBe("2");
  });
  it("반복문·조건문·함수", () => {
    const s = box();
    expect(run(s, "f() { for i in 1 2 3; do if [ $i -eq 2 ]; then echo \"two $1\"; fi; done; }", "f x")).toBe("two x");
    expect(run(s, "i=0; while [ $i -lt 3 ]; do i=$((i+1)); done; echo $i")).toBe("3");
  });
  it("heredoc과 여러 줄 입력은 > 로 이어진다", () => {
    const s = box();
    s.exec("cat <<EOF > /tmp/x");
    expect(s.prompt()).toBe("> ");
    run(s, "host $USER", "EOF");
    expect(s.prompt()).toContain("#");
    expect(run(s, "cat /tmp/x")).toBe("host root");
    s.exec("cat <<'EOF' > /tmp/y");
    run(s, "host $USER", "EOF");
    expect(run(s, "cat /tmp/y")).toBe("host $USER");
    s.exec("echo a \\");
    expect(run(s, "b")).toBe("a b");
  });
  it("실제와 같은 오류 문구", () => {
    const s = box();
    expect(run(s, "foo")).toBe("-bash: foo: command not found");
    expect(run(s, "cat /nope")).toBe("cat: /nope: No such file or directory");
    expect(run(s, "cd /nope")).toBe("-bash: cd: /nope: No such file or directory");
    expect(run(s, "rmdir /etc")).toContain("Directory not empty");
    expect(run(s, "echo (")).toContain("syntax error");
  });
  it("프롬프트·su·exit", () => {
    const s = box({ hostname: "srv" });
    expect(s.prompt()).toBe("root@srv:~# ");
    run(s, "useradd -m kim", "su - kim");
    expect(s.prompt()).toBe("kim@srv:~$ ");
    run(s, "exit");
    expect(s.prompt()).toBe("root@srv:~# ");
  });
  it("Tab 자동완성", () => {
    const s = box();
    expect(s.complete("cat /etc/hostn").line).toBe("cat /etc/hostname ");
    expect(s.complete("cd /etc/netw").line).toBe("cd /etc/network/");
    expect(s.complete("apt install isc-dhcp-s").line).toBe("apt install isc-dhcp-server ");
    expect(s.complete("cat /etc/host").output).toContain("hosts");
  });
  it("Ctrl+C는 기다리던 질문을 끝낸다", () => {
    const s = box();
    run(s, "useradd kim", "passwd kim");
    expect(s.prompt()).toBe("New password: ");
    expect(s.hideInput).toBe(true);
    s.interrupt();
    expect(s.prompt()).toContain("#");
  });
});

describe("패키지와 서비스", () => {
  it("설치하면 설정 파일과 서비스가 생긴다", () => {
    const s = box();
    expect(run(s, "a2ensite x")).toContain("command not found");
    run(s, "apt install -y apache2");
    expect(run(s, "ls /etc/apache2")).toContain("sites-available");
    expect(run(s, "systemctl is-active apache2")).toBe("active");
    expect(run(s, "apt install nopkg")).toContain("E: Unable to locate package nopkg");
  });
  it("추가 패키지가 있으면 계속할지 묻는다", () => {
    const s = box();
    s.exec("apt install samba-ad-dc");
    expect(s.prompt()).toContain("[Y/n]");
    s.exec("n");
    expect(run(s, "systemctl status smbd")).toContain("could not be found");
  });
  it("설정 문법이 틀리면 서비스가 뜨지 않는다", () => {
    const s = box();
    run(s, "apt install -y bind9", "echo 'zone \"a\" { type master' >> /etc/bind/named.conf.local");
    expect(run(s, "systemctl restart named")).toContain("Job for named.service failed");
    expect(run(s, "named-checkconf")).toContain("/etc/bind/named.conf.local");
  });
  it("DNS 존을 실제로 조회한다", () => {
    const s = box();
    run(s, "apt install -y bind9 bind9-dnsutils");
    s.writeFile("/etc/bind/named.conf.local", 'zone "a.kr" { type master; file "/etc/bind/db.a"; };\n');
    s.writeFile("/etc/bind/db.a", "$TTL 1d\n@ IN SOA ns.a.kr. root.a.kr. (\n 7 1 1 1 1 )\n@ IN NS ns\nns IN A 10.0.0.1\nwww IN CNAME ns\n");
    expect(run(s, "named-checkzone a.kr /etc/bind/db.a")).toContain("loaded serial 7");
    run(s, "systemctl restart named");
    expect(run(s, "dig +short www.a.kr")).toBe("ns.a.kr.\n10.0.0.1");
  });
});

describe("디스크", () => {
  it("디스크를 추가하고 fdisk로 나눠 마운트한다", () => {
    const s = box();
    expect(s.addDisk("10G")).toBe("sdb");
    expect(run(s, "lsblk")).toContain("sdb");
    s.exec("fdisk /dev/sdb");
    expect(s.prompt()).toBe("Command (m for help): ");
    run(s, "n", "p", "1", "", "+4G", "w");
    expect(run(s, "lsblk")).toMatch(/sdb1 .* 4G/);
    expect(run(s, "mkdir /d; mount /dev/sdb1 /d")).toContain("wrong fs type");
    run(s, "mkfs.ext4 /dev/sdb1", "mount /dev/sdb1 /d", "touch /d/x");
    expect(run(s, "df -h")).toContain("/d");
    run(s, "umount /d");
    expect(run(s, "ls /d")).toBe("");
    run(s, "echo '/dev/sdb1 /d ext4 defaults 0 0' >> /etc/fstab", "mount -a");
    expect(run(s, "ls /d | grep x")).toBe("x");
  });
});

describe("vim", () => {
  it("넣기·이동·줄 삭제·붙이기·되돌리기·저장", () => {
    const s = box();
    s.exec("vim /tmp/a");
    type(s, "ione");
    keys(s, "Enter");
    type(s, "two");
    keys(s, "Enter");
    type(s, "three");
    keys(s, "Escape");
    type(s, "ggddGp");
    type(s, "1Gdwu");
    type(s, ":wq");
    keys(s, "Enter");
    expect(s.screen).toBeNull();
    expect(run(s, "cat /tmp/a")).toBe("two\nthree\none");
  });
  it("검색·치환·저장하지 않고 나가기", () => {
    const s = box();
    run(s, "printf 'a x\\nb x\\nc\\n' > /tmp/a", "vi /tmp/a");
    type(s, "/b");
    keys(s, "Enter");
    type(s, "x");
    type(s, ":%s/x/y/g");
    keys(s, "Enter");
    type(s, ":q");
    keys(s, "Enter");
    expect(s.screen).not.toBeNull();
    type(s, ":w");
    keys(s, "Enter");
    type(s, "dd:q!");
    keys(s, "Enter");
    expect(run(s, "cat /tmp/a")).toBe("a y\n y\nc");
  });
});

describe("nano", () => {
  it("^O로 저장하고 ^X로 나간다", () => {
    const s = box();
    s.exec("nano /tmp/n");
    type(s, "hello");
    keys(s, "Enter");
    type(s, "bye");
    ctrl(s, "o");
    keys(s, "Enter");
    ctrl(s, "x");
    expect(s.screen).toBeNull();
    expect(run(s, "cat /tmp/n")).toBe("hello\nbye");
  });
  it("^X는 바뀐 내용이 있으면 저장할지 묻는다", () => {
    const s = box();
    s.exec("nano /tmp/n");
    type(s, "x");
    ctrl(s, "x");
    expect(s.screen).not.toBeNull();
    keys(s, "y", "Enter");
    expect(run(s, "cat /tmp/n")).toBe("x");
  });
});

describe("한 줄 비교", () => {
  const same = (a: string, b: string) => {
    const s = box();
    run(s, "apt install -y apache2 iptables");
    expect(s.canonical(a)).toBe(s.canonical(b));
  };
  const differ = (a: string, b: string) => expect(box().canonical(a)).not.toBe(box().canonical(b));
  it("표기만 다르면 같다", () => {
    same("apt-get install bind9 -y", "apt install bind9");
    same("sudo systemctl restart apache2.service", "service apache2 restart");
    same("systemctl enable --now apache2", "systemctl --now enable apache2");
    same("useradd -m -s /bin/bash -G ops kim", "useradd -mG ops -s /bin/bash kim");
    same("mkdir -p /a /b", "mkdir /b/ /a -p");
    same("vi /etc/hosts", "nano /etc/hosts");
    same("echo  \"a b\"  >  /tmp/x", "echo 'a b' >/tmp/x");
    same("iptables -A INPUT -p tcp --dport 22 -j ACCEPT", "iptables --append INPUT -m tcp --protocol tcp --destination-port 22 --jump ACCEPT");
    same("chmod 755 ./x", "chmod 755 /root/x");
  });
  it("뜻이 다르면 다르다", () => {
    differ("mkdir /a", "mkdir /b");
    differ("systemctl start ssh", "systemctl enable ssh");
    differ("echo a > x", "echo a >> x");
    differ("cp a b", "cp b a");
    differ("iptables -A INPUT -p tcp --dport 22 -j ACCEPT", "iptables -A INPUT -p udp --dport 22 -j ACCEPT");
  });
});

describe("채점", () => {
  it("파일을 만드는 방법이 달라도 내용이 같으면 만점", () => {
    perfect(
      [{ file: "/etc/apt/x.conf", content: "a b\nc d" }],
      ["cat <<EOF > /etc/apt/x.conf", "# 설명", "a   b", "", "c d", "EOF"],
    );
  });
  it("편집기로 쓴 것과 sed로 고친 것을 같게 본다", () => {
    perfect(["apt install -y openssh-server", "sed -i 's/^#PermitRootLogin.*/PermitRootLogin no/' /etc/ssh/sshd_config", "systemctl restart ssh"], [
      "apt install -y openssh-server",
      "echo 'PermitRootLogin no' >> /etc/ssh/sshd_config",
      "systemctl restart ssh",
    ]);
  });
  it("순서와 묶는 방법이 달라도 만점", () => {
    perfect(["apt install -y bind9 apache2", "useradd -m -s /bin/bash kim", "mkdir -p /srv/a"], ["mkdir /srv/a", "apt install bind9 -y", "useradd kim -s /bin/bash -m", "apt install apache2 -y"]);
  });
  it("빠진 줄과 틀린 줄을 가리킨다", () => {
    const r = gradeOf(["mkdir /srv/a", "useradd -m -s /bin/bash kim", "hostnamectl set-hostname srv"], ["mkdir /srv/a", "useradd -m kim"]);
    expect(r.lines.map((l) => l.status)).toEqual(["ok", expect.stringMatching(/wrong|missing/), "missing"]);
    expect(r.score).toBeLessThan(r.total);
  });
  it("설정만 바꾸고 재시작하지 않으면 감점", () => {
    const conf: Step = { file: "/etc/ssh/sshd_config.d/a.conf", content: "Port 2222" };
    const r = gradeOf(["apt install -y openssh-server", conf, "systemctl restart ssh"], ["apt install -y openssh-server", conf]);
    expect(r.lines.at(-1)!.status).toBe("missing");
  });
  it("heredoc으로 쓴 정답은 줄마다 채점한다", () => {
    const r = gradeOf(["cat > /etc/apt/x.conf << EOF", "one 1", "two 2", "EOF"], [{ file: "/etc/apt/x.conf", content: "one 1" }]);
    expect(r.lines.map((l) => `${l.item.text}=${l.status}`)).toContain("two 2=missing");
    expect(r.lines.map((l) => `${l.item.text}=${l.status}`)).toContain("one 1=ok");
  });
  it("iptables 규칙 순서가 결과를 바꾸면 표시한다", () => {
    const a = ["apt install -y iptables", "iptables -A INPUT -p tcp --dport 22 -j ACCEPT", "iptables -A INPUT -j DROP"];
    perfect(a, a);
    const r = gradeOf(a, [a[0], a[2], a[1]]);
    expect(r.score).toBeLessThan(r.total);
  });
  it("모르는 명령·패키지도 정답에 있으면 채점된다", () => {
    const a = ["apt install -y special-tool", "specialctl init --size 5", "systemctl enable --now speciald"];
    perfect(a, a);
    expect(gradeOf(a, a.slice(0, 1)).score).toBeLessThan(3);
  });
});
