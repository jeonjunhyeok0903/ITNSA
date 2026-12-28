# 학교 서버 랩의 서버 쪽 작업(libvirt) — kvm.js가 ssh로 이 글을 보내 sudo python3로 돌린다(서버에 이 파일을 남기지 않음)
#   입력: 전역 JOB = {cmd: base|mem|up|apply|grade|exec|snapshot|revert|down|status, …}   출력: 진행 줄 + 마지막에 "@@RESULT <json>"
#   게스트 제어 = QEMU 게스트 에이전트(virtio 채널) — 관리용 NIC가 없어 과제 구성이 그대로다(VMware의 vmrun과 같은 방식)
#   지우는 것은 이름이 "wsc-lab-<과제>-"로 시작하는 VM, <dir>/lab/<과제>/ 폴더, 그 과제의 "wsc-…" 구간 네트워크뿐. 다른 VM(deb13-test 등)은 건드리지 않음
import base64, hashlib, json, os, re, shutil, subprocess, sys, time
import xml.etree.ElementTree as ET
import libvirt, libvirt_qemu

libvirt.registerErrorHandler(lambda *_: None, None)
C = libvirt.open('qemu:///system')
DIR = JOB['dir']
BASE = os.path.join(DIR, JOB['baseName'])
ERR = libvirt.libvirtError


def say(m): print(m, flush=True)
def die(m): say('✗ ' + m); sys.exit(1)
def result(o): print('@@RESULT ' + json.dumps(o, ensure_ascii=False), flush=True)
def q(s): return "'" + s.replace("'", "'\\''") + "'"


