/** cmdlet 표를 읽기 쉬운 구조로 바꾸고, 별칭·역할·상태 대상의 정의를 둔다 */
import { CMDLETS } from "./cmdlets";

export interface ParamDef {
  name: string;
  /** 위치 인자가 아니면 -1 */
  pos: number;
  must: boolean;
  flag: boolean;
  pipe: boolean;
}
export interface CmdletDef {
  name: string;
  verb: string;
  noun: string;
  params: ParamDef[];
}
/** 모든 cmdlet에 공통인 매개변수 (채점에는 쓰지 않음) */
const COMMON = ["Force?", "Confirm?", "WhatIf?", "Verbose?", "PassThru?", "ErrorAction", "ErrorVariable", "WarningAction", "InformationAction", "OutVariable", "Credential", "ComputerName", "Server", "AsJob?", "ThrottleLimit", "CimSession", "Debug?"];
export const IGNORED = new Set([...COMMON.map((p) => p.replace("?", "").toLowerCase()), "restart", "includemanagementtools", "skipprechecks", "norebootoncompletion", "autosize"]);

export const makeParam = (src: string, pos = -1): ParamDef => ({ name: src.replace(/[!?^]/g, ""), pos, must: src.includes("!"), flag: src.includes("?"), pipe: src.includes("^") });

export const CATALOG = new Map<string, CmdletDef>();
for (const l of CMDLETS.split("\n")) {
  if (!l.trim() || l.startsWith("#")) continue;
  const [left, right = ""] = l.split("|");
  const [name, ...pos] = left.trim().split(/\s+/);
  const params = [...pos.map((p, i) => makeParam(p, i)), ...right.trim().split(/\s+/).filter(Boolean).map((p) => makeParam(p))];
  const have = new Set(params.map((p) => p.name.toLowerCase()));
  for (const c of COMMON) if (!have.has(c.replace("?", "").toLowerCase())) params.push(makeParam(c));
  const at = name.indexOf("-");
  CATALOG.set(name.toLowerCase(), { name, verb: name.slice(0, at), noun: name.slice(at + 1), params });
}

export const ALIASES: Record<string, string> = {
  "%": "ForEach-Object", foreach: "ForEach-Object", "?": "Where-Object", where: "Where-Object", select: "Select-Object", sort: "Sort-Object", group: "Group-Object", measure: "Measure-Object",
  ft: "Format-Table", fl: "Format-List", oh: "Out-Host", echo: "Write-Output", write: "Write-Output", gm: "Get-Member", gcm: "Get-Command", help: "Get-Help", man: "Get-Help", h: "Get-History", history: "Get-History",
  ls: "Get-ChildItem", dir: "Get-ChildItem", gci: "Get-ChildItem", cd: "Set-Location", chdir: "Set-Location", sl: "Set-Location", pwd: "Get-Location", gl: "Get-Location", pushd: "Push-Location", popd: "Pop-Location",
  cat: "Get-Content", type: "Get-Content", gc: "Get-Content", sc: "Set-Content", ac: "Add-Content", cp: "Copy-Item", copy: "Copy-Item", cpi: "Copy-Item", mv: "Move-Item", move: "Move-Item", mi: "Move-Item",
  rm: "Remove-Item", del: "Remove-Item", erase: "Remove-Item", ri: "Remove-Item", rd: "Remove-Item", rmdir: "Remove-Item", ren: "Rename-Item", rni: "Rename-Item", ni: "New-Item", gi: "Get-Item", sp: "Set-ItemProperty", gp: "Get-ItemProperty",
  cls: "Clear-Host", clear: "Clear-Host", gsv: "Get-Service", sasv: "Start-Service", spsv: "Stop-Service", gps: "Get-Process", ps: "Get-Process", kill: "Stop-Process", spps: "Stop-Process", start: "Start-Process", saps: "Start-Process",
  ipmo: "Import-Module", gmo: "Get-Module", icm: "Invoke-Command", etsn: "Enter-PSSession", exsn: "Exit-PSSession", nsn: "New-PSSession", gal: "Get-Alias", ipcsv: "Import-Csv", epcsv: "Export-Csv", iwr: "Invoke-WebRequest", wget: "Invoke-WebRequest", curl: "Invoke-WebRequest", sleep: "Start-Sleep", gv: "Get-Variable", sv: "Set-Variable", mount: "New-PSDrive", gwmi: "Get-WmiObject", gcim: "Get-CimInstance",
  "add-windowsfeature": "Install-WindowsFeature", "remove-windowsfeature": "Uninstall-WindowsFeature", gip: "Get-NetIPConfiguration", tnc: "Test-NetConnection", "set-gppermissions": "Set-GPPermission", "get-gppermissions": "Get-GPPermission", "enable-clusters2d": "Enable-ClusterStorageSpacesDirect",
};

