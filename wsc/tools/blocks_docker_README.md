# 서비스×난이도 블록 실행 검증 (Docker, debian:13)

`tools/blocks_test.js`로 블록의 모범답안을 실제 서비스에 적용하고, 채점스크립트를 그대로 실행해서 확인한다.

- 정답이면 전부 O인지
- 낮은 난이도 답안이면 높은 난이도 항목이 X인지
- 서버가 없으면 전부 X인지
- 설정을 하나 틀리면 그 항목만 X인지

**상태 (2026-12-14 갱신)**
- 이 시험은 Docker가 아니라 Debian 13.2 VM 한 대에서 직접 돌렸다.

  | 시험 | 2026-12-13 (커밋 2af6773, seed 3개) | PR #1 병합 뒤 (팀 보고) | 2026-12-14 학교 서버 (커밋 fe9d346, seed 3개) |
  |---|---|---|---|
  | dns | 13/13 | 13/13 | 13/13 |
  | web | 15/15 | 15/15 | 15/15 |
  | pki | 15/15 | 15/15 | 15/15 |
  | compose | 13/14 | 14/14 | 14/14 |
  | 합계 | 56/57 | **57/57** | **57/57** |

- 메일(2026-12-15): 위 표와 따로 PC VMware의 Debian 13.2 VM 한 대에서 seed 3개 → **26/26**(postfix 3.10.5 · dovecot 2.4.1). 학교 서버와 Docker에서는 안 돌렸다.
- 2026-12-14 학교 서버 실행: 학교 서버(GSM SV) KVM의 Debian 13.2 VM — 공식 클라우드 이미지 20251117-2299에서 **systemd-resolved·libnss-resolve를 지운** 스냅샷(`clean-13.2-noresolved`, netinst 표준 설치처럼 고정 `/etc/resolv.conf`). node 20.19.2, BIND 9.20.30, Apache 2.4.72, OpenSSL 3.5.10. 방법은 아래와 같음(FORCE·TMPDIR·자동 시작 끔).
  - **주의**: systemd-resolved가 켜진 클라우드 이미지 그대로면 compose 11건이 실패한다(정답 9개의 웹 DNS 항목 + 오답 2개). `/etc/nsswitch.conf`가 `resolve`를 dns보다 먼저 봐서, 모범답안대로 CLI `/etc/resolv.conf`를 NS1로 바꿔도 `curl`이 그 서버로 묻지 않음(`dig`는 resolv.conf를 직접 읽어 DNS 항목은 O). Debian 13 netinst 표준 설치에는 systemd-resolved가 기본으로 없어 과제·모범답안 문제는 아님 — 시험 VM을 경기 환경처럼 맞출 것.

- 따로 실제 여러 대 VM 랩 결과도 있다(팀 보고, 저장소에 실행 기록 없음).
  - 복합 과제 상 seed 1의 모범답안을 VMware VM 5대(NS1·NS2·CA·WEB·CLI)에서 채점해 **37/37·26/26점**이 나왔다.

- compose의 실패 1건("웹 사이트 A 레코드가 틀린 오답")은 시험 결함이었다.
  - 증상: 오답 주소 127.0.0.9도 같은 호스트 루프백이라 Apache가 응답했다.
  - 고침: 시험 하네스가 Apache를 127.0.0.5에만 듣게 바꿨다(커밋 8174568).
  - 고친 뒤 병합 뒤 실행에서 14/14(팀 보고).
- 그때 쓴 방법:
  - `WSC_BLOCKS_TEST_FORCE=1`(VM은 컨테이너가 아니라서)
  - `TMPDIR=/var/cache/bind/wsc`
  - 패키지 설치 직후 서비스 자동 시작 끔
- 아직 증명하지 않은 것:
  - 이 시험은 장비 여러 대를 루프백 주소로 흉내 낸다. 실제 VM 랩 결과는 복합 상 seed 1 하나뿐이다.
  - Docker(debian:13)에서의 실행.
  - 복합 과제의 scp(CA → WEB·CLI): 시험에서는 cp로 대신했다. VM 5대 실행에서 인증서를 어떻게 옮겼는지는 기록이 없다.

## 실행 (저장소 맨 위 폴더에서, 컨테이너는 끝나면 지워짐)

PowerShell은 `"$PWD":/wsc` 대신 `"${PWD}:/wsc"`를 쓴다. 나머지는 같다.

### 웹 (Apache2)

```bash
docker run --rm -v "$PWD":/wsc -w /wsc debian:13 bash -c '
apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq nodejs apache2 curl openssl procps >/dev/null &&
node tools/blocks_test.js 3 --service web'
```

### 인증기관 (OpenSSL PKI)

```bash
docker run --rm -v "$PWD":/wsc -w /wsc debian:13 bash -c '
apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq nodejs openssl >/dev/null &&
node tools/blocks_test.js 3 --service pki'
```

### DNS (bind9) — 루프백에 주소를 붙이므로 `--cap-add NET_ADMIN` 필요

