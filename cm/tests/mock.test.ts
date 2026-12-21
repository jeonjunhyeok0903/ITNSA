/** 모의 과제를 사람처럼 정답과 다른 방법으로 풀어 본다. 명령은 모두 시뮬레이터 안에서만 실행된다 */
import { describe, expect, it } from "vitest";
import { grade, startSim } from "@/core/engine";
import { BUILTIN, makeSim } from "@/modules";

/** 한 줄씩 입력하고 오류가 난 줄을 모은다 */
function solve(id: string, script: string) {
  const p = BUILTIN.find((x) => x.id === id)!;
  const sim = startSim(p, makeSim);
  const errors: string[] = [];
  for (const line of script.trim().split("\n")) {
    const out = sim.exec(line);
    if (sim.failed) errors.push(`${line} → ${out.trim().split("\n")[0]}`);
  }
  sim.settle(null);
  const r = grade(p, makeSim, sim);
  const bad = r.lines
    .filter((l) => l.status !== "ok" && l.status !== "none")
    .map((l) => `${l.status}: ${l.item.text.trim()}${l.got ? ` ← ${l.got}` : ""}${l.lacks ? ` (빠짐 ${l.lacks.join(" · ")})` : ""}`);
  return { errors, bad, r };
}

const CML = `
en
conf t
ho HQ-R1
no ip domain lookup
ip route 0.0.0.0 0.0.0.0 203.0.113.1
ntp ser 10.1.20.5
logging 10.1.20.5
ip access-l ext BLOCK-TELNET
10 deny tcp any any eq 23
20 permit ip any any
ip access-l st NAT-LAN
permit 10.1.20.0 0.0.0.255
permit 10.1.10.0 0.0.0.255
int lo0
ip add 1.1.1.1 255.255.255.255
int g0/1
no shut
int g0/1.20
enc dot 20
ip add 10.1.20.1 255.255.255.0
ip nat ins
int g0/1.10
enc dot 10
ip add 10.1.10.1 255.255.255.0
ip nat ins
int g0/0
desc TO-ISP
ip add 203.0.113.2 255.255.255.252
ip nat out
ip access-g BLOCK-TELNET in
no shut
int tu0
tun so g0/0
tun dest 198.51.100.2
ip add 172.16.0.1 255.255.255.252
router ospf 1
router-id 1.1.1.1
passive-int g0/1.10
passive-int g0/1.20
net 172.16.0.0 0.0.0.3 a 0
net 10.1.20.0 0.0.0.255 a 0
net 10.1.10.0 0.0.0.255 a 0
net 1.1.1.1 0.0.0.0 a 0
ip nat in so list NAT-LAN int g0/0 over
ip dhcp ex 10.1.10.1 10.1.10.20
ip dhcp pool V10
netw 10.1.10.0 /24
def 10.1.10.1
dns 10.1.20.5
dom skill39.net
do sh ip int br
do sh run | s ospf
do wr
end`;

const PT = `
en
conf t
host SW1
ena sec Skill39
serv pass
vtp mo tr
vtp dom SKILL39
vl 99
na MGMT
vl 20
na DEV
vl 10
na SALES
span mode rap
span vl 10 root pri
no span vl 10 root pri
span vl 10 pri 4096
int r f0/21-24
sh
int r f0/1-12 , f0/13-20
sw m a
span portf
int r f0/1-12
sw a v 10
int r f0/13 - 20
sw a v 20
int r g0/1-2
channel-g 1 m act
int po1
sw m t
sw t n v 99
int vl 99
ip add 192.168.99.11 255.255.255.0
no sh
ip default-g 192.168.99.1
user admin sec Skill39
lin v 0 4
logi loc
do sh vl br
end`;

const LINUX = `
echo srv1 > /etc/hostname
hostnamectl hostname srv1
groupadd dev
for n in $(seq -w 1 5); do
useradd -m -s /bin/bash user0$n
usermod -aG dev user0$n
echo "user0$n:Skill39**" | chpasswd
done
apt update
apt-get -y install isc-dhcp-server nginx lvm2
vgcreate vg_data /dev/sdb /dev/sdc
lvcreate -n lv_share -L15G vg_data
mkfs -t ext4 /dev/mapper/vg_data-lv_share
mkdir /srv/share
cat >> /etc/fstab << EOF
/dev/vg_data/lv_share	/srv/share	ext4	defaults	0	2
EOF
mount /srv/share
chown root:dev /srv/share
chmod u=rwx,g=rwxs,o= /srv/share
mkdir -p /var/www/intra
tee /var/www/intra/index.html <<< "Intra Page"
cd /etc/nginx/sites-available
cat << 'EOF' > intra
# 사내 사이트
server {
  listen 8080;
  server_name intra.skill39.net;
  root /var/www/intra;
  index index.html;
}
EOF
cd ../sites-enabled
ln -s ../sites-available/intra .
unlink default
systemctl reload nginx
sed -i 's/INTERFACESv4=""/INTERFACESv4="ens33"/' /etc/default/isc-dhcp-server
printf 'subnet 10.10.0.0 netmask 255.255.255.0 {\\nrange 10.10.0.100 10.10.0.200;\\noption routers 10.10.0.1;\\noption domain-name-servers 10.10.0.5;\\n}\\n' > /etc/dhcp/dhcpd.conf
systemctl enable --now isc-dhcp-server
systemctl restart isc-dhcp-server
(crontab -l 2>/dev/null; echo "0 3 * * * tar czf /root/share.tgz /srv/share") | crontab -
apt install -y curl
curl localhost:8080
df -h
id user03`;