/** 매개변수 별칭 (실제 이름이 있으면 그쪽이 먼저) */
export const PARAM_ALIASES: Record<string, string> = { cn: "ComputerName", ea: "ErrorAction", lp: "Path", literalpath: "Path", pspath: "Path", fullname: "Path", ifindex: "InterfaceIndex", ifalias: "InterfaceAlias", address: "IPAddress", dnsdomainname: "DnsDomain", type: "ItemType", scopename: "Name" };

/** 역할 이름 → 화면에 나오는 이름 */
export const FEATURES: Record<string, string> = {
  "AD-Domain-Services": "Active Directory Domain Services", "AD-Certificate": "Active Directory Certificate Services", "ADCS-Cert-Authority": "Certification Authority", "ADCS-Enroll-Web-Pol": "Certificate Enrollment Policy Web Service", "ADCS-Enroll-Web-Svc": "Certificate Enrollment Web Service", "ADCS-Web-Enrollment": "Certification Authority Web Enrollment", "ADCS-Device-Enrollment": "Network Device Enrollment Service", "ADCS-Online-Cert": "Online Responder",
  "ADFS-Federation": "Active Directory Federation Services", ADLDS: "Active Directory Lightweight Directory Services", ADRMS: "Active Directory Rights Management Services", DHCP: "DHCP Server", DNS: "DNS Server", Fax: "Fax Server",
  "FileAndStorage-Services": "File and Storage Services", "File-Services": "File and iSCSI Services", "FS-FileServer": "File Server", "FS-BranchCache": "BranchCache for Network Files", "FS-Data-Deduplication": "Data Deduplication", "FS-DFS-Namespace": "DFS Namespaces", "FS-DFS-Replication": "DFS Replication", "FS-Resource-Manager": "File Server Resource Manager", "FS-VSS-Agent": "File Server VSS Agent Service", "FS-iSCSITarget-Server": "iSCSI Target Server", "iSCSITarget-VSS-VDS": "iSCSI Target Storage Provider", "FS-NFS-Service": "Server for NFS", "FS-SyncShareService": "Work Folders",
  "Hyper-V": "Hyper-V", NPAS: "Network Policy and Access Services", "Print-Services": "Print and Document Services", "Print-Server": "Print Server", "Print-Internet": "Internet Printing",
  RemoteAccess: "Remote Access", "DirectAccess-VPN": "DirectAccess and VPN (RAS)", Routing: "Routing", "Web-Application-Proxy": "Web Application Proxy",
  "Remote-Desktop-Services": "Remote Desktop Services", "RDS-Connection-Broker": "Remote Desktop Connection Broker", "RDS-Gateway": "Remote Desktop Gateway", "RDS-Licensing": "Remote Desktop Licensing", "RDS-RD-Server": "Remote Desktop Session Host", "RDS-Virtualization": "Remote Desktop Virtualization Host", "RDS-Web-Access": "Remote Desktop Web Access",
  VolumeActivation: "Volume Activation Services", "Web-Server": "Web Server (IIS)", "Web-WebServer": "Web Server", "Web-Common-Http": "Common HTTP Features", "Web-Default-Doc": "Default Document", "Web-Dir-Browsing": "Directory Browsing", "Web-Http-Errors": "HTTP Errors", "Web-Static-Content": "Static Content", "Web-Http-Redirect": "HTTP Redirection", "Web-DAV-Publishing": "WebDAV Publishing", "Web-Http-Logging": "HTTP Logging", "Web-Security": "Security", "Web-Filtering": "Request Filtering", "Web-Basic-Auth": "Basic Authentication", "Web-CertProvider": "Centralized SSL Certificate Support", "Web-Client-Auth": "Client Certificate Mapping Authentication", "Web-Digest-Auth": "Digest Authentication", "Web-Cert-Auth": "IIS Client Certificate Mapping Authentication", "Web-IP-Security": "IP and Domain Restrictions", "Web-Url-Auth": "URL Authorization", "Web-Windows-Auth": "Windows Authentication", "Web-App-Dev": "Application Development", "Web-Net-Ext45": ".NET Extensibility 4.8", "Web-Asp-Net45": "ASP.NET 4.8", "Web-ASP": "ASP", "Web-CGI": "CGI", "Web-ISAPI-Ext": "ISAPI Extensions", "Web-ISAPI-Filter": "ISAPI Filters", "Web-WebSockets": "WebSocket Protocol", "Web-Ftp-Server": "FTP Server", "Web-Ftp-Service": "FTP Service", "Web-Mgmt-Tools": "Management Tools", "Web-Mgmt-Console": "IIS Management Console", "Web-Mgmt-Service": "Management Service", "Web-Scripting-Tools": "IIS Management Scripts and Tools",
  WDS: "Windows Deployment Services", "WDS-Deployment": "Deployment Server", "WDS-Transport": "Transport Server", UpdateServices: "Windows Server Update Services", "UpdateServices-WidDB": "WID Connectivity", "UpdateServices-Services": "WSUS Services", "UpdateServices-DB": "SQL Server Connectivity",
  "NET-Framework-Core": ".NET Framework 3.5", "NET-Framework-45-Core": ".NET Framework 4.8", "NET-Framework-45-ASPNET": "ASP.NET 4.8", BitLocker: "BitLocker Drive Encryption", "BitLocker-NetworkUnlock": "BitLocker Network Unlock", BranchCache: "BranchCache", "Failover-Clustering": "Failover Clustering", GPMC: "Group Policy Management", IPAM: "IP Address Management (IPAM) Server", "Multipath-IO": "Multipath I/O", NLB: "Network Load Balancing", RSAT: "Remote Server Administration Tools", "RSAT-AD-Tools": "AD DS and AD LDS Tools", "RSAT-AD-PowerShell": "Active Directory module for Windows PowerShell", "RSAT-ADDS": "AD DS Tools", "RSAT-ADCS": "Active Directory Certificate Services Tools", "RSAT-DHCP": "DHCP Server Tools", "RSAT-DNS-Server": "DNS Server Tools", "RSAT-DFS-Mgmt-Con": "DFS Management Tools", "RSAT-FSRM-Mgmt": "File Server Resource Manager Tools", "RSAT-Hyper-V-Tools": "Hyper-V Management Tools", "Hyper-V-PowerShell": "Hyper-V Module for Windows PowerShell", "Hyper-V-Tools": "Hyper-V GUI Management Tools", "RSAT-Clustering": "Failover Clustering Tools", "RSAT-Clustering-PowerShell": "Failover Cluster Module for Windows PowerShell", "RSAT-RemoteAccess": "Remote Access Management Tools", "RSAT-NPAS": "Network Policy and Access Services Tools", "SMTP-Server": "SMTP Server", "SNMP-Service": "SNMP Service", "Storage-Replica": "Storage Replica", "Telnet-Client": "Telnet Client", "TFTP-Client": "TFTP Client", "Windows-Server-Backup": "Windows Server Backup", "Wireless-Networking": "Wireless LAN Service", "Internet-Print-Client": "Internet Printing Client", "Windows-Internal-Database": "Windows Internal Database", EnhancedStorage: "Enhanced Storage", HostGuardianServiceRole: "Host Guardian Service", DeviceHealthAttestationService: "Device Health Attestation",
};