def run(*a):
    r = subprocess.run(a, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    if r.returncode: die(' '.join(a[:3]) + ' 실패: ' + r.stdout[-800:])
    return r.stdout


# ── 게스트 에이전트 ──
def agent(dom, cmd, args=None, timeout=15):
    j = {'execute': cmd}
    if args is not None: j['arguments'] = args
    return json.loads(libvirt_qemu.qemuAgentCommand(dom, json.dumps(j), timeout, 0))['return']


def wait(dom, limit=240):
    t0 = time.time()
    while time.time() - t0 < limit:
        try:
            agent(dom, 'guest-ping', timeout=5)
            return int(time.time() - t0)
        except ERR: time.sleep(2)
    return -1


def put(dom, path, text):
    h = agent(dom, 'guest-file-open', {'path': path, 'mode': 'w'})
    try:
        b = text.encode()
        for i in range(0, len(b), 60000):
            agent(dom, 'guest-file-write', {'handle': h, 'buf-b64': base64.b64encode(b[i:i + 60000]).decode()})
    finally: agent(dom, 'guest-file-close', {'handle': h})


def sh(dom, text, limit=1800):  # 과제에서 VM 안에 VM을 설치하면 10분이 넘는다
    """스크립트를 파일로 넣고 실행 → (종료 코드, 출력). 시간이 지나면 코드 124. 에이전트는 umask 0으로 돌아서 022로 맞춘다"""
    f = '/root/.wsc-step.sh'
    put(dom, f, text)
    pid = agent(dom, 'guest-exec', {'path': '/bin/bash', 'arg': ['-c', 'umask 022; exec timeout %d /bin/bash %s 2>&1 </dev/null' % (limit, f)], 'capture-output': True})['pid']
    t0 = time.time()
    while time.time() - t0 < limit + 30:
        s = agent(dom, 'guest-exec-status', {'pid': pid})
        if s['exited']: return s.get('exitcode', 255), base64.b64decode(s.get('out-data', '')).decode('utf-8', 'replace')
        time.sleep(0.15 if time.time() - t0 < 5 else 1)
    return 124, '(시간 초과)'


# ── 이름 ──
def vm(h): return 'wsc-lab-%s-%s' % (JOB['task'], h)
def netname(seg): return 'wsc-' + hashlib.md5(seg.encode()).hexdigest()[:8]  # 브리지 이름은 15자까지
def labdir(): return os.path.join(DIR, 'lab', JOB['task'])


def mac(h, i):
    d = hashlib.md5(('%s|%s|%d' % (JOB['task'], h, i)).encode()).digest()
    return '52:54:00:%02x:%02x:%02x' % tuple(d[:3])


def look(h):
    try: return C.lookupByName(vm(h))
    except ERR: return None


def need(h):
    d = look(h)
    if not d: die(h + ': VM 없음 — 먼저 up')
    if not d.isActive():
        d.create()
        if wait(d) < 0: die(h + ': 켰지만 응답 없음')
    return d


def virt_install(name, disks, mem, nets, extra=()):
    # 디스크는 SCSI — VMware 랩처럼 시스템 = sda, 추가 디스크 = sdb·sdc…
    # 화면 장치(VGA)가 없으면 데비안 클라우드 이미지의 GRUB이 되풀이 재시작한다(인수인계 카드 2) → vnc를 붙인다
    a = ['virt-install', '--connect', 'qemu:///system', '--name', name, '--memory', str(mem), '--vcpus', '1', '--cpu', 'host-passthrough',
         '--import', '--os-variant', 'debian11', '--controller', 'type=scsi,model=virtio-scsi', '--graphics', 'vnc,listen=127.0.0.1',
         '--channel', 'unix,target.type=virtio,target.name=org.qemu.guest_agent.0', '--noautoconsole', *extra]
    for d in disks: a += ['--disk', 'path=%s,format=qcow2,bus=scsi' % d]
    for n in nets: a += ['--network', n]
    run(*a)
    return C.lookupByName(name)


def remove_vm(dom):
    if dom.isActive(): dom.destroy()
    dom.undefineFlags(libvirt.VIR_DOMAIN_UNDEFINE_SNAPSHOTS_METADATA | libvirt.VIR_DOMAIN_UNDEFINE_NVRAM | libvirt.VIR_DOMAIN_UNDEFINE_MANAGED_SAVE)


# ── base: 공식 클라우드 이미지 → 경기 환경(netinst)에 가깝게 고친 랩 이미지 ──
BASE_SH = r'''set -e
export DEBIAN_FRONTEND=noninteractive
echo "root:$PW" | chpasswd; echo "sysop:$PW" | chpasswd
apt-get install -y -qq ifupdown cron apt-utils >/dev/null
# 로컬 패키지 저장소(경기장 DVD 역할)는 정리 뒤에 받는다 — 지워진 의존 패키지까지 들어가게. 그동안 이름 풀이는 고정 resolv.conf로
rm -f /etc/ssh/sshd_config.d/*cloud* /etc/sudoers.d/90-cloud-init-users
# 클라우드 이미지는 sshd 암호 로그인을 꺼 둠 → 데비안 패키지 기본 파일로(netinst와 같음 — 과제의 sysop scp가 암호로 됨)
cp /usr/share/openssh/sshd_config /etc/ssh/sshd_config
# netinst에 없는 것: systemd-resolved(켜져 있으면 curl이 /etc/resolv.conf를 안 따름) · libnss-myhostname(자기 IP의 역방향 이름이 DNS 대신 호스트명이 됨 → GSSAPI 실패) · netplan · cloud-init · 자동 업데이트
apt-get purge -y -qq systemd-resolved libnss-resolve libnss-myhostname netplan.io cloud-init cloud-guest-utils unattended-upgrades >/dev/null
apt-get autoremove -y -qq --purge >/dev/null
systemctl disable systemd-networkd.service systemd-networkd.socket systemd-networkd-wait-online.service systemd-network-generator.service 2>/dev/null || true
rm -rf /etc/netplan /etc/cloud /var/lib/cloud; mkdir -p /etc/systemd/network; rm -f /etc/systemd/network/*
rm -f /etc/resolv.conf; echo 'nameserver 192.168.122.1' > /etc/resolv.conf
printf 'auto lo\niface lo inet loopback\n\nsource /etc/network/interfaces.d/*\n' > /etc/network/interfaces
mkdir -p /etc/network/interfaces.d; rm -f /etc/network/interfaces.d/*
apt-get clean
for p in $PKGS; do apt-get install -y -qq --download-only "$p" >/dev/null; done
mkdir -p /srv/wsc-repo; mv /var/cache/apt/archives/*.deb /srv/wsc-repo/
cd /srv/wsc-repo; apt-ftparchive packages . > Packages
apt-get purge -y -qq apt-utils >/dev/null; apt-get autoremove -y -qq --purge >/dev/null
mkdir -p /root/apt-online; mv /etc/apt/sources.list.d/* /root/apt-online/ 2>/dev/null || true
echo 'deb [trusted=yes] file:/srv/wsc-repo ./' > /etc/apt/sources.list
rm -rf /var/lib/apt/lists/*; apt-get update -qq
for p in $PKGS; do apt-get install -s -qq "$p" >/dev/null || { echo "로컬 저장소에서 설치 안 됨: $p"; exit 1; }; done
INFO="Debian $(cat /etc/debian_version) · 커널 $(uname -r) · 패키지 $(dpkg -l | grep -c ^ii)개 · 로컬 저장소 $(ls /srv/wsc-repo/*.deb | wc -l)개 $(du -sh /srv/wsc-repo | cut -f1)"
# 복제본마다 새로 만들어지는 것
rm -f /etc/ssh/ssh_host_* /var/lib/systemd/random-seed; truncate -s 0 /etc/machine-id
rm -rf /var/log/journal/* /root/.bash_history
echo "$INFO"
'''


def cmd_base():
    if os.path.exists(BASE) and not JOB.get('force'): die('이미 있음: %s (다시 만들려면 --force)' % BASE)
    lab = os.path.join(DIR, 'lab')
    if os.path.isdir(lab) and os.listdir(lab): die('이 이미지를 쓰는 랩이 있음 — 먼저 down: ' + ', '.join(os.listdir(lab)))
    src = os.path.join(DIR, JOB['cloudImage'])
    if not os.path.exists(src): die('클라우드 이미지 없음: ' + src)
    name, tmp = 'wsc-lab-base-build', os.path.join(DIR, 'base-build')
    try: remove_vm(C.lookupByName(name))
    except ERR: pass
    shutil.rmtree(tmp, ignore_errors=True); os.makedirs(tmp)
    disk = tmp + '/disk.qcow2'
    run('qemu-img', 'create', '-q', '-f', 'qcow2', '-F', 'qcow2', '-b', src, disk, '20G')
    with open(tmp + '/user-data', 'w') as f:
        f.write('#cloud-config\nusers:\n  - name: sysop\n    shell: /bin/bash\n    lock_passwd: false\npackage_update: true\npackages: [qemu-guest-agent]\nruncmd:\n  - systemctl start qemu-guest-agent\n')
    with open(tmp + '/meta-data', 'w') as f: f.write('instance-id: wsc-base\nlocal-hostname: debian\n')
    run('cloud-localds', tmp + '/seed.iso', tmp + '/user-data', tmp + '/meta-data')
    say('랩 이미지 만드는 중 (클라우드 이미지 부팅 → 정리 → 패키지 저장소)…')
    dom = virt_install(name, [disk], 1024, ['network=default,model=virtio'], ['--disk', 'path=%s/seed.iso,device=cdrom' % tmp])
    if wait(dom, 420) < 0: die('게스트 에이전트 응답 없음 — 인터넷(apt) 확인. VM %s은 남겨 둠' % name)
    c, o = sh(dom, 'cloud-init status --wait >/dev/null; PW=%s; PKGS=%s\n' % (q(JOB['password']), q(' '.join(JOB['packages']))) + BASE_SH, 2400)
    if c: die('이미지 정리 실패(%d):\n%s\nVM %s은 남겨 둠' % (c, o[-1500:], name))
    info = o.strip().split('\n')[-1]
    say('  ' + info)
    dom.shutdown()
    for _ in range(90):
        if not dom.isActive(): break
        time.sleep(1)
    else: die('정상 종료 안 됨')
    run('qemu-img', 'convert', '-O', 'qcow2', '-c', disk, BASE + '.new'); os.replace(BASE + '.new', BASE)
    with open(BASE + '.pkgs', 'w') as f: f.write('\n'.join(sorted(JOB['packages'])) + '\n')
    remove_vm(dom); shutil.rmtree(tmp)
    say('✓ %s (%d MB)' % (BASE, os.path.getsize(BASE) >> 20))
    result({'info': info})


# ── up: VM 만들기 ──
READY = '/root/.wsc-ready'  # 게스트 설정이 끝난 VM 표시
IFN = ['ens33'] + ['ens%d' % n for n in range(37, 47)]  # VMware 데비안과 같은 이름(모범답안 초안 관례)


def setup_sh(h):
    n = h['name']
    s = ['set -e', 'hostnamectl set-hostname ' + q(n), "sed -i '/^127\\.0\\.1\\.1/d' /etc/hosts", 'echo %s >> /etc/hosts' % q('127.0.1.1 ' + n + (' ' + n.split('.')[0] if h.get('gui') and '.' in n else '')),
         'ssh-keygen -A >/dev/null', 'systemctl reset-failed ssh; systemctl restart ssh',  # 키 없이 부팅하며 연달아 실패 → 재시작 한도에 걸려 있음
         ': > /etc/network/interfaces.d/wsc', ': > /etc/resolv.conf']
    gui = h.get('gui')  # GUI 데비안(클라이언트)은 NetworkManager가 'Wired connection 1'로 NIC를 잡는다(채점이 nmcli를 씀) — lab.ps1과 같게
    if gui: s.append('DEBIAN_FRONTEND=noninteractive apt-get install -y -qq network-manager >/dev/null 2>&1; systemctl enable --now NetworkManager; nmcli -t -f NAME,TYPE con show | grep ":802-3-ethernet$" | cut -d: -f1 | while read -r c; do nmcli con delete "$c" >/dev/null; done')
    for i, nic in enumerate(h['nics']):
        d, m = IFN[i], mac(n, i)
        s += ["printf '[Match]\\nMACAddress=%s\\n[Link]\\nName=%s\\n' > /etc/systemd/network/10-%s.link" % (m, d, d),
              'O=$(ip -o link | grep -i %s | cut -d: -f2 | tr -d " ")' % m,
              '[ "$O" = %s ] || { ip link set "$O" down; ip link set "$O" name %s; }' % (d, d)]
        if gui:
            o = ['ipv4.method manual ipv4.addresses ' + ','.join(nic['ip4']) + (' ipv4.gateway ' + nic['gw4'] if nic.get('gw4') else '') if nic.get('ip4') else 'ipv4.method auto',
                 'ipv6.method manual ipv6.addresses ' + ','.join(nic['ip6']) + (' ipv6.gateway ' + nic['gw6'] if nic.get('gw6') else '') if nic.get('ip6') else 'ipv6.method auto']
            s.append("nmcli con add type ethernet ifname %s con-name 'Wired connection %d' %s >/dev/null" % (d, i + 1, ' '.join(o)))
            if nic.get('ip4'): s.append("nmcli con up 'Wired connection %d' >/dev/null" % (i + 1))
            continue
        c = ['auto ' + d]
        for k, fam, gw in (('ip4', 'inet', 'gw4'), ('ip6', 'inet6', 'gw6')):
            for j, a in enumerate(nic.get(k) or []):
                c += ['iface %s %s static' % (d, fam), '    address ' + a]
                if j == 0 and nic.get(gw): c.append('    gateway ' + nic[gw])
        if not nic.get('ip4'): c.append('iface %s inet dhcp' % d)
        s.append("cat >> /etc/network/interfaces.d/wsc <<'EOF'\n%s\nEOF" % '\n'.join(c))
        s.append('ifup ' + d if nic.get('ip4') else 'timeout 10 ifup %s || true' % d)  # DHCP 서버는 과제에서 만드는 것일 수 있음
    return '\n'.join(s + ['touch ' + READY]) + '\n'


# 직접 풀기(kvm.js practice): 랩이 넣은 이름·주소를 지워 설치 직후처럼. 랜카드 이름(ens33…)은 그대로 둔다
BLANK_SH = r'''rm -f /etc/network/interfaces.d/wsc
printf 'source /etc/network/interfaces.d/*\n\nauto lo\niface lo inet loopback\n' > /etc/network/interfaces
for i in /sys/class/net/ens*; do i=${i##*/}; ip addr flush dev $i; ip link set $i down; done
: > /etc/resolv.conf
'''
BLANK_NAME_SH = r'''hostnamectl set-hostname debian; sed -i 's/^127\.0\.1\.1.*/127.0.1.1 debian/' /etc/hosts
'''


# 지급 재료: 파일 묶음 ISO와 데비안 DVD(서버의 <dir> 안, 만드는 법 LAB_NOTES.md). 파일은 /root에 복사하고 뺀다, DVD는 꽂아 둔 채 debian.iso로 보이게 한다
MAT_ISO, IMG_ISO, DVD_ISO = 'wsc-mat22.iso', 'wsc-materials.iso', 'debian-13.2-dvd1.iso'


def plug(d, iso, dev, serial):
    path = os.path.join(DIR, iso)
    if not os.path.exists(path): say('  ⚠ 지급 재료가 서버에 없음: %s' % path); return None
    x = "<disk type='file' device='disk'><driver name='qemu' type='raw'/><source file='%s'/><target dev='%s' bus='virtio'/><readonly/><serial>%s</serial></disk>" % (path, dev, serial)
    d.attachDeviceFlags(x, libvirt.VIR_DOMAIN_AFFECT_LIVE | libvirt.VIR_DOMAIN_AFFECT_CONFIG)
    return x


# QEMU는 블록 장치를 파일 자리에 둘 수 없다("regular file 아님") → PC 랩(lab.ps1)처럼 qemu-storage-daemon으로 장치를 파일로 내보낸다
ISO_SH = r'''set -e
export DEBIAN_FRONTEND=noninteractive
apt-get install -y -qq qemu-utils >/dev/null
I=/var/lib/libvirt/images/debian.iso; mkdir -p ${I%/*}; rm -f $I
printf '%s\n' '[Unit]' 'Before=libvirtd.service' '[Service]' "ExecStartPre=/bin/sh -c 'rm -f $I; touch $I'" "ExecStart=/usr/bin/qemu-storage-daemon --blockdev driver=host_device,node-name=d,filename=/dev/disk/by-id/virtio-wscdvd,read-only=on --export type=fuse,id=e,node-name=d,mountpoint=$I,allow-other=on" 'Restart=on-failure' '[Install]' 'WantedBy=multi-user.target' > /etc/systemd/system/wsc-iso.service
systemctl daemon-reload; systemctl enable -q --now wsc-iso
for i in $(seq 30); do [ "$(stat -c %s $I)" -gt 1000000000 ] && exit 0; sleep 1; done; exit 1
'''


def give(d, h, m):
    wait_dev = 'for i in $(seq 30); do [ -e /dev/disk/by-id/virtio-%s ] && break; sleep 1; done; '
    bad = 0
    img = [f for f in m['files'] if f in ('gitea.docker', 'golang.docker')]  # ISO 안에는 <이름>.tar
    for iso, tag, dev, copies in ((MAT_ISO, 'wscmat', 'vdy', ['$M/%s /root/' % f for f in m['files'] if f not in img]),
                                  (IMG_ISO, 'wscimg', 'vdx', ['$M/%s.tar /root/%s' % (f[:-7], f) for f in img])):
        if not copies: continue
        x = plug(d, iso, dev, tag)
        if not x: return 1
        c, o = sh(d, 'set -e\n' + wait_dev % tag + 'M=/mnt/%s; mkdir -p $M; mount -o ro /dev/disk/by-id/virtio-%s $M; %s; umount $M; rmdir $M' % (tag, tag, '; '.join('cp ' + c for c in copies)), 600)
        if c: say('  ✗ %s: 지급 파일 복사 실패 %s' % (h, o.strip()[-200:])); bad = 1
        d.detachDeviceFlags(x, libvirt.VIR_DOMAIN_AFFECT_LIVE | libvirt.VIR_DOMAIN_AFFECT_CONFIG)
        for _ in range(30):  # 빼는 것은 비동기 — 스냅샷에 남지 않게 기다린다
            if iso not in d.XMLDesc(): break
            time.sleep(1)
    if m['dvd']:
        if not plug(d, DVD_ISO, 'vdz', 'wscdvd'): return 1
        c, o = sh(d, wait_dev % 'wscdvd' + ISO_SH, 300)
        if c: say('  ✗ %s: DVD를 못 꽂음 %s' % (h, o.strip()[-200:])); bad = 1
    if not bad: say('  ✓ %s: 지급 재료 %s' % (h, ' '.join(m['files'] + (['debian.iso'] if m['dvd'] else []))))
    return bad


def cmd_mem():
    """랩에 쓸 수 있는 메모리 — 이미 만든 VM 가운데 꺼져 있는 것은 켜지면 쓸 몫을 빼 둔다"""
    with open('/proc/meminfo') as f: avail = int(re.search(r'MemAvailable:\s+(\d+)', f.read()).group(1)) >> 10
    have = {h['name']: look(h['name']) for h in JOB['hosts']}
    off = sum(d.maxMemory() >> 10 for d in have.values() if d and not d.isActive())
    result({'avail': avail - off, 'have': [n for n, d in have.items() if d]})


def cmd_up():
    if not os.path.exists(BASE): die('랩 이미지 없음 — 먼저: node tools/vmlab/kvm.js base')
    try:
        with open(BASE + '.pkgs') as f: built = set(f.read().split())
    except OSError: built = None
    more = sorted(set(JOB.get('packages') or []) - built) if built is not None else []
    if built is None or more: say('⚠ 랩 이미지가 지금 패키지 목록보다 옛것일 수 있음%s → 설치가 실패하면: node tools/vmlab/kvm.js base --force (랩을 모두 지운 뒤)' % (': ' + ' '.join(more) if more else ''))
    hs = JOB['hosts']; new = [h for h in hs if not look(h['name'])]
    with open('/proc/meminfo') as f: avail = int(re.search(r'MemAvailable:\s+(\d+)', f.read()).group(1)) >> 10
    want = sum(h['mem'] for h in new)
    if want + 512 > avail: die('메모리 부족: 새 VM %d대 %dMB 필요, 서버 여유 %dMB(512MB는 남김) — VM 수나 --mem을 줄이세요' % (len(new), want, avail))
    for seg in JOB['segments']:
        n = netname(seg)
        try: net = C.networkLookupByName(n)
        except ERR: net = C.networkDefineXML("<network ipv6='yes'><name>%s</name><bridge name='%s' stp='off' delay='0'/></network>" % (n, n))
        if not net.isActive(): net.create()
        say('구간 %s = %s (바깥과 안 통함)' % (seg, n))
    os.makedirs(labdir(), exist_ok=True)
    for h in new:
        disk = '%s/%s.qcow2' % (labdir(), h['name'])
        run('qemu-img', 'create', '-q', '-f', 'qcow2', '-F', 'qcow2', '-b', BASE, disk, '20G')
        more = ['%s/%s-disk%d.qcow2' % (labdir(), h['name'], i + 1) for i in range(h['disks'])]
        for f in more: run('qemu-img', 'create', '-q', '-f', 'qcow2', f, '%dG' % h['diskGB'])
        virt_install(vm(h['name']), [disk] + more, h['mem'], ['network=%s,model=virtio,mac=%s' % (netname(n['segment']), mac(h['name'], i)) for i, n in enumerate(h['nics'])])
    bad = done = 0
    for h in hs:
        d = look(h['name'])
        if not d.isActive(): d.create()
        if wait(d) < 0: say('  ✗ %s: 부팅 응답 없음' % h['name']); bad += 1; continue
        if h not in new and not sh(d, 'test -e ' + READY)[0]: say('  = %s: 이미 있음' % h['name']); continue
        c, o = sh(d, setup_sh(h), 90)
        say('  %s %s: %s' % ('✗' if c else '✓', h['name'], o.strip()[-400:] if c else ', '.join(a for n in h['nics'] for a in (n.get('ip4') or ['DHCP']))))
        bad += bool(c); done += not c
    for h in new:
        m = JOB.get('materials', {}).get(h['name'])
        if m: bad += give(look(h['name']), h['name'], m)
    if bad: die('%d대 실패' % bad)
    if JOB.get('blank'):
        # 방금 만든 VM만 — 이미 있던 VM(풀던 것)은 지우지 않는다. GUI 장비의 NIC는 NetworkManager 몫이라 이름만
        for h in new:
            c, o = sh(look(h['name']), ('' if h.get('gui') else BLANK_SH) + BLANK_NAME_SH, 60)
            if c: die('%s: 빈 상태로 만들지 못함 %s' % (h['name'], o.strip()[-200:]))
        if new: say('✓ %d대를 설치 직후 상태로 (이름 debian · 주소 없음)' % len(new))
        if len(new) < len(hs): say('⚠ 이미 있던 VM %d대는 지난 작업 상태 그대로입니다. 처음부터 하려면 revert(지난번도 practice였을 때) 또는 down 뒤 practice' % (len(hs) - len(new)))
    if done or any(SNAP not in look(h['name']).snapshotListNames() for h in hs): cmd_snapshot()


SNAP = 'start'


def cmd_snapshot():
    for h in JOB['hosts']:
        d = need(h['name'])
        try: d.snapshotLookupByName(SNAP).delete()
        except ERR: pass
        d.snapshotCreateXML('<domainsnapshot><name>%s</name></domainsnapshot>' % SNAP)
    say("✓ '풀이 시작' 스냅샷 %d대" % len(JOB['hosts']))


def cmd_revert():
    for h in JOB['hosts']:
        d = look(h['name'])
        if not d: die(h['name'] + ': VM 없음')
        d.revertToSnapshot(d.snapshotLookupByName(SNAP), libvirt.VIR_DOMAIN_SNAPSHOT_REVERT_RUNNING)
    for h in JOB['hosts']:
        d = look(h['name'])
        if wait(d) < 0: die(h['name'] + ': 응답 없음')
        sh(d, 'date -s @%d >/dev/null' % time.time())  # 되돌리면 시계가 스냅샷 시각 → 지금으로
    say("✓ '풀이 시작'으로 되돌림 %d대" % len(JOB['hosts']))


# 부팅마다 리눅스가 디스크 이름(sda·sdb)을 바꿔 잡을 수 있다(SCSI 비동기 검색) → 답안·채점의 이름(시스템 = sda, 추가 = sdb…)을 지금 이름으로
SDX = re.compile(r'\bsd[a-z](?=\d*\b)')


def disk_names(d, text):
    if not SDX.search(text): return {}
    rows = [l.split() for l in sh(d, 'lsblk -dno NAME,SERIAL')[1].split('\n') if 'drive-scsi' in l]
    rows.sort(key=lambda r: r[1])  # 직렬 번호 = 붙인 순서(시스템 디스크가 먼저)
    return {'sd' + chr(97 + i): r[0] for i, r in enumerate(rows) if r[0] != 'sd' + chr(97 + i)}


def rename(text, names):
    return SDX.sub(lambda m: names.get(m.group(0), m.group(0)), text) if names else text


# ── apply: 모범답안 단계 ──
# scp·ssh가 사람에게 묻는 것(처음 접속 yes, 암호)에 과제 공통 암호로 답한다 — 모범답안 명령은 그대로
ASKPASS = '#!/bin/sh\ncase "$1" in *yes/no*) echo yes;; *) echo %s;; esac\n'
PRE = ('export DEBIAN_FRONTEND=noninteractive LANG=C.UTF-8 HOME=/root PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin '
       'SSH_ASKPASS=/root/.wsc-askpass SSH_ASKPASS_REQUIRE=force\ncd /root\nset -e\n'
       # 표가 비어 있을 때의 crontab -l 실패로 단계를 끊지 않는다(사람의 터미널과 같게)
       'crontab() { if [ "$*" = -l ]; then command crontab -l || :; else command crontab "$@"; fi; }\n')
BOOT = 'cat /proc/sys/kernel/random/boot_id'


def reboot(d):
    old = sh(d, BOOT)[1]
    d.reboot(0)
    t0 = time.time()
    while time.time() - t0 < 240:
        time.sleep(2)
        try:
            if wait(d, 5) >= 0 and sh(d, BOOT)[1] != old: return 0, ''
        except ERR: pass
    return 1, '다시 올라오지 않음'


def cmd_apply():
    fail, ready, last, moved = [], set(), None, set()
    for i, s in enumerate(JOB['steps'], 1):
        if s['title'] != last: last = s['title']; say('■ ' + last); moved = set()
        h, t = s['host'], s['type']
        if t == 'manual': say('  - 수동: ' + s['text']); continue
        d = need(h)
        if h not in ready:
            put(d, '/root/.wsc-askpass', ASKPASS % q(JOB['password'])); sh(d, 'chmod 700 /root/.wsc-askpass'); ready.add(h)
            sh(d, 'for i in /sys/class/net/ens*; do ip link set ${i##*/} up; done')  # 랩이 이름을 바꾼 NIC가 내려간 채면 GUI의 NetworkManager가 장치를 못 씀
        # 답안의 자리표시 MAC(00:0c:29:xx:xx:0N = N번째 NIC)은 이 VM의 MAC으로. 답안이 .link로 이름을 붙이면 그 NIC의 랩 규칙 10-ensXX.link(사전순으로 앞섬)를 먼저 지움
        if s.get('text'):
            s['text'] = re.sub(r'(?i)00:0c:29:[0-9a-f]{2}:[0-9a-f]{2}:0([1-9])', lambda m: mac(h, int(m.group(1)) - 1), s['text'])
            # 답안이 이름을 바꾸는 NIC의 규칙만 지운다 — 전부 지우면 안 바꾸는 NIC(구역 연결용 4번째 등)까지 ens 이름을 잃음
            for mm in re.findall(r'(?i)MACAddress=([0-9a-f:]{17})', s['text']):
                sh(d, 'for f in /etc/systemd/network/10-ens*.link; do grep -qi %s "$f" && rm -f "$f"; done; true' % mm)
        if t == 'file':  # 답안의 '<fw.key 내용>' 자리는 사람이 키 파일 내용을 붙여 넣음 — 랩은 그 장비의 파일을 읽어 넣음
            s['text'] = re.sub(r'<([\w.-]+\.(?:key|pub)) 내용>', lambda m: sh(d, 'cat "$(find /etc /root -name %s | head -1)"' % q(m.group(1)))[1].strip(), s['text'])
        if t in ('sh', 'file'): s['text'] = rename(s['text'], disk_names(d, s['text']))
        if t == 'file':
            c, o = sh(d, 'mkdir -p "$(dirname %s)" && touch %s' % (q(s['path']), q(s['path']))); put(d, s['path'], s['text']); what = '파일 ' + s['path']
        elif t == 'reboot': c, o = reboot(d); what = '재부팅'
        else:
            # 사람의 터미널처럼 같은 절 안에서는 'cd'한 폴더가 다음 블록에도 남음(절이 바뀌면 /root부터)
            keep = ('' if h in moved else 'rm -f /root/.wsc-cwd\n') + 'cd "$(cat /root/.wsc-cwd 2>/dev/null)" 2>/dev/null || cd /root\ntrap "pwd > /root/.wsc-cwd" EXIT\n'
            moved.add(h)
            c, o = sh(d, PRE + keep + s['text'] + '\n'); what = next((x for x in s['text'].split('\n') if x.strip()), '') + ' …'
        say('  %s %s: %s' % ('✗' if c else '✓', h, what))
        if c:
            fail.append({'n': i, 'host': h, 'what': what, 'code': c, 'out': o[-1500:]})
            say('      ' + '\n      '.join(o.strip().split('\n')[-6:]))
    for h in ready: sh(need(h), 'rm -f /root/.wsc-askpass')
    result({'steps': len(JOB['steps']), 'fail': fail})


# ── grade: 채점 명령 실행(판정은 kvm.js) ──
def cmd_grade():
    out = []
    for p in JOB['parts']:
        if not look(p['dev'] or ''): out.append(None); continue
        s = ['export LANG=C.UTF-8 HOME=/root PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin', 'cd /root']
        names = disk_names(need(p['dev']), '\n'.join(p['cmds']))
        for c in p['cmds']: s += ["printf '%s\\n' " + q('$ ' + c), 'timeout %d bash -c %s </dev/null 2>&1' % (p['tmo'], q(rename(c, names))), 'echo']
        out.append(rename(sh(need(p['dev']), '\n'.join(s) + '\n', p['tmo'] * len(p['cmds']) + 20)[1], {v: k for k, v in names.items()}))
    result({'out': out})


def cmd_exec():
    c, o = sh(need(JOB['host']), PRE.replace('set -e\n', '') + JOB['text'] + '\n', JOB['tmo'])
    print(o.rstrip()); result({'code': c})


def cmd_down():
    pre = 'wsc-lab-%s-' % JOB['task']; n = 0
    for d in C.listAllDomains():
        if d.name().startswith(pre): remove_vm(d); n += 1
    used = {s.get('network') for d in C.listAllDomains() for s in ET.fromstring(d.XMLDesc()).findall('.//interface/source')}
    for seg in JOB['segments']:
        try: net = C.networkLookupByName(netname(seg))
        except ERR: continue
        if net.name() in used: continue
        if net.isActive(): net.destroy()
        net.undefine()
    shutil.rmtree(labdir(), ignore_errors=True)
    say('✓ 랩 %s 지움: VM %d대' % (JOB['task'], n))


def cmd_status():
    with open('/proc/meminfo') as f: m = f.read()
    def mb(k): return int(re.search(k + r':\s+(\d+)', m).group(1)) >> 10
    st = os.statvfs(DIR)
    say('서버: CPU %d · 메모리 여유 %d/%dMB · 디스크 여유 %dGB · 랩 이미지 %s' % (os.cpu_count(), mb('MemAvailable'), mb('MemTotal'), st.f_bavail * st.f_frsize >> 30, '있음' if os.path.exists(BASE) else '없음(kvm.js base)'))
    for d in C.listAllDomains():
        if d.name().startswith('wsc-lab-'): say('  %-30s %s' % (d.name(), '켜짐' if d.isActive() else '꺼짐'))


if JOB.get('task') is not None and not re.match(r'^[A-Za-z0-9][\w.-]*$', JOB['task']): die('과제 이름에 쓸 수 없는 글자: ' + JOB['task'])
globals()['cmd_' + JOB['cmd']]()