const WIN = `
Rename-Computer -NewName HQ-DC
Get-NetAdapter | New-NetIPAddress -IPAddress 172.16.1.10 -PrefixLength 24 -DefaultGateway 172.16.1.1
Get-NetAdapter | Set-DnsClientServerAddress -ServerAddresses '127.0.0.1'
Restart-Computer -Force
'DHCP','DNS','AD-Domain-Services' | Add-WindowsFeature -IncludeManagementTools
Install-ADDSForest -DomainName corp.local -DomainNetbiosName CORP
Skill39**
Skill39**
Y
Get-Disk 1 | Initialize-Disk -PartitionStyle GPT
New-Partition -DiskNumber 1 -UseMaximumSize -AssignDriveLetter
Format-Volume D -FileSystem NTFS -NewFileSystemLabel Data -Confirm:$false
md D:\\Profiles
New-SmbShare Profiles$ D:\\Profiles
Grant-SmbShareAccess Profiles$ -AccountName Everyone -AccessRight Full -Force
New-ADOrganizationalUnit -Name HQ -Path "DC=corp,DC=local"
foreach ($ou in 'Staff','Manager') {
  New-ADOrganizationalUnit -Name $ou -Path "OU=HQ,DC=corp,DC=local"
  New-ADGroup -Name "G-$ou" -SamAccountName "G-$ou" -GroupCategory Security -GroupScope Global -Path "OU=$ou,OU=HQ,DC=corp,DC=local"
}
$cred = ConvertTo-SecureString "Skill39**" -AsPlainText -Force
for ($i = 1; $i -le 10; $i++) {
  New-ADUser -Name "staff$i" -SamAccountName "staff$i" -Path "OU=Staff,OU=HQ,DC=corp,DC=local" -AccountPassword $cred
  Set-ADUser "staff$i" -PasswordNeverExpires $true -Enabled $true
}
Add-ADGroupMember G-Staff (Get-ADUser -Filter "Name -like 'staff*'")
$u = @{ Name = 'manager'; Path = 'OU=Manager,OU=HQ,DC=corp,DC=local'; AccountPassword = $cred; Enabled = $true; PasswordNeverExpires = $true }
New-ADUser @u
Add-ADPrincipalGroupMembership manager -MemberOf G-Manager
Add-DnsServerPrimaryZone -NetworkID "172.16.1.0/24" -ReplicationScope "Domain" -DynamicUpdate Secure
Add-DnsServerResourceRecord -ZoneName corp.local -A -Name www -IPv4Address 172.16.1.20
Add-DnsServerResourceRecordPtr -ZoneName 1.16.172.in-addr.arpa -Name 20 -PtrDomainName www.corp.local
Add-DnsServerForwarder 1.1.1.1
Add-DhcpServerInDC HQ-DC.corp.local 172.16.1.10
Add-DhcpServerv4Scope 172.16.1.100 172.16.1.150 LAN 255.255.255.0 -State Active
Set-DhcpServerv4OptionValue -ScopeId 172.16.1.0 -OptionId 3 -Value 172.16.1.1
Set-DhcpServerv4OptionValue -ScopeId 172.16.1.0 -OptionId 6 -Value 172.16.1.10
New-GPO -Name No-USB | Set-GPRegistryValue -Key "HKEY_LOCAL_MACHINE\\Software\\Policies\\Microsoft\\Windows\\RemovableStorageDevices" -ValueName Deny_All -Type DWord -Value 1 | New-GPLink -Target "OU=HQ,DC=corp,DC=local"
gpupdate /force
Get-ADUser -Filter * -SearchBase "OU=Staff,OU=HQ,DC=corp,DC=local" | Measure-Object`;

describe("정답과 다른 방법으로 풀어도 만점", () => {
  it.each([
    ["mock-cml-border", CML],
    ["mock-pt-core", PT],
    ["mock-linux-server", LINUX],
    ["mock-win-dc", WIN],
  ])("%s", (id, script) => {
    const { errors, bad } = solve(id, script);
    expect({ errors, bad }).toEqual({ errors: [], bad: [] });
  });
});