/** 이 cmdlet을 쓰려면 하나는 설치돼 있어야 하는 역할 */
const NEEDS: [RegExp, string[]][] = [
  [/-DnsServer/i, ["DNS", "RSAT-DNS-Server"]],
  [/-DhcpServer/i, ["DHCP", "RSAT-DHCP"]],
  [/-ADDS/, ["AD-Domain-Services"]],
  [/-(Adcs|CA[A-Z])/, ["ADCS-Cert-Authority", "ADCS-Web-Enrollment", "ADCS-Enroll-Web-Pol", "ADCS-Enroll-Web-Svc", "ADCS-Online-Cert", "ADCS-Device-Enrollment", "AD-Certificate"]],
  [/-Adfs/, ["ADFS-Federation"]],
  [/-(AD[A-Z]|KdsRootKey|GP[A-Z])/, ["AD-Domain-Services", "RSAT-AD-PowerShell", "GPMC", "RSAT-AD-Tools", "RSAT-ADDS"]],
  [/-WebApplicationProxy/, ["Web-Application-Proxy"]],
  [/-Web(site|Binding|AppPool|Application|VirtualDirectory|Configuration)/, ["Web-Server", "Web-Scripting-Tools"]],
  [/-Dfsn/, ["FS-DFS-Namespace", "RSAT-DFS-Mgmt-Con"]],
  [/-Dfs(r|Repl)/, ["FS-DFS-Replication", "RSAT-DFS-Mgmt-Con"]],
  [/-Fsrm/, ["FS-Resource-Manager"]],
  [/-Iscsi(Virtual|Server)/, ["FS-iSCSITarget-Server"]],
  [/-Dedup/, ["FS-Data-Deduplication"]],
  [/-Sync(Share|Server)/, ["FS-SyncShareService"]],
  [/-WB/, ["Windows-Server-Backup"]],
  [/-Cluster/, ["Failover-Clustering", "RSAT-Clustering-PowerShell"]],
  [/-Nlb/, ["NLB"]],
  [/-(VM|VHD)/, ["Hyper-V", "Hyper-V-PowerShell"]],
  [/-(RemoteAccess|Vpn(S2S|Auth|IPAddress|Server)|DA[A-Z])/, ["RemoteAccess", "Routing", "DirectAccess-VPN"]],
  [/-Nps/, ["NPAS"]],
  [/-Wds/, ["WDS", "WDS-Deployment"]],
];
export const needs = (cmdlet: string): string[] | undefined => NEEDS.find(([re]) => re.test(cmdlet))?.[1];

