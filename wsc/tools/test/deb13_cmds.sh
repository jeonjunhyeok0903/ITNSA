#!/bin/bash
# data/grading_deb13.js(1과제 채점 명령 Debian 13.2 대체)가 기대는 사실을 Debian 13.2 VM 한 대에서 확인한다.
#   쓰는 곳: 학교 서버 등에 새로 만든 **버려도 되는** Debian 13.2 VM (패키지를 설치하고 cron·nf_conntrack을 건드림)
#   실행: sudo WSC_DEB13_FORCE=1 bash tools/test/deb13_cmds.sh        (인터넷 연결 필요 — apt로 kea·cron 설치)
#   결과: 항목마다 O/X 한 줄 + 마지막에 합계. 전부 O면 data/grading_deb13.js의 verified에 날짜·VM·결과를 적고 PR.
#   이 스크립트는 "명령이 Debian 13에서 돌아가고 원하는 줄을 보여 주는가"만 본다 — 과제 전체 모범답안 실검증은 아님.
set -u
[ "$(id -u)" = 0 ] || { echo "root로 실행하세요"; exit 2; }
[ "${WSC_DEB13_FORCE:-}" = 1 ] || { echo "버려도 되는 VM에서만: WSC_DEB13_FORCE=1 을 붙여 실행하세요"; exit 2; }
export LANG=C.UTF-8
pass=0; fail=0
ok() { echo "O  $1"; pass=$((pass+1)); }
no() { echo "X  $1${2:+ — $2}"; fail=$((fail+1)); }
chk() { if eval "$2" >/dev/null 2>&1; then ok "$1"; else no "$1" "${3:-}"; fi; }

echo "== 환경"
grep PRETTY_NAME /etc/os-release; uname -r; journalctl --version | head -1

echo "== 1. rsyslog가 없어 원본 로그 파일이 없음 (대체가 필요한 이유)"
chk "rsyslog 미설치" "! dpkg -s rsyslog 2>/dev/null | grep -q '^Status: install ok'" "rsyslog가 깔려 있음 — 원본 명령도 동작하는 환경(기본 설치가 아님)"
for f in /var/log/syslog /var/log/auth.log /var/log/mail.log; do chk "$f 없음" "[ ! -e $f ]"; done

echo "== 2. journalctl 옵션 (2021-1 28번·2024-1 5번·2023-1 13번·2024-1 24번)"
touch /tmp/wsc-mark-t; sleep 1
logger -p auth.info  "wsc-deb13-auth-$$"
logger -p authpriv.info "wsc-deb13-authpriv-$$"
logger -p mail.info  "wsc-deb13-mail-$$"
logger -p user.info  "wsc-deb13-user-$$"
sleep 1
out=$(journalctl --since "@$(stat -c %Y /tmp/wsc-mark-t)" --no-pager SYSLOG_FACILITY=4 SYSLOG_FACILITY=10)
chk "--since @<시각> + facility 4·10 = auth·authpriv 줄만" "echo \"\$out\" | grep -q wsc-deb13-auth-$$ && echo \"\$out\" | grep -q wsc-deb13-authpriv-$$ && ! echo \"\$out\" | grep -q wsc-deb13-user-$$"
out=$(journalctl --since "@$(stat -c %Y /tmp/wsc-mark-t)" --no-pager SYSLOG_FACILITY=2)
chk "facility 2 = mail 줄만" "echo \"\$out\" | grep -q wsc-deb13-mail-$$ && ! echo \"\$out\" | grep -q wsc-deb13-auth-$$"
( timeout 4 journalctl -f -n 0 --no-pager SYSLOG_FACILITY=2 > /tmp/wsc-follow.txt 2>&1 & ); sleep 2
logger -p mail.info "wsc-deb13-follow-$$"; sleep 3
chk "journalctl -f -n 0 = 옛 줄 없이 새 줄만" "grep -q wsc-deb13-follow-$$ /tmp/wsc-follow.txt && ! grep -q wsc-deb13-mail-$$ /tmp/wsc-follow.txt" "$(head -c 200 /tmp/wsc-follow.txt)"

