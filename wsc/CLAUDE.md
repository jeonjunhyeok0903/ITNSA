# 2027 WSC (2027 WorldSkills Create) — 프로젝트 규칙

2027년 전국기능경기대회 **IT네트워크시스템** 직종 과제 출제를 위한 작업 공간.
기출(2020~2025, 섹션별 4과제 × 6년 = 24개 중 2020-4 제외 23개)을 분석하고, 사용자가 지정한 기출 요소를 섞어 새 과제·채점기준표·채점스크립트·모범답안을 만들고, 리뷰하고, 사용자가 직접 풀어본 결과를 채점·오답 리뷰한다.

## 필수 규칙
- 사용자에게는 **항상 한국어**로 설명한다.
- **모든 작업은 무료 도구만** 사용한다 (유료 API/서비스/라이선스 금지). 문서 추출은 Node(`tools/`) + pdftotext.
- **2020-4(4과제 인천/강원/대구)는 프로젝트에서 완전 제외** (사용자 요청, 2026-12-03). 카탈로그·corpus·생성기 모듈·분석 카드·솔루션·노션 DB 행 모두 없음. `tools/extract.js`도 `2020 전국/4과제`를 건너뛴다. 출제·분석에 쓰지 않는다.
- **2026년도 자료는 사용하지 않는다** (사용자 요청, 2026-12-03). `Desktop/전국기능경기대회/2026 전국`은 읽지도 인용하지도 않는다.
- 기출 원본(`Desktop/전국기능경기대회/20xx ...`)은 **읽기 전용**. 절대 수정·이동·삭제하지 않는다.
- **기출 파일의 적색(빨간 글씨) 표시는 무시한다** (사용자 지시, 2026-12-03). 적색은 대부분 나중에 추가·변경된 요구사항/0.10점 세부 항목이며, 빼면 과제지↔채점지가 일치한다(2024-2로 확인).
  - `corpus/<경로>.txt` = 적색 제외본(기본으로 이것만 사용), `.red.txt` = 제외된 적색 텍스트, `.full.txt` = 적색 포함 원문.
  - 예외 주의: 2025-3 채점기준표의 적색은 기대 출력(HSRP standby 표 등) 강조로 보인다 → 그 과제를 채점 기준으로 쓸 때는 `.full.txt`도 함께 보고 사용자에게 알린다. PDF 원본(2023 전체, 2025-1/2/4)은 색 정보를 추출하지 못한다.
- **출력 형식**: 과제지·채점기준표 → **PDF** (`node tools/render.js <출제안 폴더>`), 채점스크립트 → **.txt**. Markdown은 편집용 원본으로 유지.
- **검증 환경**: VMware + vmrun watcher(1·2과제), CML(3과제), Packet Tracer(4과제) 모두 사용 가능 — 출제안의 모범답안은 실검증을 기본으로 한다.
- 2022년은 채점지가 없다 → 2022 요소를 쓸 때는 과제지에서 채점 항목을 역설계한다.
- 2025년 폴더는 `2025년 전국/샘플`이며 파일명이 "2026 지방 ..."이어도 내용은 **2025 전국 샘플 과제**다 (data/catalog.json 참고).
- 기본 암호 관례: `Skill39**` (기출 관례). 관리자 root/Administrator, 기본 사용자 sysop.

## 섹션
| 과제 | 이름 | 플랫폼 | 시간 | 배점 관례 |
|---|---|---|---|---|
| 1 | Linux Environments | Debian (VMware) | 4h | 30점 내외 |
| 2 | Windows Environments | Windows Server/11 (VMware) | 4h | 30점 내외 |
| 3 | Network Environments | Cisco IOS / CML(yaml 토폴로지) + 서버 | 4h | 33~35점 |
| 4 | Secret Challenges | Cisco Packet Tracer (.pka 자동채점 + 채점지) | 1~4h | 과제별 상이 |