```bash
docker run --rm --cap-add NET_ADMIN -v "$PWD":/wsc -w /wsc debian:13 bash -c '
apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq nodejs bind9 bind9-dnsutils iproute2 >/dev/null &&
node tools/blocks_test.js 3 --service dns'
```

### 복합 과제 (DNS → 인증기관 → 웹, tools/compose.js) — Debian 13.2 VM 한 대 14/14(병합 뒤, 팀 보고), Docker 미실행

named 두 대 + openssl + apache2를 한 컨테이너에서 띄우고 CLI의 /etc/resolv.conf를 NS1(127.0.0.2)로 바꿔 웹 채점이 DNS로 이름을 풀게 한다.
확인하는 것:
- 정답이면 전부 O이고, 답안이 없으면 전부 X다.
- 의존이 끊긴 오답 4가지는 해당 항목만 X다. 오답은 CLI의 DNS 서버 틀림, 웹 사이트 A 레코드 틀림, CLI가 루트 인증서를 신뢰 안 함, 웹이 CA 발급 대신 자체 서명 인증서를 씀이다.

```bash
docker run --rm --cap-add NET_ADMIN -v "$PWD":/wsc -w /wsc debian:13 bash -c '
apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq nodejs bind9 bind9-dnsutils iproute2 apache2 curl openssl procps ca-certificates >/dev/null &&
node tools/blocks_test.js 2 --service compose'
```

실행 없이 시험이 쓸 명령만 보려면(어디서나): `node tools/blocks_test.js --dry-compose 1 상`

### 메일 (Postfix + Dovecot) — Docker 미실행

`lo`에 10.255.39.25(MAIL)·10.255.39.200(CLI)을 붙이므로 `--cap-add NET_ADMIN`이 필요하다. 127.0.0.x를 쓰면 Postfix `mynetworks`에 들어가 "외부 중계 차단"을 시험할 수 없다.
`/etc/postfix`·`/etc/dovecot`·`/etc/aliases`·`/etc/ssl/mail`과 과제 사용자를 지우고 다시 만든다(끝나면 설치 직후로 되돌림). 상 1회에 약 40초, seed 3개면 약 15분 걸린다.

```bash
docker run --rm --cap-add NET_ADMIN -v "$PWD":/wsc -w /wsc debian:13 bash -c '
apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq nodejs postfix dovecot-imapd curl openssl procps iproute2 >/dev/null &&
node tools/blocks_test.js 3 --service mail'
```

### dns·web·pki·복합 한 번에

```bash
docker run --rm --cap-add NET_ADMIN -v "$PWD":/wsc -w /wsc debian:13 bash -c '
apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq nodejs apache2 curl openssl procps bind9 bind9-dnsutils iproute2 ca-certificates >/dev/null &&
node tools/blocks_test.js 3 --service dns,web,pki,compose'
```

## 결과 읽기

- 줄마다 `PASS` / `FAIL`과 O·X 표시(번호 순서)가 나온다. 마지막 줄이 `전부 통과`이고 종료 코드가 0이면 끝이다.
- `FAIL`이면 그 아래에 틀린 번호의 기대 정규식과 실제 출력, `[답안 명령 오류]`가 나온다. **출력 전체**를 그대로 보내 주면 된다.
- seed 수를 늘리려면 `3` 대신 다른 수를 쓴다. 웹은 상 1회에 십몇 초가 걸린다.

## 시험이 대신하는 것 (실제 VM과 다른 점)

- 한 컨테이너 안에서 장비를 루프백 주소로 대신한다.
  - 웹: WEB = 127.0.0.2, CLI = 127.0.0.4. 채점 명령의 `curl`에 `--interface <장비 주소>`를 붙여 출발 주소를 맞춘다.
  - DNS: NS1 = 127.0.0.2, NS2 = 127.0.0.3.
- 모범답안의 `apt-get` 줄은 건너뛴다(위 명령에서 미리 설치).
- 컨테이너에는 systemd가 없다. 그래서 `systemctl reload/restart apache2`를 `apache2ctl -k stop` → `apache2ctl -k start`로 바꿔 실행한다.
- 웹·PKI 시험은 `/etc/apache2`·`/etc/ssl/web`·Document root·`/etc/ssl/<기관>-RootCA·SubCA`를 지우고 다시 쓴다.
  - 그래서 컨테이너(`/.dockerenv`) 밖에서는 실행을 거부한다.
  - 강제로 돌리려면 `WSC_BLOCKS_TEST_FORCE=1`을 준다. 실제 서버에서는 쓰지 말 것.
- PKI만 컨테이너 밖에서 돌리려면 `node tools/blocks_test.js 3 --service pki --pki-base <빈 폴더>`를 쓴다(그 폴더 안에만 씀).
- 여러 VM 사이 통신, 방화벽, systemd 동작, Debian 13.2 VM 자체는 확인하지 않는다. 이 시험을 통과해도 실검증(VM 랩)과는 다르다.