echo "== 3. cron 기록 (2020-1 34번)"
# 클라우드 이미지·오래된 설치는 패키지 목록이 비었거나 낡았다 — 먼저 받는다(2026-12-14: 안 하면 cron·kea 설치가 조용히 실패해 X 5개가 났음)
apt-get update -qq >/dev/null 2>&1 || echo "   경고: apt-get update 실패 — 인터넷 연결 확인"
dpkg -s cron 2>/dev/null | grep -q '^Status: install ok' && echo "   참고: cron이 이미 깔려 있음(netinst 표준 설치)" || echo "   참고: cron이 기본으로 없음(클라우드 이미지 등) — 설치함"
apt-get install -y -qq cron >/dev/null 2>&1
chk "cron 설치됨" "dpkg -s cron | grep -q '^Status: install ok'"
systemctl enable --now cron >/dev/null 2>&1
printf '#!/bin/sh\ntrue\n' > /usr/local/bin/backup.sh; chmod +x /usr/local/bin/backup.sh
echo '* * * * * root /usr/local/bin/backup.sh' > /etc/cron.d/wsc-deb13
echo "   cron 한 번 돌 때까지 최대 70초 기다림"; for i in $(seq 14); do sleep 5; journalctl -t CRON --no-pager | grep -q 'CRON.*backup.sh' && break; done
line=$(journalctl -t CRON --no-pager | egrep 'CRON.*backup.sh' | awk '{print $3, $8}' | tail -1)
chk "journalctl -t CRON … | awk '{print \$3, \$8}' = 시각 + (/usr/local/bin/backup.sh)" "echo \"\$line\" | grep -Eq '^[0-9]{2}:[0-9]{2}:[0-9]{2} \(/usr/local/bin/backup.sh\)'" "출력: $line"
rm -f /etc/cron.d/wsc-deb13

echo "== 4. conntrack (2020-1 36번)"
modprobe nf_conntrack 2>/dev/null
chk "nf_conntrack 올린 뒤 /proc/sys/net/netfilter/nf_conntrack_count 있음" "test -e /proc/sys/net/netfilter/nf_conntrack_count"
if [ -e /proc/net/nf_conntrack ]; then echo "   참고: /proc/net/nf_conntrack도 있음(이 커널은 NF_CONNTRACK_PROCFS 켬)"; else echo "   참고: /proc/net/nf_conntrack 없음(원본 명령의 -e 판정은 이 커널에서 0)"; fi

echo "== 5. Kea 리스 파일 (2020-1 8·9번)"
apt-get install -y -qq kea-dhcp4-server >/dev/null 2>&1
chk "kea-dhcp4-server 설치됨" "dpkg -s kea-dhcp4-server | grep -q '^Status: install ok'"
chk "기본 설정이 memfile" "grep -q '\"memfile\"' /etc/kea/kea-dhcp4.conf"
grep -n 'name' /etc/kea/kea-dhcp4.conf | grep -i lease | head -3
systemctl restart kea-dhcp4-server >/dev/null 2>&1; sleep 2
chk "/var/lib/kea/kea-leases4.csv 생김(리스 없어도 머리 줄)" "test -e /var/lib/kea/kea-leases4.csv" "$(ls /var/lib/kea 2>&1 | tr '\n' ' ')"
hdr=$(head -1 /var/lib/kea/kea-leases4.csv 2>/dev/null)
chk "머리 줄에 address·hostname·fqdn_fwd·fqdn_rev" "echo \"\$hdr\" | tr ',' '\n' | grep -qx address && echo \"\$hdr\" | tr ',' '\n' | grep -qx hostname && echo \"\$hdr\" | tr ',' '\n' | grep -qx fqdn_fwd && echo \"\$hdr\" | tr ',' '\n' | grep -qx fqdn_rev" "머리 줄: $hdr"
echo "   머리 줄: $hdr"

echo "== 6. DHCP 클라이언트 (2020-1 8번 file 쪽 — 리스 파일 대신 ip addr)"
for p in dhcpcd-base isc-dhcp-client network-manager; do dpkg -s $p 2>/dev/null | grep -q '^Status: install ok' && echo "   설치됨: $p"; done
ip -4 -o addr show scope global
chk "ip -4 -o addr show scope global 이 주소를 보여 줌" "ip -4 -o addr show scope global | grep -q 'inet '"

echo "== 합계: O $pass · X $fail"
[ "$fail" = 0 ]