## 폴더 구조
- `랜덤과제생성기.html` — 섹션·연도 선택 → 기출 모듈 랜덤 조합(seed 재현) + "과제별 요약" 탭. 재빌드: `node tools/modules.js && node tools/random_task.js --build` (CLI: `node tools/random_task.js --section 1 --years 2023,2024 --seed 7 --save`)
  - 데이터: `data/modules.json`(기출 요구사항 모듈 342개), `data/services.json`(과제별 주요 서비스 요약 → `node tools/services_md.js`로 `analysis/서비스요약.md`)
  - 공용 로직 `tools/gen-core.js`(분류 CATS·핵심 분류 CORE·seed 난수). 생성기에서 "Claude 요청문 복사"로 온 레시피는 `/wsc-create`로 출제안 작성
  - **출제 패키지**(생성기 화면 + CLI `node tools/random_task.js --section N --seed S --package` → `tasks/<N>과제/R-<seed>-v<VM>/`(VM 수 맞춤 끔·4과제는 `R-<seed>/`) 과제지·채점기준표 md+PDF, 채점스크립트.txt, 출처.md, 모범답안.md(초안), 토폴로지.svg/jpg): 로직 `tools/package-core.js`. 1~3과제는 섞은 기출 장비를 새 IP 대역·트리형 구성도로 다시 그림(같은 이름 장비 이름 변경, 암호 Skill39** 통일), 4과제는 기준 기출 원본 구성도. 자동 결과는 초안 — 채점 항목 연결·도메인 통일은 사람이 확인
  - **IP 대역 고정·VM 수** (2026-12-09): 기본은 고정 대역(사설 10.10→10.20→…→10.90→172.20…, 공인 211.100→211.110…, 기출 구역 잇는 INTERNET 200.200.200.0/24 — 기출 대역이 나온 순서대로 붙임; 화면 "IP 대역" 칩/CLI `--random-ip`로 seed 난수 대역). **VM 수 맞춤이 기본** (2026-12-10): 목표 = package-core `defaultVmTarget`(data/hosts.json 기출 최대 — 1·2과제 전체 장비 13·16, 3과제 서버·PC 9, 4과제 맞춤 없음, 하드코딩 없이 계산, `nested` 장비는 세지 않음) + 같은 역할끼리만 합침(`sameRoleOnly` — 라우터/방화벽/ISP/서버/클라이언트 각각, 목표에 못 미치면 멈추고 이유를 `vmInfo.stop`·출처.md에 남김). CLI `--vms N`(폴더 `R-<seed>-v<N>`), `--vms median`(기출 중앙값 gen-core `DEFAULT_VMS` 12·11·6), `--any-role`(역할 구분 없이 합침 = 예전 `--vms`, 폴더 `-any`), `--no-vm-fit` 또는 `--vms 0`(맞춤 끔 = 예전 기본, 폴더 `R-<seed>`); 화면은 "VM 수 맞춤" 칩으로 끔. 기존 `R-<seed>` 출제안에 `--topo-json`을 다시 쓸 때는 `--no-vm-fit`을 붙인다. 완성도 측정 `node tools/quality_report.js`도 같은 기본값(`--vm-target none` = 맞춤 끔). VM 수 맞춤은 **뽑기 단계에서** 그 대수 안의 장비만 가리키는 모듈을 고름(gen-core `fitVm` + package-core `moduleRefs` = 구성도와 같은 기준으로 모듈→장비, 기준 기출을 바꿔 가며 가장 많이 담기는 조합; 사이트 간 VPN(S2S·GRE)은 그 기출 라우터 2대를 잡음, 장비도 채점 항목도 없는 모듈은 뺌, 채점 항목 있는 모듈 먼저). 그 뒤 남는 장비는 같은 역할 장비로 합침(RENAME + R.exact, 뽑기가 잡은 장비는 안 합침). 한 요구사항의 서로 다른 장비가 한 장비로 합쳐지면 출처.md·화면에 ⚠ 경고. 대수가 적으면 요구사항 수가 줄어듦(2~4대 ≈ 2~7개, 6대 이상 ≈ 11~12개). hosts.manual `nested: "<호스트>"` = 다른 VM 안의 Hyper-V 중첩 VM(구성표엔 나오지만 VM 수에서 빼고 합치지 않음 — 2023-2 STG/FILE/SRV, 2022-2 vCLIENT·VDI), `alias` = 과제지 본문의 다른 이름(2022-3 PUBLIC-FW = FW1/FW2)
  - **VM 수 기본값 결정** (2026-12-10, upstream merge): 기본은 기출 최대 + sameRoleOnly로 유지하고 upstream의 기출 중앙값은 `--vms median` 옵션으로만 남김 — 중앙값은 채점 항목 수가 기출 범위에 드는 패키지가 1·2·3과제 39/48/5%, 최대 + 같은 역할은 72/71/35%(quality_report 150 seed)
  - **CML 20노드 3과제 출제안** `tasks/3과제/03-hq-dmvpn-l2sec` (2026-12-09): 2025-3 + 2024-3, `_make.js` 한 파일에서 과제지·채점기준표·채점스크립트·모범답안·yaml 생성. CML 실검증 모범답안 33.5/33.5, 주소만 0/33.5 (리뷰.md)
  - **PT 4과제 출제안** `tasks/4과제/04-multi-as-ntp-ssh` (2026-12-09): 2025-4 .pkt 그대로 + 역할 교체 + 추가 과제(2021-4·2024-4), `_make.js`(`--steps <파일>` = pt.js build용 단계). PT 9.0 실검증 5.00/5.00, 빈 파일 0/5. PT 주의: 파일을 열 때 `vlan N`/`name`·`vtp mode client`·`telephony-service`/`ephone-dn`·`crypto key generate`는 적용 안 됨 → pt.js build가 vlan·VTP·라이선스(`license boot module … uck9`)를 XML에 직접 넣고, CME·RSA 키는 CLI에 직접 입력. 2911 CME는 uck9 라이선스+reload 필요. 저장 파일의 VLAN은 엔진 VLANS(=show vlan)를 읽음(flash:vlan.dat 사본은 다를 수 있음). PT는 `radius-server host`를 `radius server` 블록으로 바꿔 저장. pt.js grade 채점스크립트: `## 장비` 구역·`# 없음: <정규식>`(있으면 X)
  - **회귀 테스트** (2026-12-09): `node tools/test/run.js` — VM 수 맞춤 60조합(지정 대수 이내·합침 충돌 0·S2S 라우터 2대), 기본 VM 수 맞춤 12조합(defaultVmTarget·역할 다른 합침 0·못 미치면 vmInfo.stop), IP 대역 고정, 학습용 실습 27주제(채점 번호마다 명령·# 기대:, IOS 기본값 요구 금지), 기준선(`node tools/test/baseline.js [--seeds 150] [--vms 0]` — 기본 패키지 장비 수가 기출 최대 이내, 요구사항이 "X 디바이스"로 가리키는 장비가 hosts.json에 있음, 구역 연결·솔루션 절·채점 항목·채점 명령 빈칸 0 — 2026-12-10). gen-core·package-core·practice-core를 고치면 돌린다
  - **학습용 실습 모드** (2026-12-09): 기출을 섞지 않고 직접 만든 주제별 짧은 실습(1과제 DNS/DHCP/NTP/NAT/웹/SSH/Samba/NFS/백업/nftables, 2과제 AD/DNS/DHCP/도메인 가입/GPO/공유/FSRM/IIS, 3과제 기본 보안/VLAN/EtherChannel/STP/OSPF/NAT/ACL/DHCP/SSH). 로직 `tools/practice-core.js`(주제 T = 과제지 문구·채점 항목(명령+기대 정규식)·모범답안 단계, 고정 대역 1과제 10.10.10.0/24+211.100.10.0/24, 2과제 10.20.10.0/24, 3과제 10.30.x+211.100.30.0/30), CLI `node tools/practice.js --list` / `--section N --topics nat,dns [--vms N]` → `tasks/<N>과제/P-<주제>[-vN]/`(과제지·채점기준표 md+PDF, 채점스크립트.txt, 모범답안.md, 토폴로지.svg/.json, 3과제 .yaml) → 그 폴더에서 과제풀이(run.ps1)로 랩·채점. 생성기 화면 "학습용 실습" 탭도 같은 로직. 실검증(2026-12-09): 1과제 P-dns-nat-web 7.5/7.5, 3과제 P-vlan-ospf-nat 8/8(c-nat ping source 포함, CML). IOS 기본값(콘솔 exec-timeout 10 0 등)은 running-config에 안 나오므로 실습 요구값은 기본값이 아닌 값으로
  - **요구사항 수 자동 조절** (2026-12-10): 모듈 수를 안 정하면 package-core `generateBalanced`가 같은 seed로 수를 바꿔 가며 예상 소요가 경기시간 80~95%에 드는 조합을 고름(CLI·화면 모두, 4과제 제외). 모범답안 초안은 패키지에 없는 장비·채점 번호만 다루는 소제목·목록 줄을 자동으로 뺌
  - **모범답안 초안**: 요구사항마다 원본 채점 번호가 겹치는 기출솔루션 절(없으면 분류·제목으로 추정)을 가져와 장비 이름·도메인·계정·암호·IP를 패키지 값으로 바꾸고 제목의 [n]을 새 채점 번호로 바꿈. "0. 기본 구성"에 주소표 + 기출별 기본 설정 절, 기출 구역 잇는 INTERNET 구간은 "0-1-1. 기출 구역 연결"에 경계 장비별 인터페이스 + 다른 구역 정적 경로를 기기 문법으로 자동 생성(package-core `backboneZones`·`backboneConfig`: Linux ifupdown ens33/37/38…, Windows New-NetRoute EthernetN, IOS ip route, ASA route; 겹치지 않으면 /16 요약, 투명 방화벽 제외 — 2026-12-10, 인터페이스 번호는 관례 추정이라 실랩에서 확인), 패키지에 없는 장비·채점 항목이 섞인 절은 ⚠ 메모. 초안이므로 손보고 실검증한 뒤 출제안 `모범답안.md`로 확정
  - 패키지 데이터: `data/grading.json`(`node tools/grading.js` 뒤 꼭 `node tools/grading_fill.js` — 빈 명령을 기록 폴더 기출PDF 채점스크립트로 채우고, `data/grading_links.json`의 수동 연결(원본 채점지가 여러 요구사항을 한 항목으로 묶은 경우 → 패키지에서 "원본 N번 일부")·추가 작성 항목(원본 채점지에 없는 요구사항, extra:true, no 101~, 제목 "(추가 작성)" — exam_fill.js는 무시)을 넣음. 원본 채점지가 화면 확인뿐인 항목은 채점스크립트에 "# 수동 확인" 줄), `data/hosts.json`(`node tools/hosts.js`, 수동 보정 `data/hosts.manual.json` — IP 없는 L2 스위치는 `uplink`(매달린 장비)·`mgmt`(관리 주소), 끝 장비는 `via`(붙는 스위치)를 적어야 구성도·구성표에 나온다), `data/topo/*.jpg`(`tools/topo_images.ps1`, 4과제 원본 구성도), `data/solutions.json`(`node tools/solutions.js` — 기출솔루션 `## N. 제목 [채점번호]` 절 분리. 기출솔루션을 고치면 다시 실행 후 `--build`). PDF 페이지 → PNG 확인은 `tools/pdfpage.ps1`
  - **기출 표 구조·양식**: `node tools/doctables.js`(무인자 = 카탈로그 전체) → `corpus/<경로>.mod.txt`(표 자리 `[[표:k]]`) + `.tables.json`(셀 rowspan/colspan/정렬). hwp/hwpx/docx 레코드 파싱, PDF는 pdfjs-dist(tools/node_modules) 선 격자. `modules.js`가 이걸 우선 읽어 모듈에 `tables`를 붙이고, package-core가 기출 양식(굴림체·표지 표·들여쓰기·회색 머리 행 표·"- N -")으로 출력. 부록 구성도는 기출풍(색 구역 상자·아이콘·노란 번호), 시스템 구성표는 Device/IP Address/Services/Note. **PDF 양식은 기출 한글/기출PDF 느낌을 따른다 — 임의 디자인 금지**
  - Edge 헤드리스 PDF 인쇄는 Bash 도구 샌드박스에서 실패한다 → PDF 만드는 명령은 PowerShell에서 실행
- `기출솔루션/<연도-과제>/솔루션.md` — 기출 솔루션(진행 현황은 `기출솔루션/README.md`)
- `tools/ptdecode.js` — Packet Tracer .pkt/.pka 해독(Twofish-EAX + zlib) → XML / 장비별 config 추출. `tools/iosclean.js` — config 정리
- **기출PDF 모음**: 기록 폴더 `기출PDF/<연도>/<N>과제/`에 기출 23개 각각 `과제지.pdf`·`채점기준표.pdf`·`채점스크립트.txt` 세 개만 (지역별 추가과제는 넣지 않고 카탈로그의 대표 과제 하나). **적색 표시 제거본**: 기본은 적색 글자 삭제(적색만 남은 문단·표 행도 삭제), 적색이 기대 출력 강조인 채점지(2021-4, 2023-3 상세, 2024-1/3/4 상세, 2025 전체)는 검정으로 변경 — 정책표 `tools/exam_pdf.js` RED_POLICY.
  - 다시 만들기(PowerShell): `node tools/exam_pdf.js --list <목록.tsv>`(PDF 원본 적색 처리·스크립트 복사) → `tools/hwp2pdf.ps1 -ListFile <목록> -StripRed`(한컴 COM: hwp→hwpx→`strip_red.js`→PDF) → `node tools/docx2pdf.js <목록> --strip-red` → `node tools/exam_fill.js`(2022 역설계 채점기준표 PDF·채점스크립트, 스크립트 없는 기출의 채점스크립트 작성; 채점지 명령이 그림인 것은 `data/grading_cmds_manual.js`에 손으로 옮겨 둠)
  - 원본 폴더 이름이 `2025년 전국` → `2025 전국`으로 바뀌어 있음(catalog·corpus는 옛 이름, exam_pdf.js가 둘 다 찾음)
- 채점 명령 추출 `tools/grading.js`: 원본 채점스크립트의 `[ 장비 ]` 전환 줄을 `# 장비:`로 남김(2026-12-09 수정 — 이전엔 모두 버려 2020-1/2/3 30개 항목이 첫 장비에서 실행됨). 이 PC엔 기출 원본이 없어 그때 `grading.json`은 corpus 사본으로 cmds만 다시 계산(옛 규칙 재현 225/225 일치 확인)
- 채점 명령 보강: `tools/grading-merge.js`가 생성 시 `data/grading.json` 위에 `grading_cmds_manual.js`·`grading_2022_reverse.js`·솔루션 검증 메모를 덮어쓴다(적색 번호 제외). 자동 연결이 안 되는 모듈은 `data/module_grading.json`에 채점 번호를 적는다(`links` = 자동 연결이 비었을 때, `exact` = 자동 연결 대신 이 번호만 — 다른 모듈 항목을 끌어올 때, `addr` = 과제지에 대역이 안 나오는데 원본 채점이 쓰는 주소를 모듈 본문 끝에 원본 주소로 붙이는 문장 + 근거 → 출처.md에 표시, `graders` = 과제지 구성에 없는 채점 전용 장비(예: 2020-3 remote) — 충돌 검사 허용 + 채점스크립트 메모)
  - **모듈 의존 값 정의 문장** (2026-12-11): `node tools/module_defs.js [--dry] [--report <json>] [--list analysis/모듈의존_정의문장.md]` — 채점이 쓰는 값(FQDN·도메인·경로·계정)이 그 모듈 본문엔 없고 같은 기출의 다른 모듈(정의 모듈)에만 있으면, 정의 모듈 원문에서 값·장비를 뽑아 정해진 틀(T1 FQDN·T2 이름→장비 주소·T2n 이름→NAT 주소(라우터·방화벽 자기 주소 또는 장비 주소가 아닌 정의 행 주소 + 그 기출의 NAT 문장이 있을 때, 없으면 수동)·T3 장비의 도메인·T4 경로·T5 장비의 계정(원문 암호가 있으면 "(비밀번호 …)") — T3·T5는 정의 원문(문장·표 머리 문장·모듈 머리)의 장비가 한 대일 때만, 계정은 계정을 만드는 문장만 근거, 앞에 "※ ")의 문장을 `addr`에 `auto: true`, `unless: [정의 모듈 id]`로 넣음(정의 모듈이 같이 뽑히면 package-core가 안 붙임). 장비를 구성표에서 못 찾거나 정의 모듈마다 장비가 다르면 붙이지 않고 수동 필요로 보고. 다시 실행하면 auto 항목만 바뀜(auto 아닌 손으로 쓴 항목은 그대로, 그 값을 다루는 손 항목이 있으면 자동 문장을 안 만듦) → 그 뒤 `--build`
  - **완성도 측정 (a) 시스템 경로 규칙** (2026-12-11, 측정 보정): 과제지에 경로가 그대로 없으면 `tools/path-rules.js` + `data/default_paths.json`(항목마다 근거 한 줄)으로 판정 — 데비안 13.2 기본 경로(정확히 일치만; /var/mail은 원본 과제지 23개에 Maildir·mbox 지정이 없고 데비안 기본 spool이라 기본 경로 — 2026-12-11 되돌림) / 같은 한 줄에서 touch·cp·tee·mkdir·-out 또는 `cat a b > 파일`·`echo 글자 > 파일`처럼 비지 않은 내용으로 채점이 새로 만드는 파일(`> 파일`·`echo "" >`·`cat /dev/null >` 비우기와 다른 명령 출력은 아님) / 상위 폴더 + openssl CA 기본 이름(cacert.pem·newcerts 등 `toolNames`) / 상위 폴더와 나머지 이름이 모두 과제지에 있음. 상위 확인은 /etc·/var·/tmp·/usr/local/bin 같은 `generic` 폴더에서 멈춤, 폴더만 나오고 파일 이름이 없으면 미확인. 불확실하면 항상 미확인(과제지에 있어야 함). 보고서 "4. (a) 시스템 경로 판정"에 경로별 판정·근거
  - **채점 환경 의존 분류** (2026-12-11, 측정 보정): 원본 과제지(적색 포함)에도 경로가 없고 데비안 13 기본에 없거나 확인 못 한 경로(mail.log·syslog·auth.log = rsyslog 기본 미설치 — auth.log는 2021-1 채점 28번, dhcpd.leases = Kea, dhclient·nf_conntrack = 확인 못 함, openvpn.log = log 지시어 필요)는 `data/grading_env_deps.json`(경로마다 근거) → quality_report가 "채점 환경 의존"으로 미확인과 따로 셈. a~d는 ① 지금 방식(이것도 통과 아님) ② 이것을 뺀 방식 두 줄. 과제지 문장이 아니라 채점 명령을 데비안 13에 맞게 바꿀 후보(실제 VM 확인 안 함)
  - **모듈 담당 장비 수동 지정** `data/module_hosts.json`(원문 위치 근거) → `tools/module_hosts.js`가 `data/modules.json`의 빈 host만 채움(modules.js 끝에서도 적용). 과제지는 뽑은 모듈 절반 이상에 host가 있으면 장비별로 묶고, 아니면 host 있는 모듈 제목 옆에 " (장비)"를 붙임(2026-12-11, 예: "나. LDAP (file.skill39.net)"). 지금 2020-1 5개(LVM·FTP 포함) + 2021-1 12개(Thunderbird m17→A-CLI·m23→B-CLI 포함) + 2020-2 10개(DC1·DC2·CERT·FIREWALL·STORAGE 머리 줄 아래, WEB 아래 m24~26은 WEB이 구성표에 없어 뺌) — 장비 머리 줄 바로 아래 모듈만. **host는 매핑 가산점(+1)이 있어** 채점 항목을 다른 모듈에서 끌어올 수 있음 → 넣을 때 mapdump 전후 비교 필수(2020-1 FTP는 exact m30→[29,30]을 같이 넣어야 28번이 m29에 남음, 2020-2 m34 DNS→INET은 102번 대신 8번 DHCP를 끌어와 뺌). exact로 고정한 번호는 다른 모듈의 links에서도 빠짐(예: exact m29→[27,28]이면 Reverse-Proxy m27이 채점 0개) — 고정은 그 번호를 가질 모듈 쪽에
  - **보충 문장(원본 아님)** (2026-12-11): 2022-1-m05 "/etc/ssl/ca …"·2022-2-m01 "vpn.vdi.com = 100.0.0.254 …"(auto:false)는 원본 근거가 아니라 2022년 채점지가 없어 우리가 역설계한 채점(`data/grading_2022_reverse.js`)이 쓰는 값을 과제지에 밝히는 보충(src에 "원본 아님" 표시). 기출솔루션 2022-1도 /etc/ssl/ca로 맞춤
  - **측정 보정 5종** (2026-12-11, quality_report·path-rules·default_paths, 패키지 해시·뽑힘 불변 확인): (b) ISP·INET·DC는 구성표에 있으면 "ISP에"·표 칸도 장비 언급, "모든 라우터/스위치/방화벽"·"각 라우터"도 대상 지정, 제목 끝 "(file-srv.vdi.local)" 표시는 대소문자 무시 — 셋 다 (b)에서만 쓰고(refsB·ALL_NET_REF) (d) 겹침 검사는 예전 기준(넣으면 (d)가 새로 나빠짐), calc.exe는 Windows 기본 경로. fsutil/New-Item 대상 파일 인정은 드라이브(T:·X:)가 과제지에 없는 경우뿐이라 오탐 → 안 넣음. FQDN TLD에 .ru 추가는 숨은 (c) 실패(intra/external.wsc2019.ru)를 드러내 안 넣음(미해결)
  - **되돌림 규칙(2026-12-11 완화)**: 단계마다 `--vm-target none` 비교에서 뽑힘이 안 바뀐 seed의 판정이 하나라도 나빠지거나 테스트·VM 수·충돌·빈칸이 나빠질 때만 되돌림(새로 뽑혀 드러난 원래 공백은 예외). 뽑힘이 바뀐 seed 때문에 지표가 내려가면 "뽑힘 변화"로 표시하고 유지
- **구역 연결 절**: 모범답안 초안 "0-1-1. 기출 구역 연결" — 2026-12-10 upstream merge로 upstream의 `backboneZones`·`backboneConfig`(위 "모범답안 초안" 항목)를 채택하고 우리 쪽 `genericBackbone`·"0-1b. 구역 연결" 절은 뺌. `data/backbone.json`(방화벽 수작업 항목)은 데이터로 남아 있지만 지금 생성 코드는 읽지 않음
- **충돌 검사**(`tools/conflict-core.js`): 랜덤 과제는 토폴로지 IP·이름 중복, 채점이 과제지에 없는 IP·장비를 쓰는지, 모범답안이 같은 파일을 두 번 쓰는지 검사하고 통과한 것만 낸다. 실패하면 seed를 바꿔 다시 뽑고 `seed N은 충돌이 있어 seed M으로 대체` 라고 알린다(M을 넣으면 같은 과제). `--no-gate`로 끌 수 있음. 새 검사를 넣을 때는 이 파일의 `check()`에 추가
- **서비스×난이도 블록**(새 과제, 1과제 Linux): 서비스 하나를 하·중·상으로 낸 짧은 과제. 블록 = `tools/blocks/<서비스>.js` — 지금 **dns**(bind9)·**web**(Apache2)·**pki**(OpenSSL CA) 3개. 랜덤 패키지(gen-core·package-core)와는 따로 돌고 패키지 결과를 바꾸지 않음
  - 만들기: CLI `node tools/blocks.js --service <svc> --level 하|중|상 [--seed N]` 또는 `node tools/random_task.js --block <svc> --level 하|중|상 [--seed N] [--out 폴더]`(같은 결과) → `tasks/1과제/B-<SVC>-L<1~3>-<seed>/`. 생성기 화면 "서비스 블록" 탭도 같은 결과(seed 5개×3서비스×3난이도 45/45 비교, 2026-12-12). 블록을 고치면 `node tools/random_task.js --build`(화면 묶음 `generator/blocks-core.js`·`blocks.js`)
  - 구조: 블록 파일은 UMD(Node = module.exports, 화면 = `window.WSCBlocks.<svc>`), `params(r, override)`(seed 난수로 값 정함) + `build(p, level)` → `{ name, section, devices[{name, ip, svc}], sections[{ title, minutes, req[], answer(), checks[{ title, host, cmds[], expect[](정규식), pts }] }] }`. 공용 렌더 `tools/blocks-core.js`(UMD, render·slug·LEVELS·순수 JS sha256b64)가 과제지.md(요구사항 가.~ + 부록 시스템 구성표)·모범답안.md(절 제목에 [채점 번호])·채점스크립트.txt(`# N번`·`# 장비:`·`# 기대:`·`# 배점:` + 명령, 풀이 랩 형식)·채점기준표.md를 만듦. PDF·출처.md는 안 만듦. 근거 기출 모듈 id는 각 블록 파일 머리 주석
  - 난이도는 누적: 하 = 절 가, 중 = 가+나, 상 = 가+나+다. 배점·소요 = 항목 pts 합·절 minutes 합(30점에 맞추지 않음). 요구사항·항목·점수·분: dns 5·4·2·20 / 8·8·5·45 / 11·13·9·75(가 정방향·A·CNAME·MX, 나 역방향·보조·전송 제한, 다 DNSSEC·TSIG), web 4·4·2·20 / 7·8·5·45 / 10·12·8.5·75(가 사이트·Document root·버전 숨김, 나 HTTPS·301·Basic 인증, 다 404 페이지·/status·접속 로그), pki 4·4·2·20 / 7·8·5·40 / 10·12·8.5·75(가 Root CA, 나 서버 인증서 SAN·EKU·CDP, 다 Sub CA pathlen·폐기·CRL)
  - seed가 정하는 것: 도메인·대역·주소·이름·문구·경로(web Document root 3종)·계정·비밀값. 장비 이름(NS1·NS2·CLI / WEB·CLI / CA)·암호 Skill39**는 고정
  - 자동 점검 `node tools/blocks_check.js [--seeds 100] [--service a,b] [--json] [--fails N] [--selftest]`: 블록×난이도×seed마다 (a) 채점 값(IP·FQDN·경로·포트·계정)이 과제지에 있음(경로는 path-rules) (b) 장비가 구성표에 있음 (c) 같은 장비 모순 없음 (d) 모범답안 빈칸·절 (e) 결정성 (f) 하≤중≤상 (g) 배점 합 일치 (h) 데비안 13 기본에 없는 파일·도구 안 씀. `--selftest` = 일부러 망친 출력을 잡는지. test/run.js가 `--json`·`--selftest` 둘 다 돌림. 지금 3서비스×3난이도 전부 100%
  - 실행 시험 `node tools/blocks_test.js [seed 수] [--service dns,web,pki]`(없으면 dns): 정답 전부 O·답안 없음 전부 X·낮은 난이도 답안 X·설정 하나 틀리면 그 항목만 X. DNS = Linux root + bind9(127.0.0.2~4에 named). 웹·PKI = debian:13 컨테이너 안에서만(/etc/apache2·/etc/ssl을 지우고 씀), 명령은 `tools/blocks_docker_README.md`. PKI는 `--pki-base <빈 폴더>`로 컨테이너 밖에서도 됨(Windows는 Git Bash에서 — PowerShell의 bash는 WSL 스텁)
  - **미검증(2026-12-12)**: 웹·PKI Docker 시험은 이 PC에 Docker가 없어 친구가 debian:13에서 실행해야 함. 웹은 한 번도 실행 안 함(손 검토만), PKI는 Windows Git Bash OpenSSL로 `--pki-base` 15/15만 확인(Debian 13 아님). web 4번(서버 응답 코드 줄 추가)은 미검증 변경. 세 블록 모두 VM 랩 실검증 없음
  - **새 블록 서비스 선택(2026-12-12)**: 기출 모듈 분류(gen-core prepare의 cat) 빈도 — 1과제: DNS 6년·11모듈, 웹 6년·8, 디렉터리·인증 5·9, 메일 5·7, DHCP 5·6, 라우팅 5·6, 인증기관(PKI) 5·5, 파일·스토리지 4·8, VPN 4·6, 프록시 4·5 / 2과제: PKI 6·8, 파일·스토리지 5·13, DNS·디렉터리·DHCP·웹 5년. → **웹(Apache2)**·**인증기관(OpenSSL PKI)** 선택(데비안 13 기본 패키지 apache2·openssl, 4년 이상, curl·openssl 출력 하나로 채점). PKI는 2과제에서도 6년 모두 나왔지만 Windows는 블록 렌더러가 Linux Environments 고정이라 1과제로 만듦
  - 뺀 후보와 이유: 디렉터리·인증(slapd debconf·LDAP 조회가 여러 단계), 메일(메일 보내고 받는 상호작용), DHCP(데비안 13은 Kea, 리스를 받으려면 클라이언트 동작 필요), 라우팅·VPN(장비 여러 대·인터페이스 구성 필요), 파일·스토리지(마운트 상호작용, Samba/NFS 클라이언트), 프록시(웹과 겹침 — 웹 상 난이도에 일부 넣을 수 있음)
- `tools/` — `extract.js`(hwp/hwpx/docx/pdf→txt, 적색 제외, 이미지 추출), `outline.js`(목차), `topics.js`(기술 매트릭스), `cards.js`(과제 카드), `render.js`(md→PDF: Edge 헤드리스 + marked + mermaid, A4·쪽번호·과제지 헤더표 스타일)
- `corpus/` — 기출 텍스트 추출본 (원본 경로 + `.txt`). 재생성: `node tools/extract.js --corpus "../../전국기능경기대회" corpus`
- `data/catalog.json` — 기출 23개 카탈로그(2020-4 제외)(과제지/채점지/스크립트 경로). **기출 참조는 항상 여기서 경로를 찾는다.**
- `analysis/` — `topic_matrix.md`(연도×기술), `cards/<연도-과제>.md`(과제 카드), `section-N.md`(섹션 분석)
- `templates/` — 과제지/채점기준표/리뷰/풀이채점 템플릿
- `tasks/<N>과제/<NN>-<슬러그>/` — 출제안. 파일: `과제지.md`→`과제지.pdf`, `채점기준표.md`→`채점기준표.pdf`, `채점스크립트.txt`(실행형 `.sh`/`.ps1`는 보조), `토폴로지.md`(+ `.yaml`/`.pkt`), `모범답안.md`, `출처.md`(섞은 기출 요소), `리뷰.md`
- 확정되면 `과제지.pdf`, `채점기준표.pdf`, `채점스크립트.txt`, 토폴로지 파일을 기록 폴더 `확정본/N과제/<출제안명>/`에 복사
- `solutions/<과제ID>/` — 사용자 풀이 공간. `시도-<NN>/`(내 설정·채점 출력 붙여넣기) + `채점결과-<NN>.md`(오답 리뷰)
- 기록 폴더: `C:\Users\sysop\Desktop\전국기능경기대회\2027 WSC\` — 진행일지, 출제 이력, 확정본, 풀이 기록 요약
- **풀이 랩 자동 구성 `tools/vmlab/`** (2026-12-08): `node tools/vmlab/plan.js <출제안>` → `<출제안>/vmlab/계획.json`(구성표 → 장비·템플릿·NIC·LAN 세그먼트, 클라이언트 구간은 패키지의 `토폴로지.json` 사용) → `lab.ps1 -Plan <계획.json> -Level 0~3 [-Only a,b] [-NoGui]`(템플릿 연결 복제 → pvn LAN 세그먼트 `WSC-<과제>-<대역>` → 부팅 → NIC 재연결 → 게스트 설정 → '풀이 시작' 스냅샷; `-Stop/-Destroy/-Revert/-Reconnect`) → `grade.ps1 -Plan … -Attempt`(채점스크립트 명령을 `# 장비:` VM에서 실행 → `solutions/<과제>/시도-NN/채점출력.txt`, 장비 없는 번호는 `vmlab/채점장비.json`). 템플릿·계정은 `tools/vmlab/config.json`, 복제 위치 `문서/Virtual Machines/WSC/<과제>/`. 사용자 진입점: 기록 폴더 `과제 풀이/`(풀이 시작.bat·채점.bat·랩 정리.bat). 주의: pvn은 전원 켤 때 "can't open vmnet device (6)"로 자주 끊김 → connectNamedDevice로 재연결, checkToolsState는 믿지 말고 게스트 파일 확인, Win11 클라이언트는 template3(Administrator 활성화) 사용 — sysprep 안 된 템플릿이라 이름은 스크립트가 바꾸고 vmrun reset soft로 재부팅. 사용자의 기존 랩 VM(`문서/Virtual Machines/` 바로 아래)은 건드리지 않는다
  - **폴더 실행기** `run.ps1` + `과제풀이.bat`(ASCII 전용 — `WSC_HOME` → 같은 폴더 → 바탕화면(`2027_WSC`·`2027_WSC-main`) 순으로 `tools\vmlab\run.ps1`을 찾아 `-Dir %~dp0.`로 실행; 한글 넣으면 cmd가 깨뜨림): 폴더의 과제지·모범답안·채점스크립트(·yaml/pkt)를 `info.js`로 읽어 과제지 "2. 과제 요구사항" 가.~ 목록 메뉴 → N(1~N)/골라서(장비·분류별 묶음 제목) · V(VM 복제·VMnet 연결·부팅만, lab.ps1 -Level 0) → 1·2과제 `lab.ps1 -Level 2 -NoSnapshot` → `apply.ps1`(모범답안 단계: sh/ps/file/@reboot/수동) → `-SnapshotOnly` → 확인 채점, 3과제 `cml.js build`(지급 yaml + ios 블록 + 관리망 bridge0/192.168.254.101~, 사용자가 IMPORT·START, `P`=4KB 초과분 telnet push, 채점은 grade.ps1이 `랩/cml-mgmt.json`으로 `tel.js`), 4과제 `pt.js build`(.pkt 해독 → RUNNINGCONFIG·STARTUPCONFIG에 설정 추가 → Twofish-EAX 재암호화, 태그까지 원본과 일치 검증) · `pt.js grade`(저장한 .pkt의 running-config로 판정). 상태 `<폴더>/랩/상태.json`. 모범답안 형식 `templates/모범답안.md`, 채점스크립트 `# 기대: <정규식>` → O/X `채점요약.txt`(번호 하나에 장비 여러 대 = `## 장비` 줄로 나눔, CML `@wait N` = 기다림 — 보기 R-5). 테스트 과제 `tasks/<N>과제/T-N`. 주의: iosvl2 기본 VTP server는 부팅 때 startup-config의 vlan 정의를 무시함 → cml.js가 day-0 앞에 `vtp mode transparent`, 끝에 원래 모드(없으면 server, off도 되돌림)를 넣음, iosvl2는 startup-config의 전역 `ip dhcp snooping …` 줄을 부팅 때 버림(trust·DAI 줄은 남음) → cml.js가 그 줄을 push로 옮기고 DHCP 클라이언트는 push 마지막(`push/~장비.txt`)에 인터페이스를 껐다 켬 — snooping 쓰는 랩은 START 뒤 꼭 P, tel.js 타이머는 하나만(따로 setTimeout(next) 걸면 마지막 명령 출력 전에 끝남), PS 5.1은 변수 대소문자 구분 없음($s=$S), ConvertFrom-Json 배열은 한 덩어리 → 풀어서, Debian GUI 템플릿은 NetworkManager → nmcli, vmrun 게스트 명령은 도메인 계정 먼저 → "user name/password/parameters was invalid" 오류면 로컬 계정으로, "is not powered on"은 랩 두 개 동시 실행 때 잠깐 나는 오류라 4번 재시도, 연결 복제 VM은 추가 디스크가 sda로 잡히기도 하므로 /dev/sdb 고정 금지(빈 디스크 찾기), 승격 뒤 새 프로필에서 첫 Receive-Job이 "The Persistence Path does not exist"로 실패 → grade.ps1이 ScheduledJobs 폴더를 먼저 만들고 그 오류면 한 번 더 받음, 채점이 상태를 바꾸는 과제(사용자 생성·암호 변경 등)는 재채점 전에 R(풀이 시작 스냅샷 되돌리기)
- VM 실검증 인프라(기존): `Desktop/전국기능경기대회/2025년 전국/샘플/vmrun/` (watcher.ps1 + jobs/*.job + scripts/) — VMware 게스트에 스크립트를 넣어 실행·결과 회수

## 워크플로 (스킬)
- `/wsc-create` — 출제: 섹션 + 섞을 기출 요소 → 출제안 일체 생성 + 자체 리뷰
- `/wsc-review` — 출제안 품질·난이도 리뷰 (templates/리뷰.md 기준)
- `/wsc-grade` — 사용자 풀이 채점 + 오답 리뷰 (templates/풀이채점.md 기준)
- 작업이 끝날 때마다 기록 폴더의 `진행일지.md`에 한 줄 추가하고, 노션 페이지를 갱신한다.

## 노션
- 루트 페이지 "2027 WSC" 아래: 기출 과제 DB / 출제 과제 DB / 풀이 기록 DB. ID는 `data/notion.json`에 저장되어 있다.
- 과제지·채점지·토폴로지·솔루션 본문은 노션에 기록, 로컬 md가 원본(source of truth)이다. 노션 갱신 시 로컬 md 기준으로 덮어쓴다.

## 기준 버전 (사용자 지시, 2026-12-03) — 솔루션·출제안 모두 적용
- **Linux: Debian 13.2** (bind9 9.20, Dovecot 2.4, Postfix 3.10, OpenSSL 3.5, Kea DHCP — isc-dhcp-server 없음)
- **Windows: Server 2025, Client Windows 11** (기출의 2016/2019/2022 기능 중 2025에서 제거·변경된 것은 대체 방법을 명시)
- **2과제(Windows) 솔루션은 같은 작업을 GUI 절차와 CLI(PowerShell) 절차로 둘 다** 적는다. 형식: 항목마다 `GUI` 단계 목록 → `CLI` 코드 블록.
- 기출 솔루션 위치: `기출솔루션/<연도-과제>/솔루션.md` (+ 필요 시 configs/). 기출 과제지의 IP·이름은 그대로 사용.
- **기본 계정 통일**: 관리자 `Administrator`(Windows) / `root`(Linux), 기본 사용자 `sysop`, **비밀번호는 전부 `Skill39**`**. 기출에 다른 암호(Passw0rd$, Skills2022**, Skill39!@# 등)가 있어도 솔루션·출제안은 Skill39**로 통일하고 솔루션 머리말에 원본 암호를 한 줄 메모.

## 출제 변경 범위 (사용자 지시, 2026-12-03)
- 과제지·채점기준표는 **기출 양식 그대로**(표지 표, "1. 과제 소개 / 2. 과제 요구사항 / 3. 부록", 채점지 "1. 배점 항목 표 → 채점 상세" 구조, 문체·용어·주의 사항 문구).
- 요구사항 문구와 채점 명령은 **원본에서 거의 바꾸지 않는다**. 섞기 = 기출 요구사항 블록을 골라 재조합.
- **바꿔도 되는 것: 토폴로지 유형(호스트 배치·구간 구성), IP 할당 대역**(+ 그에 따라 바뀌는 호스트명/도메인/주소 값).
- **섞을 때 도메인·암호·유저명은 하나로 통일** (사용자 지시, 2026-12-07): `data/identity.json` — 기출별 역할 도메인(main/internal/isp/other)을 기준 기출(가장 많이 뽑힌 기출) 쪽으로, 시험용 번호 사용자 → `userNN`, 장비 관리 계정 → `admin`, 기출 암호 → `Skill39**`. 하위 도메인·LDAP DN·대문자 표기 유지. 새 기출 도메인/계정이 생기면 이 표에 추가. 4과제는 .pka 자동채점 때문에 바꾸지 않음. 섞는 기출 수는 기본 최대 3개(3과제 2개, 생성기 "섞을 기출 수"·CLI `--max-tasks`). 그 외 변경은 정합성을 위해 꼭 필요한 최소한만 하고 출처.md에 기록.
- 적색 예외(.full.txt 참고)는 Claude가 판단해 꼭 필요한 경우에만.

## 출제 품질 기준 (요약)
1. 요구사항 1개 ↔ 채점 항목 1개 이상, 모든 채점 항목에 명령어 + 기대 출력 + 판정 기준
2. 과제지·채점지·스크립트·토폴로지의 값(IP/도메인/계정/포트) 완전 일치 — 생성 후 반드시 교차 검증
3. 예상 소요 합계가 경기시간의 80~95%, 난이도 L1:L2:L3 ≈ 4:4:2
4. 기출을 섞을 때 요구사항 문구·채점 명령은 유지하고(위 "출제 변경 범위"), 토폴로지·주소·조합을 바꿔 변형한다 (출처.md에 어디서 무엇을 가져와 어떻게 바꿨는지 기록)
5. 버전 고정: Debian 13.2, Windows Server 2025 + Windows 11, Packet Tracer 8.2.x 등 — 기능 존재 여부를 버전 기준으로 확인