/** 상태로 관리하는 대상 */
export interface NounDef {
  label: string;
  /** 이름이 되는 매개변수들 */
  key: string[];
  /** Get-* 표에 보일 열 */
  show: string[];
}
const N = (label: string, key: string, show = key): NounDef => ({ label, key: key.split(" "), show: show.split(" ") });
export const NOUNS: Record<string, NounDef> = {
  adorganizationalunit: N("AD OU", "DistinguishedName", "Name DistinguishedName"),
  aduser: N("AD 사용자", "SamAccountName", "Name SamAccountName Enabled DistinguishedName"),
  adgroup: N("AD 그룹", "Name", "Name GroupScope GroupCategory DistinguishedName"),
  adcomputer: N("AD 컴퓨터", "Name", "Name Enabled DistinguishedName"),
  adfinegrainedpasswordpolicy: N("세분화된 암호 정책", "Name", "Name Precedence MinPasswordLength LockoutThreshold"),
  adreplicationsite: N("AD 사이트", "Name"),
  adreplicationsubnet: N("AD 서브넷", "Name", "Name Site"),
  adreplicationsitelink: N("AD 사이트 링크", "Name", "Name Cost ReplicationFrequencyInMinutes SitesIncluded"),
  adserviceaccount: N("gMSA", "Name", "Name DNSHostName"),
  gpo: N("GPO", "Name", "Name Id"),
  gplink: N("GPO 연결", "Name Target", "Name Target LinkEnabled Enforced"),
  gpregistryvalue: N("GPO 값", "Name Key ValueName", "Name Key ValueName Value"),
  gppermission: N("GPO 권한", "Name TargetName", "Name TargetName PermissionLevel"),
  dnsserverclientsubnet: N("DNS 클라이언트 서브넷", "Name", "Name IPv4Subnet"),
  dnsserverzonescope: N("DNS 영역 범위", "ZoneName Name"),
  dnsserverqueryresolutionpolicy: N("DNS 정책", "Name", "Name Action ZoneName"),
  dnsserverzonedelegation: N("DNS 위임", "Name ChildZoneName", "Name ChildZoneName NameServer IPAddress"),
  dhcpserverv4scope: N("DHCP 범위", "ScopeId", "ScopeId SubnetMask Name State StartRange EndRange"),
  dhcpserverv4exclusionrange: N("DHCP 제외 범위", "ScopeId StartRange", "ScopeId StartRange EndRange"),
  dhcpserverv4reservation: N("DHCP 예약", "ScopeId IPAddress", "IPAddress ScopeId ClientId Name"),
  dhcpserverv4failover: N("DHCP 장애 조치", "Name", "Name PartnerServer ServerRole"),
  dhcpserverindc: N("DHCP 권한 부여", "DnsName", "IPAddress DnsName"),
  netfirewallrule: N("방화벽 규칙", "DisplayName", "DisplayName Enabled Direction Action"),
  netroute: N("경로", "DestinationPrefix", "DestinationPrefix NextHop InterfaceAlias RouteMetric"),
  netnat: N("NAT", "Name", "Name InternalIPInterfaceAddressPrefix"),
  netlbfoteam: N("NIC 팀", "Name", "Name TeamMembers TeamingMode"),
  smbshare: N("공유", "Name", "Name Path Description"),
  smbmapping: N("네트워크 드라이브", "LocalPath", "LocalPath RemotePath"),
  dfsnroot: N("DFS 네임스페이스", "Path", "Path Type"),
  dfsnfolder: N("DFS 폴더", "Path", "Path TargetPath"),
  dfsnfoldertarget: N("DFS 폴더 대상", "Path TargetPath"),
  dfsnroottarget: N("DFS 루트 대상", "Path TargetPath"),
  dfsreplicationgroup: N("DFS 복제 그룹", "GroupName"),
  dfsreplicatedfolder: N("DFS 복제 폴더", "GroupName FolderName", "GroupName FolderName DfsnPath"),
  dfsrconnection: N("DFS 복제 연결", "GroupName SourceComputerName DestinationComputerName"),
  dfsrmembership: N("DFS 복제 구성원", "GroupName FolderName ComputerName", "GroupName FolderName ComputerName ContentPath"),
  fsrmquotatemplate: N("할당량 템플릿", "Name", "Name Size SoftLimit"),
  fsrmquota: N("할당량", "Path", "Path Size Template"),
  fsrmautoquota: N("자동 할당량", "Path", "Path Template"),
  fsrmfilegroup: N("파일 그룹", "Name", "Name IncludePattern"),
  fsrmfilescreen: N("파일 차단", "Path", "Path IncludeGroup Active"),
  iscsivirtualdisk: N("iSCSI 가상 디스크", "Path", "Path SizeBytes"),
  iscsiservertarget: N("iSCSI 대상", "TargetName", "TargetName InitiatorIds"),
  website: N("웹 사이트", "Name", "Name State PhysicalPath"),
  webbinding: N("바인딩", "Name Protocol Port HostHeader", "Name Protocol Port HostHeader SslFlags"),
  webapppool: N("앱 풀", "Name"),
  webapplication: N("웹 응용 프로그램", "Site Name", "Site Name PhysicalPath"),
  webvirtualdirectory: N("가상 디렉터리", "Site Name", "Site Name PhysicalPath"),
  webapplicationproxyapplication: N("웹 앱 프록시", "Name", "Name ExternalUrl BackendServerUrl ExternalPreauthentication"),
  vpns2sinterface: N("S2S VPN", "Name", "Name Destination Protocol"),
  vpnconnection: N("VPN 연결", "Name", "Name ServerAddress TunnelType AuthenticationMethod"),
  npsradiusclient: N("RADIUS 클라이언트", "Name", "Name Address"),
  vm: N("가상 컴퓨터", "Name", "Name State Generation MemoryStartupBytes"),
  vhd: N("가상 하드 디스크", "Path", "Path SizeBytes"),
  vmswitch: N("가상 스위치", "Name", "Name SwitchType NetAdapterName"),
  cluster: N("클러스터", "Name", "Name Node StaticAddress"),
  catemplate: N("CA 템플릿", "Name"),
  cacrldistributionpoint: N("CDP", "Uri"),
  caauthorityinformationaccess: N("AIA", "Uri"),
  rdsessioncollection: N("RDS 컬렉션", "CollectionName", "CollectionName SessionHost"),
  rdremoteapp: N("RemoteApp", "CollectionName DisplayName", "CollectionName DisplayName FilePath"),
  wdsinstallimagegroup: N("WDS 이미지 그룹", "Name"),
  localuser: N("로컬 사용자", "Name", "Name Enabled Description"),
  localgroup: N("로컬 그룹", "Name", "Name Description"),
  scheduledtask: N("예약 작업", "TaskName", "TaskName Action Trigger"),
  syncshare: N("Work Folders 공유", "Name", "Name Path User"),
  storagepool: N("저장소 풀", "FriendlyName", "FriendlyName PhysicalDisks"),
  virtualdisk: N("가상 디스크", "FriendlyName", "FriendlyName ResiliencySettingName Size"),
  adfsrelyingpartytrust: N("AD FS 신뢰 당사자", "Name", "Name Identifier"),
  adfsnonclaimsawarerelyingpartytrust: N("AD FS 비클레임 신뢰 당사자", "Name", "Name Identifier"),
};