/** 위 풀이에서 한 곳만 틀리게 바꾼다. 바꾼 곳과 관련된 줄만 감점돼야 한다 */
const MISTAKES: [string, string, string, string, string, string[]][] = [
  // 이름, 문제, 풀이, 원래 줄, 틀린 줄, 감점되는 줄
  ["와일드카드 대신 서브넷 마스크", "mock-cml-border", CML, "net 10.1.10.0 0.0.0.255 a 0", "net 10.1.10.0 0.0.0.127 a 0", ["network 10.1.10.0 0.0.0.255 area 0"]],
  ["no shutdown 빼먹음", "mock-cml-border", CML, "ip access-g BLOCK-TELNET in\nno shut", "ip access-g BLOCK-TELNET in", ["no shutdown"]],
  ["ACL 방향 반대", "mock-cml-border", CML, "ip access-g BLOCK-TELNET in", "ip access-g BLOCK-TELNET out", ["ip access-group BLOCK-TELNET in"]],
  ["ACL 순서 반대", "mock-cml-border", CML, "10 deny tcp any any eq 23\n20 permit ip any any", "10 permit ip any any\n20 deny tcp any any eq 23", ["permit ip any any"]],
  ["overload 빠짐", "mock-cml-border", CML, "int g0/0 over", "int g0/0", ["ip nat inside source list NAT-LAN interface GigabitEthernet0/0 overload"]],
  ["네이티브 VLAN 다름", "mock-pt-core", PT, "sw t n v 99", "sw t n v 10", ["switchport trunk native vlan 99"]],
  ["LACP 대신 PAgP", "mock-pt-core", PT, "channel-g 1 m act", "channel-g 1 m des", ["channel-group 1 mode active"]],
  ["포트 범위 하나 모자람", "mock-pt-core", PT, "int r f0/1-12\n", "int r f0/1-11\n", ["switchport access vlan 10"]],
  ["setgid 빠짐", "mock-linux-server", LINUX, "chmod u=rwx,g=rwxs,o= /srv/share", "chmod 770 /srv/share", ["chmod 2770 /srv/share"]],
  ["fstab에 안 적고 마운트만", "mock-linux-server", LINUX, "cat >> /etc/fstab << EOF\n/dev/vg_data/lv_share\t/srv/share\text4\tdefaults\t0\t2\nEOF\nmount /srv/share", "mount /dev/vg_data/lv_share /srv/share", ['echo "/dev/vg_data/lv_share /srv/share ext4 defaults 0 2" >> /etc/fstab']],
  ["nginx 재시작 안 함", "mock-linux-server", LINUX, "systemctl reload nginx", "nginx -t", ["systemctl restart nginx"]],
  ["cron 시각 다름", "mock-linux-server", LINUX, "0 3 * * *", "3 0 * * *", ['echo "0 3 * * * tar czf /root/share.tgz /srv/share" | crontab -']],
  ["도메인 로컬 그룹", "mock-win-dc", WIN, "-GroupScope Global", "-GroupScope DomainLocal", ["'Manager','Staff' | % { New-ADGroup \"G-$_\" -GroupScope Global -Path \"OU=$_,OU=HQ,DC=corp,DC=local\" }"]],
  ["공유 이름 $ 빠짐", "mock-win-dc", WIN, "New-SmbShare Profiles$ D:\\Profiles\nGrant-SmbShareAccess Profiles$", "New-SmbShare Profiles D:\\Profiles\nGrant-SmbShareAccess Profiles", ["New-SmbShare -Name 'Profiles$' -Path D:\\Profiles -FullAccess Everyone"]],
  ["DHCP 끝 주소 다름", "mock-win-dc", WIN, "172.16.1.150 LAN", "172.16.1.200 LAN", ["Add-DhcpServerv4Scope -Name LAN -StartRange 172.16.1.100 -EndRange 172.16.1.150 -SubnetMask 255.255.255.0"]],
  ["GPO 연결 빼먹음", "mock-win-dc", WIN, ' | New-GPLink -Target "OU=HQ,DC=corp,DC=local"', "", ["New-GPLink No-USB -Target 'OU=HQ,DC=corp,DC=local'"]],
];

describe("한 곳만 틀리면 그 줄만 감점된다", () => {
  it.each(MISTAKES)("%s", (_name, id, script, from, to, want) => {
    expect(script.split(from).length).toBeGreaterThan(1);
    const { r } = solve(id, script.replace(from, () => to));
    expect(r.lines.filter((l) => l.status !== "ok" && l.status !== "none").map((l) => l.item.text.trim())).toEqual(want);
  });
});

it("vim 명령줄에 한꺼번에 들어온 줄바꿈도 Enter로 처리한다", () => {
  const sim = startSim(BUILTIN.find((x) => x.id === "mock-linux-server")!, makeSim);
  sim.exec("vim /root/a");
  sim.screen!.paste("ihello");
  sim.screen!.key({ key: "Escape" });
  sim.screen!.paste(":wq\n");
  expect(sim.screen?.done ?? true).toBe(true);
  sim.resume?.();
  expect(sim.exec("cat /root/a")).toContain("hello");
});
