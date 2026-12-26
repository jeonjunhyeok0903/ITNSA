// 답안 끝에 붙이는 설명 — 학습용 실습·서비스 블록·복합 과제 답안이 같이 쓴다
//   notes(답안 한 절, 확인 목록) → 마크다운 줄: "확인"(어느 장비에서 무엇을 치면 무엇이 보이는지)과 "이 절에서 쓴 명령"(명령·옵션의 역할)
//   전부 "- " 줄이라 풀이 랩(tools/vmlab/answer.js)은 건너뛴다(실행되지 않음)
//   miss(답안) → 사전에 없는 명령 줄(tools/test/run.js가 0개인지 본다)
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(); else root.WSCCmdHelp = make(); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const H = '(?:^|[;&|({!]\\s*|\\b(?:then|do|else|sudo)\\s+|\\s--\\s+)', b = (re, show, say) => [new RegExp(H + re), show, say];
  const BASH = [
    b('apt-get\\b.*\\bupdate\\b', 'apt-get update', '저장소에 어떤 패키지가 있는지 목록을 다시 읽음(DVD를 저장소로 넣은 뒤 한 번)'),
    b('apt-get\\b.*\\binstall\\b', 'apt-get install -y <패키지>', '패키지 설치. `-y` = 묻는 말에 모두 예, `DEBIAN_FRONTEND=noninteractive` = 설정 화면을 띄우지 않음'),
    b('mkdir\\b', 'mkdir -p <폴더>', '폴더 만들기. `-p` = 중간 폴더까지 만들고, 이미 있어도 오류를 내지 않음'),
    b('mountpoint\\b', 'mountpoint -q <폴더>', '그 폴더에 무엇이 연결(마운트)돼 있는지 확인. `-q` = 글 없이 결과만. 뒤의 `||`는 "안 돼 있으면 다음 명령"'),
    b('mount\\s', 'mount <폴더>', '`/etc/fstab`에 적어 둔 대로 디스크·공유를 그 폴더에 연결'),
    b('findmnt\\b', 'findmnt <폴더>', '그 폴더에 무엇이 연결돼 있는지 보여 줌'),
    b('sed\\b.*-i\\b', "sed -i 's/옛 글/새 글/' <파일>", '파일 안의 글을 바로 고침. `-i` = 파일에 저장, `s/…/…/` = 바꾸기, `/…/d` = 그 줄 지우기'),
    b('sed\\s+(?!.*-i\\b)', "sed 's/옛 글/새 글/'", '지나가는 글에서 필요한 부분만 바꿔 내보냄(파일은 그대로)'),
    b('tee\\b', 'tee <파일>', '받은 글을 화면에 보이면서 파일에도 씀'),
    b('echo\\b.*>>', "echo '글' >> <파일>", '파일 맨 끝에 한 줄 덧붙임(`>>` = 덧붙이기, `>` 하나면 처음부터 새로 씀)'),
    b("echo\\b.*[^>]>\\s*[/$\"'\\w]", "echo '글' > <파일>", '파일을 그 글로 새로 씀(원래 내용은 없어짐)'),
    b('printf\\b', "printf '글\\n'", '글을 모양 그대로 내보냄(`\\n` = 줄 바꿈)'),
    b('cat\\b[^|]*<<', "cat > <파일> <<'EOF' … EOF", 'EOF가 나올 때까지의 여러 줄을 파일에 씀. 대회에서는 vim으로 열어 같은 내용을 적어도 됨'),
    b('cat\\b(?!.*<<).*>', 'cat <파일들> > <새 파일>', '여러 파일을 이어 붙여 새 파일로 만듦(인증서 묶음 등)'),
    b('cat\\b(?!.*<<)(?!.*>)', 'cat <파일>', '파일 내용을 화면에 보여 줌'),
    b('cp\\b', 'cp <원본> <새 이름>', '파일 복사'), b('mv\\b', 'mv <원본> <새 이름>', '파일 옮기기·이름 바꾸기'), b('ln\\s+-s', 'ln -s <원본> <이름>', '원본을 가리키는 바로 가기 만들기'),
    b('rm\\b', 'rm -f <파일>', '파일 지우기. `-f` = 없어도 오류를 내지 않음'), b('touch\\b', 'touch <파일>', '빈 파일 만들기(CA의 발급 목록 index.txt 등)'),
    b('install\\s+-', 'install -m <권한> -o <주인> <원본> <대상>', '파일을 복사하면서 권한(`-m`)과 주인(`-o`·`-g`)을 한 번에 정함. `-d` = 폴더 만들기'),
    b('chmod\\b', 'chmod <권한> <파일>', '권한 바꾸기. 600 = 주인만 읽고 씀(개인 키), 755 = 모두 읽기·실행, 777 = 모두 쓰기, +x = 실행 허용'),
    b('chown\\b', 'chown <주인>:<그룹> <파일>', '파일 주인 바꾸기. `-R` = 폴더 안까지 모두'),
    b('scp\\b', 'scp <파일> <장비>:<폴더>', 'SSH로 다른 장비에 파일 보내기'), b('rsync\\b', 'rsync -a <원본> <대상>', '바뀐 파일만 복사. `-a` = 권한·시간까지 그대로, `--delete` = 원본에 없는 것은 지움'),
    b('tar\\b', 'tar czf <묶음.tar.gz> <폴더>', '폴더를 압축 파일 하나로 묶음. c = 만들기, z = gzip 압축, f = 파일 이름'),
    b('grep\\b', 'grep <글> <파일>', '그 글이 든 줄 찾기. `-q` = 글 없이 있는지만, `-E` = 정규식'),
    b('id\\s', 'id <계정>', '계정이 있는지와 속한 그룹을 봄'), b('useradd\\b', 'useradd -m -s /bin/bash <계정>', '계정 만들기. `-m` = 홈 폴더도 만듦, `-s` = 쓸 셸'),
    b('chpasswd\\b', "echo '계정:암호' | chpasswd", '묻지 않고 암호 정하기'), b('usermod\\b', 'usermod -aG <그룹> <계정>', '계정을 그룹에 더하기'), b('groupadd\\b', 'groupadd <그룹>', '그룹 만들기'),
    b('runuser\\b', 'runuser -u <계정> -- <명령>', '그 계정으로 명령 실행'), b('hostnamectl\\b', 'hostnamectl set-hostname <이름>', '장비 이름 바꾸기'),
    b('systemctl\\s+daemon-reload', 'systemctl daemon-reload', '서비스 설정 파일이나 fstab을 고친 뒤 다시 읽게 함'),
    b('systemctl\\s+restart', 'systemctl restart <서비스>', '서비스를 껐다 켬 → 고친 설정이 적용됨'), b('systemctl\\s+reload', 'systemctl reload <서비스>', '끊지 않고 설정만 다시 읽음'),
    b('systemctl\\s+(?:-\\S+\\s+)*enable', 'systemctl enable --now <서비스>', '켤 때마다 자동 시작(`enable`) + 지금 바로 시작(`--now`)'), b('systemctl\\s+(?:stop|disable|mask)', 'systemctl disable --now <서비스>', '서비스를 끄고 자동 시작도 해제'),
    b('systemctl\\s+(?:is-active|status)', 'systemctl is-active <서비스>', '서비스가 돌고 있는지 확인(active = 정상)'), b('systemctl\\s+start', 'systemctl start <서비스>', '서비스 시작'),
    b('nmcli\\s+con\\S*\\s+mod\\S*', "nmcli connection modify '<연결>' ipv4.dns <주소>", '네트워크 연결 설정 바꾸기(GUI 장비). ipv4.dns = DNS 서버, ipv4.dns-search = 이름 뒤에 붙일 도메인, ipv4.ignore-auto-dns = DHCP가 준 DNS는 안 씀'),
    b('nmcli\\s+con\\S*\\s+(?:up|down|reload)', "nmcli connection up '<연결>'", '연결을 다시 켜서 바꾼 설정 적용'),
    b('ip\\s+(?:-\\S+\\s+)*(?:a|addr\\w*|route|r|link)\\b', 'ip -4 addr · ip route', '장비의 주소·경로를 봄(`-4` = IPv4만)'), b('ping\\b', 'ping -c 4 <주소>', '통신되는지 4번 보내 확인'),
    b('sysctl\\b', 'sysctl --system', '`/etc/sysctl.d/`에 적은 커널 설정을 지금 적용(라우팅 켜기 = net.ipv4.ip_forward=1)'),
    b('nft\\s+-c', 'nft -c -f <파일>', '방화벽 규칙 문법만 검사(`-c` = 적용하지 않음)'), b('nft\\s+list', 'nft list ruleset', '지금 적용된 방화벽·NAT 규칙을 봄'), b('nft\\s+-f', 'nft -f <파일>', '파일의 방화벽 규칙 적용'),
    b('named-checkconf\\b', 'named-checkconf', 'BIND 설정 파일(named.conf) 문법 검사. 아무 글도 안 나오면 정상'), b('named-checkzone\\b', 'named-checkzone <영역> <파일>', '영역 파일 검사. 끝에 OK가 나와야 함'),
    b('rndc\\b', 'rndc reload', 'BIND에 설정·영역을 다시 읽으라고 시킴'), b('tsig-keygen\\b', 'tsig-keygen <이름>', '영역 전송에 쓸 공유 키 만들기'), b('(?:host|dig|nslookup)\\s', 'host <이름> · dig <이름>', 'DNS에 이름을 물어봄. `@주소` = 그 서버에 직접'),
    b('kea-dhcp4\\b', 'kea-dhcp4 -t <파일>', 'DHCP 서버 설정 파일 검사(`-t` = 검사만)'), b('chronyc\\b', 'chronyc sources', '시간을 어디서 받는지 봄. `waitsync` = 맞춰질 때까지 기다림, `^*` 표시 = 맞춤'),
    b('openssl\\s+req\\b.*-x509', 'openssl req -x509 -newkey rsa:2048 -nodes …', '스스로 서명한 인증서와 개인 키를 한 번에 만듦. `-nodes` = 키에 암호 없음, `-days` = 쓸 날짜 수, `-subj` = 이름, `-addext` = SAN 등 추가 정보'),
    b('openssl\\s+req\\b(?!.*-x509)', 'openssl req -new -key <키> -out <요청서>', '인증서 요청서(CSR) 만들기. 이것을 CA가 서명해야 인증서가 됨'), b('openssl\\s+(?:genrsa|genpkey|ecparam)\\b', 'openssl genrsa -out <키> 2048', '개인 키 만들기'),
    b('openssl\\s+x509\\b', 'openssl x509 -in <인증서> -noout -subject -issuer', '인증서 내용 보기. `-req` = 요청서에 서명, `-CA`·`-CAkey` = 서명할 CA'), b('openssl\\s+ca\\b', 'openssl ca -config <설정> -in <요청서> -out <인증서>', 'CA가 요청서에 서명해 인증서 발급(발급 목록에도 남음). `-batch` = 묻지 않음, `-extensions` = 인증서 용도, `-revoke` = 폐기, `-gencrl` = 폐기 목록'),
    b('openssl\\s+verify\\b', 'openssl verify -CAfile <CA> <인증서>', '인증서가 그 CA에서 나온 것인지 확인'), b('openssl\\s+(?:pkcs12|s_client|rand|passwd|rsa|dgst|crl)\\b', 'openssl …', '인증서 묶기·접속 시험·무작위 값 만들기에 쓰는 도구'),
    b('update-ca-certificates\\b', 'update-ca-certificates', '`/usr/local/share/ca-certificates/`에 넣은 .crt를 이 장비가 믿는 인증기관으로 등록'),
    b('a2enmod\\b', 'a2enmod <모듈>', 'Apache 기능 켜기(ssl, headers, rewrite …)'), b('a2ensite\\b', 'a2ensite <사이트>', '`sites-available`의 사이트 설정 켜기'), b('a2dissite\\b', 'a2dissite 000-default', '기본 사이트 끄기'), b('a2(?:enconf|disconf)\\b', 'a2enconf <설정>', '`conf-available`의 설정 켜기'),
    b('apache2ctl\\b', 'apache2ctl configtest', 'Apache 설정 문법 검사. Syntax OK가 나와야 함'), b('htpasswd\\b', 'htpasswd -bc <파일> <계정> <암호>', '웹 로그인 계정 파일 만들기. `-c` = 새로 만듦(두 번째 계정부터는 빼기), `-b` = 암호를 명령에 적음'),
    b('curl\\b', 'curl <주소>', '웹 페이지를 받아 봄. `-k` = 인증서 확인 안 함, `-I` = 머리말만'),
    b('sshd\\s+-t|/sshd\\s+-t', 'sshd -t', 'SSH 서버 설정 문법 검사. 아무 글도 안 나오면 정상'), b('ssh-keygen\\b', 'ssh-keygen', 'SSH 키 만들기'), b('ssh\\s', 'ssh <계정>@<장비>', '다른 장비에 접속'),
    b('testparm\\b', 'testparm -s', 'Samba 설정 검사'), b('smbpasswd\\b', '(echo 암호; echo 암호) | smbpasswd -s -a <계정>', 'Samba 계정 만들기. 리눅스 암호와 따로라서 꼭 해야 함'), b('smbclient\\b', 'smbclient //<서버>/<공유> -U <계정>', '공유에 접속해 봄'),
    b('exportfs\\b', 'exportfs -ra · exportfs -v', '`/etc/exports`를 다시 읽어 NFS 공유 적용(`-ra`), 지금 공유 보기(`-v`)'), b('showmount\\b', 'showmount -e <서버>', '서버가 내주는 NFS 공유 보기'),
    b('crontab\\s+-l', '(crontab -l; echo "…") | crontab -', '지금 예약 작업에 한 줄을 더해 다시 등록. 손으로 할 때는 `crontab -e`'), b('postfix\\s+(?:check|reload)', 'postfix check', '메일 서버 설정 검사. 아무 글도 안 나오면 정상'),
    b('postconf\\b', 'postconf -Me · -Pe', 'Postfix 설정을 명령으로 바꿈. `-M` = master.cf의 서비스 줄, `-P` = 그 서비스의 옵션, `-e` = 고쳐 쓰기'), b('newaliases\\b', 'newaliases', '`/etc/aliases`(메일 별명)를 고친 뒤 적용'), b('doveconf\\b', 'doveconf -n', 'Dovecot(메일함) 설정 검사 — 기본값과 다른 것만 보여 줌'),
    b('postmap\\b', 'postmap <파일>', 'Postfix가 읽는 표 파일로 바꿈'), b('sleep\\b', 'sleep <초>', '서비스가 준비될 때까지 잠깐 기다림'), b('(?:journalctl|tail|head)\\b', 'journalctl · tail', '기록(로그)을 봄'),
    b('\\/[\\w./-]+\\.sh\\b', '<스크립트>.sh', '방금 만든 스크립트를 한 번 돌려 결과 확인'), b('test\\s|\\[\\s+-', 'test -f <파일>', '파일이 있는지 확인'), b('for\\s|while\\s|until\\s', 'for … do … done', '같은 일을 되풀이'),
  ];
  const PS = {
    'powercfg': '화면·절전 시간을 0(끄지 않음)으로', 'Get-NetFirewallRule': '그 이름의 방화벽 규칙이 이미 있는지 봄', 'New-NetFirewallRule': '방화벽 규칙 만들기. `-Direction Inbound -Action Allow` = 들어오는 통신 허용', 'Disable-NetAdapterBinding': '어댑터에서 IPv6(`ms_tcpip6`) 끄기',
    'Get-NetAdapter': '네트워크 어댑터 목록', 'Set-DnsClientServerAddress': '이 장비가 쓸 DNS 서버 정하기', 'Install-WindowsFeature': '역할·기능 설치. `-IncludeManagementTools` = 관리 화면도 같이', 'ConvertTo-SecureString': '암호 글자를 명령에 넣을 수 있는 모양으로 바꿈',
    'Install-ADDSForest': '이 서버를 새 포리스트의 첫 도메인 컨트롤러로 만듦. `-InstallDns` = DNS도 설치, `-SafeModeAdministratorPassword` = 복원 모드 암호', 'Get-ADDomain': 'AD가 준비됐는지 확인(재부팅 뒤 준비될 때까지 되풀이)', 'Start-Sleep': '몇 초 기다림',
    'Get-ADOrganizationalUnit': '그 OU가 있는지 봄', 'New-ADOrganizationalUnit': 'OU(조직 구성 단위) 만들기', 'Get-ADGroup': '그 그룹이 있는지 봄', 'New-ADGroup': '그룹 만들기. `-GroupScope Global` = 전역', 'Get-ADUser': '그 사용자가 있는지 봄',
    'New-ADUser': '사용자 만들기. `-Path` = 넣을 OU, `-PasswordNeverExpires` = 암호 만료 없음, `-Enabled` = 바로 사용', 'Add-ADGroupMember': '그룹에 사용자 넣기', 'Get-DnsServerZone': '그 영역이 있는지 봄', 'Add-DnsServerPrimaryZone': 'DNS 영역 만들기. `-NetworkId` = 역방향 영역, `-ReplicationScope` = AD로 복제',
    'Get-DnsServerResourceRecord': '그 레코드가 있는지 봄', 'Add-DnsServerResourceRecordA': 'A 레코드(이름 → 주소) 만들기', 'Add-DnsServerResourceRecordPtr': 'PTR 레코드(주소 → 이름) 만들기', 'Add-DnsServerResourceRecordCName': 'CNAME 레코드(별명) 만들기', 'Restart-Service': '서비스 다시 시작',
    'Add-DhcpServerInDC': 'DHCP 서버를 AD에 권한 부여(안 하면 주소를 안 줌)', 'Get-DhcpServerv4Scope': '그 범위가 있는지 봄', 'Add-DhcpServerv4Scope': 'DHCP 범위(나눠 줄 주소) 만들기', 'Set-DhcpServerv4OptionValue': '주소와 함께 줄 값 — 게이트웨이(`-Router`), DNS(`-DnsServer`), 도메인(`-DnsDomain`)',
    'Set-ItemProperty': '레지스트리 값 바꾸기(DHCP 설치 뒤 "구성 완료" 표시 없애기 등)', 'Set-NetIPInterface': '어댑터를 DHCP로 바꾸기', 'Get-NetIPAddress': '받은 주소 보기', 'Resolve-DnsName': 'DNS에 이름을 물어봄(DC를 찾을 수 있는지 확인)', 'Get-CimInstance': '윈도우 정보 읽기 — 여기서는 이미 도메인에 들어갔는지',
    'New-Object': '계정과 암호를 묶어 자격 증명 만들기', 'Add-Computer': '이 PC를 도메인에 가입(재부팅해야 적용)', 'Set-ADDefaultDomainPasswordPolicy': '도메인 암호 정책(길이·복잡성·잠금) 정하기', 'Get-GPO': '그 GPO가 있는지 봄', 'New-GPO': '그룹 정책(GPO) 만들기', 'New-GPLink': 'GPO를 도메인·OU에 연결(연결해야 적용됨)',
    'Set-GPRegistryValue': 'GPO에 레지스트리 정책 값 넣기(정책 편집기에서 고르는 것과 같음)', 'New-Item': '폴더 만들기. `-Force` = 있어도 오류 없이', 'Get-SmbShare': '그 공유가 있는지 봄', 'New-SmbShare': '공유 폴더 만들기. 이름 끝 `$` = 숨김, `-FullAccess` = 공유 권한', 'Get-Acl': '폴더 권한 보기', 'icacls': '폴더 권한(NTFS) 정하기. `/inheritance:r` = 위에서 물려받은 권한 떼기, `/grant` = 주기, (OI)(CI) = 아래까지, M = 수정, F = 모든 권한',
    'Get-FsrmQuota': '그 할당량이 있는지 봄', 'New-FsrmQuota': '폴더 용량 제한 걸기(`-Size`). `-SoftLimit`이 없으면 넘기지 못하게 막음', 'Get-FsrmFileGroup': '그 파일 그룹이 있는지 봄', 'New-FsrmFileGroup': '막을 확장자 묶음 만들기', 'Get-FsrmFileScreen': '그 파일 차단이 있는지 봄', 'New-FsrmFileScreen': '폴더에 파일 차단 걸기. `-Active` = 저장을 막음',
    'Set-Content': '파일을 그 글로 새로 씀', 'Import-Module': '그 기능의 명령을 불러옴', 'Get-ChildItem': '목록 보기(`Cert:\\LocalMachine\\My` = 이 PC의 인증서)', 'New-SelfSignedCertificate': '스스로 서명한 인증서 만들기', 'Get-WebBinding': 'IIS 사이트의 바인딩(주소·포트) 보기', 'New-WebBinding': 'IIS 사이트에 바인딩 더하기. `-SslFlags` = SNI 사용',
    'AddSslCertificate': 'HTTPS 바인딩에 인증서 붙이기', 'Get-Website': 'IIS 사이트 보기', 'New-Website': 'IIS 사이트 만들기', 'Restart-Computer': '재부팅', 'Rename-Computer': '컴퓨터 이름 바꾸기', 'gpupdate': '그룹 정책 바로 적용', 'ipconfig': '주소 다시 받기·보기', 'dfsutil': 'DFS 확인', 'netdom': '도메인 가입·신뢰 확인', 'Set-GPInheritance': 'GPO 상속 막기', 'Format-Table': '', 'Out-Null': '', 'Where-Object': '', 'Select-Object': '', 'ForEach-Object': '',
  };
  const i = (re, show, say) => [new RegExp('^\\s*(?:no\\s+)?' + re), show, say], IOS = [
    i('ip domain-lookup', 'no ip domain-lookup', '명령을 잘못 쳤을 때 DNS로 찾느라 멈추는 것을 막음'), i('interface range', 'interface range <처음> - <끝>', '여러 포트를 한 번에 설정'), i('interface Loopback', 'interface Loopback<번호>', '늘 켜져 있는 가상 주소(라우터 ID·시험용)'),
    i('interface \\S+\\.\\d+', 'interface <포트>.<VLAN>', '한 포트를 VLAN마다 나눈 가상 포트(라우터로 VLAN 사이 통신)'), i('interface Port-channel', 'interface Port-channel<번호>', '여러 선을 묶은 한 포트'), i('interface Vlan', 'interface Vlan<번호>', '스위치의 VLAN 주소'), i('interface [GFE]\\S+$', 'interface <포트>', '그 포트 설정으로 들어감'),
    i('ip address', 'ip address <주소> <마스크>', '포트에 주소 넣기'), i('shutdown', 'no shutdown', '포트 켜기(라우터 포트는 처음에 꺼져 있음)'), i('ip route', 'ip route <목적지> <마스크> <다음 장비>', '고정 경로. 0.0.0.0 0.0.0.0 = 기본 경로'),
    i('enable secret', 'enable secret <암호>', '관리자 모드 암호(암호화해 저장)'), i('service password-encryption', 'service password-encryption', '설정에 보이는 평문 암호를 가림'), i('banner', 'banner motd ^글^', '접속할 때 보이는 글. `^` = 시작과 끝 표시'),
    i('line con', 'line con 0', '콘솔 접속 설정으로 들어감'), i('line vty', 'line vty 0 4', '원격 접속(SSH) 설정으로 들어감'), i('exec-timeout', 'exec-timeout <분> <초>', '그 시간 동안 입력이 없으면 끊음'), i('logging synchronous', 'logging synchronous', '알림이 치는 글자를 끊지 않게 함'),
    i('vlan \\d', 'vlan <번호>', 'VLAN 만들기'), i('name ', 'name <이름>', 'VLAN 이름'), i('switchport trunk encapsulation', 'switchport trunk encapsulation dot1q', '트렁크 표준을 802.1Q로 정함(먼저 해야 mode trunk가 됨)'), i('switchport trunk (?!encap)', 'switchport trunk allowed vlan <번호>', '트렁크로 지나갈 VLAN 정하기'),
    i('switchport mode', 'switchport mode access · trunk', 'access = PC 하나짜리 포트, trunk = 여러 VLAN이 지나가는 포트'), i('switchport access', 'switchport access vlan <번호>', '포트를 그 VLAN에 넣음'), i('switchport (?:nonegotiate|port-security)', 'switchport …', '포트 보안·자동 협상 설정'),
    i('encapsulation', 'encapsulation dot1Q <VLAN>', '가상 포트가 맡을 VLAN 번호(주소보다 먼저)'), i('channel-group', 'channel-group <번호> mode active', '선 여러 개를 하나로 묶음. active = LACP'), i('spanning-tree mode', 'spanning-tree mode rapid-pvst', '고리 막기를 빠른 방식으로'), i('spanning-tree vlan', 'spanning-tree vlan <번호> root primary', '이 스위치를 그 VLAN의 루트로'), i('spanning-tree (?:portfast|bpdu)', 'spanning-tree portfast · bpduguard', 'PC 포트를 바로 켜고, 스위치를 잘못 꽂으면 막음'),
    i('router ospf', 'router ospf <번호>', 'OSPF 설정으로 들어감'), i('router-id', 'router-id <번호>', 'OSPF에서 이 라우터를 부르는 이름'), i('passive-interface', 'passive-interface <포트>', '그 포트로는 OSPF 인사를 보내지 않음(PC 쪽)'), i('network', 'network <대역> <와일드카드> area <번호>', '그 대역의 포트를 OSPF에 넣음(DHCP 안에서는 나눠 줄 대역)'), i('default-information', 'default-information originate', '기본 경로를 다른 라우터에도 알림'),
    i('ip access-list|access-list', 'ip access-list extended <이름>', '접근 목록(ACL) 만들기'), i('(?:\\d+ )?(?:permit|deny)', 'permit · deny <프로토콜> <출발> <도착>', '위에서부터 맞는 줄 하나만 적용. 맨 끝에는 보이지 않는 "모두 막기"가 있음'), i('ip access-group', 'ip access-group <이름> in', '포트로 들어오는 통신에 ACL 적용'),
    i('ip nat (?:inside|outside)$', 'ip nat inside · outside', 'NAT의 안쪽·바깥쪽 포트 정하기'), i('ip nat (?:inside|outside) source static', 'ip nat inside source static <안> <밖>', '1:1 고정 주소 바꾸기(밖에서 서버로)'), i('ip nat (?:inside|outside) source list', 'ip nat inside source list <목록> interface <포트> overload', '여러 PC가 공인 주소 하나를 같이 씀(PAT)'),
    i('ip dhcp excluded', 'ip dhcp excluded-address <처음> <끝>', 'DHCP가 나눠 주지 않을 주소'), i('ip dhcp pool', 'ip dhcp pool <이름>', 'DHCP 범위 만들기'), i('default-router', 'default-router <주소>', 'PC에 알려 줄 게이트웨이'), i('dns-server', 'dns-server <주소>', 'PC에 알려 줄 DNS'), i('domain-name', 'domain-name <이름>', 'PC에 알려 줄 도메인'), i('lease', 'lease <일>', '주소를 빌려주는 기간'), i('ip helper', 'ip helper-address <서버>', '다른 대역의 DHCP 서버로 전달'),
    i('ip domain[- ]name', 'ip domain name <이름>', 'SSH 키를 만들 때 필요한 도메인 이름'), i('username', 'username <계정> privilege 15 secret <암호>', '로그인 계정. 15 = 모든 권한'), i('crypto key', 'crypto key generate rsa modulus 2048', 'SSH에 쓸 키 만들기'), i('ip ssh', 'ip ssh version 2', 'SSH를 2판만 사용'), i('transport input', 'transport input ssh', '원격 접속은 SSH만(텔넷 막기)'), i('login', 'login local', '위에서 만든 계정으로 로그인'), i('hostname', 'hostname <이름>', '장비 이름'), i('(?:end|exit|do |write|!)', '', ''), i('description', 'description <글>', '포트 설명'),
  ];

  // 답안에서 실행 블록의 줄만 [언어, 줄]로. 여기 문서(<<EOF)에 적는 파일 내용과 이어지는 줄은 뺀다
  function lines(md) {
    const out = []; let lang = null, eof = null, cont = false;
    for (const l of String(md).replace(/\r/g, '').split('\n')) {
      const f = /^```\s*([\w-]*)/.exec(l); if (f && !eof) { lang = lang === null ? (f[1] || 'file') : null; cont = false; continue; }
      if (eof) { if (l.trim() === eof) eof = null; continue; }
      if (!/^(bash|sh|powershell|ios)$/.test(lang || '') || !l.trim() || (/^\s*#/.test(l) && lang !== 'ios')) continue;
      const skip = cont; cont = /\\$/.test(l); const h = lang !== 'ios' && /<<-?\s*['"]?(\w+)['"]?/.exec(l); if (h) eof = h[1];
      if (!skip) out.push([lang, l]);
    }
    return out;
  }
  function find([lang, l]) {
    if (lang === 'ios') { const h = IOS.find(x => x[0].test(l)); return h ? [h] : null; }
    if (lang === 'powershell') {
      const ks = [...new Set((l.match(/\b[A-Z][a-z]+-[A-Z]\w+|\b(?:powercfg|icacls|gpupdate|ipconfig|netdom|dfsutil|AddSslCertificate)\b/g) || []))].filter(k => k in PS);
      return ks.length ? ks.map(k => [null, k, PS[k]]) : /^\s*[$@}{'"(]|^\s*(?:foreach|for|if|else|try|do|while)\b/.test(l) ? [] : null;
    }
    const t = l.trim().replace(/^(?:[A-Z_]+=\S+\s+)+/, ''), hs = BASH.filter(x => x[0].test(t)); return hs.length ? hs : /^\s*(?:[{}()]|EOF$|fi$|done$|\w+=)/.test(l) ? [] : null;
  }
  const miss = md => lines(md).filter(x => !find(x)).map(x => x[1].trim());
  function commands(md) {
    const seen = new Map(); for (const x of lines(md)) for (const h of find(x) || []) if (h[2] && !seen.has(h[1])) seen.set(h[1], h[2]);
    return [...seen];
  }
  // 채점 정규식을 사람이 읽는 글로 (… = 아무 글, N = 숫자, "no:" = 나오면 안 되는 글)
  const human = re => {
    const no = [], s0 = String(re).replace(/\(\?<?!\\S\)|\(\?<?!\[\\s\\S\]\*?\)/g, '')
      .replace(/\(\?!((?:[^()\\]|\\.|\((?:[^()\\]|\\.)*\))*)\)/g, (_, x) => { no.push(x); return ''; }).replace(/\(\?<!(?:[^()\\]|\\.)*\)/g, '').replace(/\(\?<?=((?:[^()\\]|\\.)*)\)/g, '$1');
    const f = t => t.replace(/\\\\\?/g, '\\\\').replace(/\\s\*\$\\s\*\^\\s\*/g, ' / ').replace(/^\^/, '').replace(/([^\\]|^)\$$/, '$1').replace(/\(\?:/g, '(').replace(/\[\\s\\S\]\*\??|\[\\w[^\]]*\][*+]?|\[\^[^\]]*\][+*]?|\\S[+*]?|\\w[+*]?|\.[*+]\??/g, '…')
      .replace(/\\s[+*]?|\\b/g, ' ').replace(/ [?*+]/g, ' ').replace(/\[1-9\]\\d\*|\\d(?:[+*?]|\{[\d,]+\})?|\[0-9\](?:[+*?]|\{[\d,]+\})?/g, 'N').replace(/\\([^\w])/g, '$1').replace(/\{(\d+)\}$/, ' ×$1').replace(/…+/g, '…').replace(/ +/g, ' ').trim();
    const s = f(s0), n = no.map(f).map(x => x.replace(/^…|…$/g, '').trim()).filter(Boolean);
    return (s || (n.length ? '' : String(re))) + (n.length ? (s ? ' ' : '') + '(no: ' + n.join(', ') + ')' : '');
  };
  const code = s => (/`/.test(s) ? '`` ' + s + ' ``' : '`' + s + '`');
  // checks = [{ no, title, parts: [{ dev, cmds, expect }] }]
  function notes(md, checks) {
    const out = [];
    if (checks && checks.length) {
      out.push('**확인** — 이렇게 치면 이렇게 나와야 합니다', '');
      for (const c of checks) for (const p of c.parts) out.push(`- ${c.no}번 ${c.title} · ${p.dev}에서 ${p.cmds.map(code).join(' → ')}${p.expect.length ? ` ⇒ ${p.expect.map(e => code(human(e))).join(', ')}` : ''}`);
      out.push('');
    }
    const cs = commands(md);
    if (cs.length) out.push('**이 절에서 쓴 명령**', '', ...cs.map(([k, v]) => `- ${code(k)} : ${v}`), '');
    return out;
  }
  return { notes, commands, miss, human };
});
