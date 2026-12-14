/**
 * cmdlet 목록. 한 줄 = `이름 위치인자… | 이름으로만 쓰는 매개변수…`
 * 표시: ! 필수, ? 스위치(값 없음), ^ 파이프라인으로 받을 수 있음
 * 여기에 줄을 더하는 것만으로 새 cmdlet이 채점·자동완성·약어에 모두 반영된다.
 */
export const CMDLETS = `
# 컴퓨터·네트워크
Rename-Computer NewName! | LocalCredential DomainCredential Restart? ComputerName
Restart-Computer ComputerName^ | Wait? Timeout For Delay
Stop-Computer ComputerName^
Add-Computer DomainName | OUPath NewName WorkgroupName Restart? Options UnjoinDomainCredential
Remove-Computer ComputerName | UnjoinDomainCredential WorkgroupName Restart?
Get-ComputerInfo Property
Set-TimeZone Name^ | Id
Get-TimeZone Name | ListAvailable?
Get-NetAdapter Name^ | InterfaceIndex InterfaceDescription Physical?
Rename-NetAdapter Name!^ NewName! | InterfaceDescription
Set-NetAdapter Name!^ | MacAddress VlanID InterfaceDescription
Enable-NetAdapter Name!^
Disable-NetAdapter Name!^
Restart-NetAdapter Name!^
Disable-NetAdapterBinding Name!^ | ComponentID DisplayName AllBindings?
Enable-NetAdapterBinding Name!^ | ComponentID DisplayName AllBindings?
Get-NetAdapterBinding Name^ | ComponentID DisplayName
New-NetIPAddress IPAddress! | InterfaceAlias^ InterfaceIndex^ PrefixLength DefaultGateway AddressFamily Type SkipAsSource PolicyStore
Set-NetIPAddress IPAddress^ | InterfaceAlias^ InterfaceIndex^ PrefixLength AddressFamily SkipAsSource
Remove-NetIPAddress IPAddress^ | InterfaceAlias^ InterfaceIndex^ PrefixLength DefaultGateway AddressFamily
Get-NetIPAddress IPAddress | InterfaceAlias^ InterfaceIndex^ AddressFamily PrefixLength
Get-NetIPConfiguration InterfaceAlias^ | InterfaceIndex All? Detailed?
Set-NetIPInterface InterfaceAlias^ | InterfaceIndex^ Forwarding Dhcp AddressFamily InterfaceMetric NlMtuBytes WeakHostSend WeakHostReceive
Get-NetIPInterface InterfaceAlias^ | InterfaceIndex^ AddressFamily Forwarding Dhcp
Set-DnsClientServerAddress InterfaceAlias^ | InterfaceIndex^ ServerAddresses ResetServerAddresses?
Get-DnsClientServerAddress InterfaceAlias^ | InterfaceIndex^ AddressFamily
Set-DnsClient InterfaceAlias^ | InterfaceIndex^ ConnectionSpecificSuffix RegisterThisConnectionsAddress UseSuffixWhenRegistering
Set-DnsClientGlobalSetting | SuffixSearchList UseDevolution DevolutionLevel
Add-DnsClientNrptRule Namespace | NameServers DnsSecEnable? DnsSecValidationRequired? DAEnable? GpoName DisplayName Comment
Clear-DnsClientCache
Register-DnsClient
Resolve-DnsName Name!^ Type | Server DnsOnly? DnssecOk? NoHostsFile?
New-NetRoute DestinationPrefix! | InterfaceAlias^ InterfaceIndex^ NextHop RouteMetric AddressFamily PolicyStore
Remove-NetRoute DestinationPrefix^ | InterfaceAlias InterfaceIndex NextHop
Get-NetRoute DestinationPrefix | InterfaceAlias InterfaceIndex NextHop AddressFamily
Test-NetConnection ComputerName^ CommonTCPPort | Port TraceRoute? InformationLevel
Test-Connection ComputerName!^ | Count Quiet? Delay BufferSize
New-NetFirewallRule | DisplayName! Name Group Direction Action Protocol LocalPort RemotePort LocalAddress RemoteAddress Program Service Profile Enabled Description IcmpType InterfaceAlias EdgeTraversalPolicy GPOSession PolicyStore
Set-NetFirewallRule Name^ | DisplayName DisplayGroup Enabled Action Direction Profile LocalPort RemotePort Protocol LocalAddress RemoteAddress NewDisplayName
Enable-NetFirewallRule Name^ | DisplayName DisplayGroup Group
Disable-NetFirewallRule Name^ | DisplayName DisplayGroup Group
Remove-NetFirewallRule Name^ | DisplayName DisplayGroup
Get-NetFirewallRule Name | DisplayName DisplayGroup Enabled Direction
Set-NetFirewallProfile Name^ | Profile All? Enabled DefaultInboundAction DefaultOutboundAction LogFileName LogAllowed LogBlocked
Get-NetFirewallProfile Name | Profile All?
Set-NetConnectionProfile Name^ | InterfaceAlias^ InterfaceIndex^ NetworkCategory
Get-NetConnectionProfile Name | InterfaceAlias InterfaceIndex
New-NetLbfoTeam Name! TeamMembers! TeamNicName TeamingMode LoadBalancingAlgorithm
New-NetNat Name! | InternalIPInterfaceAddressPrefix ExternalIPInterfaceAddressPrefix
Add-NetNatExternalAddress NatName! | IPAddress PortStart PortEnd
Add-NetNatStaticMapping NatName! | ExternalIPAddress ExternalPort InternalIPAddress InternalPort Protocol
New-NetIPsecRule | DisplayName! Name Mode LocalAddress RemoteAddress LocalTunnelEndpoint RemoteTunnelEndpoint InboundSecurity OutboundSecurity Phase1AuthSet Phase2AuthSet QuickModeCryptoSet KeyModule Profile Enabled Protocol LocalPort RemotePort Description
New-NetIPsecAuthProposal | Machine? User? PreSharedKey Cert? Kerberos? Authority AuthorityType Anonymous?
New-NetIPsecPhase1AuthSet | DisplayName! Proposal Name Default?
New-NetIPsecPhase2AuthSet | DisplayName! Proposal Name
New-NetIPsecMainModeCryptoProposal | Encryption Hash KeyExchange
New-NetIPsecMainModeCryptoSet | DisplayName! Proposal MaxMinutes MaxSessions Name Default?
New-NetIPsecQuickModeCryptoProposal | Encapsulation Encryption ESPHash AHHash MaxMinutes MaxKiloBytes
New-NetIPsecQuickModeCryptoSet | DisplayName! Proposal PerfectForwardSecrecyGroup Name Default?
New-NetIPsecMainModeRule | DisplayName! MainModeCryptoSet Phase1AuthSet LocalAddress RemoteAddress Name Profile
# 역할·서비스
Install-WindowsFeature Name!^ | IncludeManagementTools? IncludeAllSubFeature? Restart? Source ComputerName Vhd ConfigurationFilePath
Uninstall-WindowsFeature Name!^ | IncludeManagementTools? Remove? Restart?
Get-WindowsFeature Name^ | ComputerName
Get-Service Name^ | DisplayName ComputerName
Start-Service Name!^ | DisplayName
Stop-Service Name!^ | DisplayName NoWait?
Restart-Service Name!^ | DisplayName
Set-Service Name!^ | StartupType Status DisplayName Description
Get-Process Name^ | Id
Stop-Process Id^ | Name
Start-Process FilePath! ArgumentList | Wait? NoNewWindow? Verb WorkingDirectory
Get-EventLog LogName! | Newest EntryType Source
Get-WinEvent LogName | MaxEvents FilterHashtable
Enable-PSRemoting | SkipNetworkProfileCheck?
Enter-PSSession ComputerName
Exit-PSSession
New-PSSession ComputerName
Invoke-Command ComputerName ScriptBlock | Session FilePath ArgumentList AsJob?
Set-ExecutionPolicy ExecutionPolicy! Scope
Get-ExecutionPolicy Scope
Register-ScheduledTask TaskName! | TaskPath Action Trigger User Password RunLevel Settings Principal Description
New-ScheduledTaskAction Execute! Argument | WorkingDirectory
New-ScheduledTaskTrigger | Once? Daily? Weekly? AtLogOn? AtStartup? At DaysInterval DaysOfWeek RepetitionInterval RepetitionDuration User
New-ScheduledTaskPrincipal UserId | LogonType RunLevel GroupId
New-ScheduledTaskSettingsSet | StartWhenAvailable? AllowStartIfOnBatteries? DontStopIfGoingOnBatteries?
Set-Date Date!
# AD DS
Install-ADDSForest | DomainName! DomainNetbiosName ForestMode DomainMode InstallDns? SafeModeAdministratorPassword! DatabasePath LogPath SysvolPath CreateDnsDelegation? DnsDelegationCredential NoRebootOnCompletion? SkipPreChecks? NoDnsOnNetwork?
Install-ADDSDomainController | DomainName! SafeModeAdministratorPassword! InstallDns? SiteName ReadOnlyReplica? NoGlobalCatalog? ReplicationSourceDC DatabasePath LogPath SysvolPath CreateDnsDelegation? CriticalReplicationOnly? NoRebootOnCompletion? InstallationMediaPath DelegatedAdministratorAccountName AllowPasswordReplicationAccountName DenyPasswordReplicationAccountName
Install-ADDSDomain | NewDomainName! ParentDomainName! DomainType NewDomainNetbiosName SafeModeAdministratorPassword! InstallDns? CreateDnsDelegation? DnsDelegationCredential DomainMode SiteName ReplicationSourceDC DatabasePath LogPath SysvolPath NoRebootOnCompletion?
Uninstall-ADDSDomainController | LocalAdministratorPassword LastDomainControllerInDomain? ForceRemoval? DemoteOperationMasterRole? RemoveApplicationPartitions? IgnoreLastDnsServerForZone? NoRebootOnCompletion?
Add-ADDSReadOnlyDomainControllerAccount | DomainControllerAccountName! DomainName! SiteName! DelegatedAdministratorAccountName AllowPasswordReplicationAccountName DenyPasswordReplicationAccountName InstallDns? NoGlobalCatalog?
New-ADOrganizationalUnit Name! Path | ProtectedFromAccidentalDeletion Description DisplayName City Country ManagedBy
Set-ADOrganizationalUnit Identity!^ | ProtectedFromAccidentalDeletion Description DisplayName
Remove-ADOrganizationalUnit Identity!^ | Recursive?
Get-ADOrganizationalUnit Identity | Filter SearchBase Properties
New-ADUser Name!^ | SamAccountName UserPrincipalName GivenName Surname Initials DisplayName AccountPassword Enabled PasswordNeverExpires ChangePasswordAtLogon CannotChangePassword PasswordNotRequired Path EmailAddress Title Department Company Office OfficePhone MobilePhone City State Country StreetAddress PostalCode Description HomeDirectory HomeDrive HomePage ProfilePath ScriptPath Manager EmployeeID EmployeeNumber AccountExpirationDate LogonWorkstations OtherAttributes Type Instance Division Organization SmartcardLogonRequired TrustedForDelegation AllowReversiblePasswordEncryption
Set-ADUser Identity!^ | SamAccountName UserPrincipalName GivenName Surname Initials DisplayName Enabled PasswordNeverExpires ChangePasswordAtLogon CannotChangePassword PasswordNotRequired EmailAddress Title Department Company Office OfficePhone MobilePhone City State Country StreetAddress PostalCode Description HomeDirectory HomeDrive HomePage ProfilePath ScriptPath Manager EmployeeID AccountExpirationDate LogonHours LogonWorkstations Add Remove Replace Clear SmartcardLogonRequired TrustedForDelegation Division Organization
Remove-ADUser Identity!^
Get-ADUser Identity^ | Filter SearchBase SearchScope Properties LDAPFilter
Set-ADAccountPassword Identity!^ | NewPassword OldPassword Reset?
Enable-ADAccount Identity!^
Disable-ADAccount Identity!^
Unlock-ADAccount Identity!^
Set-ADAccountControl Identity!^ | PasswordNeverExpires CannotChangePassword PasswordNotRequired TrustedForDelegation TrustedToAuthForDelegation AccountNotDelegated DoesNotRequirePreAuth Enabled UseDESKeyOnly
Set-ADAccountExpiration Identity!^ DateTime | TimeSpan
New-ADGroup Name!^ GroupScope! | SamAccountName GroupCategory Path Description DisplayName ManagedBy HomePage
Set-ADGroup Identity!^ | GroupScope GroupCategory Description DisplayName ManagedBy Add Remove Replace Clear
Remove-ADGroup Identity!^
Get-ADGroup Identity^ | Filter SearchBase Properties
Add-ADGroupMember Identity!^ Members! | MemberTimeToLive
Remove-ADGroupMember Identity!^ Members!
Get-ADGroupMember Identity!^ | Recursive?
Add-ADPrincipalGroupMembership Identity!^ MemberOf!
Get-ADPrincipalGroupMembership Identity!^
New-ADComputer Name!^ | SamAccountName Path Enabled Description DNSHostName
Set-ADComputer Identity!^ | Add Remove Replace Clear Description ManagedBy PrincipalsAllowedToDelegateToAccount TrustedForDelegation KerberosEncryptionType
Get-ADComputer Identity^ | Filter SearchBase Properties
Remove-ADComputer Identity!^
Get-ADDomain Identity
Set-ADDomain Identity! | AllowedDNSSuffixes ManagedBy Replace LastLogonReplicationInterval
Get-ADForest Identity
Set-ADForest Identity! | UPNSuffixes SPNSuffixes
Set-ADDomainMode Identity! DomainMode!
Set-ADForestMode Identity! ForestMode!
Get-ADDomainController Identity | Filter Discover?
Move-ADDirectoryServer Identity!^ Site!
Move-ADDirectoryServerOperationMasterRole Identity! OperationMasterRole!
Move-ADObject Identity!^ TargetPath!
Set-ADObject Identity!^ | Add Remove Replace Clear Description ProtectedFromAccidentalDeletion
Rename-ADObject Identity!^ NewName!
Get-ADObject Identity^ | Filter SearchBase Properties IncludeDeletedObjects?
Remove-ADObject Identity!^ | Recursive?
Restore-ADObject Identity!^ | NewName TargetPath
Enable-ADOptionalFeature Identity! Scope! Target!
Set-ADDefaultDomainPasswordPolicy Identity!^ | MinPasswordLength ComplexityEnabled MaxPasswordAge MinPasswordAge PasswordHistoryCount LockoutThreshold LockoutDuration LockoutObservationWindow ReversibleEncryptionEnabled
Get-ADDefaultDomainPasswordPolicy Identity
New-ADFineGrainedPasswordPolicy Name! Precedence! | MinPasswordLength ComplexityEnabled MaxPasswordAge MinPasswordAge PasswordHistoryCount LockoutThreshold LockoutDuration LockoutObservationWindow ReversibleEncryptionEnabled Description DisplayName ProtectedFromAccidentalDeletion
Add-ADFineGrainedPasswordPolicySubject Identity!^ Subjects!
Get-ADFineGrainedPasswordPolicy Identity | Filter
New-ADReplicationSite Name! | Description
Set-ADReplicationSite Identity!^ | Description InterSiteTopologyGenerator UniversalGroupCachingEnabled
Get-ADReplicationSite Identity | Filter
Remove-ADReplicationSite Identity!^
New-ADReplicationSubnet Name! Site | Location Description
New-ADReplicationSiteLink Name! SitesIncluded | Cost ReplicationFrequencyInMinutes InterSiteTransportProtocol Description ReplicationSchedule
Set-ADReplicationSiteLink Identity!^ | Cost ReplicationFrequencyInMinutes SitesIncluded ReplicationSchedule Replace
Get-ADReplicationSiteLink Identity | Filter
New-ADServiceAccount Name! | DNSHostName PrincipalsAllowedToRetrieveManagedPassword ServicePrincipalNames Enabled KerberosEncryptionType Path
Install-ADServiceAccount Identity!^
Test-ADServiceAccount Identity!^
Add-KdsRootKey | EffectiveImmediately? EffectiveTime
New-ADClaimType DisplayName! | SourceAttribute AppliesToClasses ID Enabled SuggestedValues ValueType
Get-ADClaimType Identity | Filter
New-ADResourceProperty DisplayName! | ResourcePropertyValueType SuggestedValues IsSecured ID
Add-ADResourcePropertyListMember Identity! Members!
New-ADCentralAccessRule Name! | ResourceCondition CurrentAcl ProposedAcl Description
New-ADCentralAccessPolicy Name! | Description
Add-ADCentralAccessPolicyMember Identity! Members!
New-ADTrust Name! | TrustDirection TrustType
# 그룹 정책
New-GPO Name! | Comment Domain StarterGpoName
Get-GPO Name^ | All? Guid
Remove-GPO Name!^
New-GPLink Name!^ Target! | LinkEnabled Order Enforced Domain
Set-GPLink Name!^ Target! | LinkEnabled Order Enforced
Remove-GPLink Name!^ Target!
Set-GPRegistryValue Name!^ | Key! ValueName Type Value Additive? Disable? ValuePrefix
Get-GPRegistryValue Name!^ Key!
Remove-GPRegistryValue Name!^ Key! | ValueName
Set-GPPrefRegistryValue Name!^ | Context Action Key ValueName Type Value Order
Set-GPPermission Name!^ PermissionLevel! TargetName! TargetType! | Replace? All? Guid
Get-GPPermission Name! | All? TargetName TargetType
Set-GPInheritance Target! IsBlocked!
Get-GPInheritance Target!
Get-GPOReport Name ReportType Path | All?
Backup-GPO Name | Path! All? Comment
Import-GPO | BackupGpoName BackupId Path! TargetName! CreateIfNeeded?
Invoke-GPUpdate Computer | Target RandomDelayInMinutes Boot? LogOff?
# DNS 서버
Add-DnsServerPrimaryZone Name | ZoneFile NetworkId ReplicationScope DynamicUpdate LoadExisting? DirectoryPartitionName ResponsiblePerson
Add-DnsServerSecondaryZone Name | ZoneFile MasterServers! NetworkId LoadExisting?
Add-DnsServerStubZone Name | ZoneFile MasterServers! NetworkId ReplicationScope
Add-DnsServerConditionalForwarderZone Name! MasterServers! | ReplicationScope ForwarderTimeout UseRecursion DirectoryPartitionName
Set-DnsServerPrimaryZone Name!^ | SecureSecondaries SecondaryServers Notify NotifyServers DynamicUpdate ZoneFile ReplicationScope AllowedDcForNsRecordsAutoCreation
Set-DnsServerConditionalForwarderZone Name!^ | MasterServers ReplicationScope
Add-DnsServerZoneDelegation Name!^ ChildZoneName! NameServer! IPAddress!
Remove-DnsServerZone Name!^
Get-DnsServerZone Name^
Start-DnsServerZoneTransfer Name!^ | FullTransfer?
Add-DnsServerResourceRecordA ZoneName!^ Name! IPv4Address! | CreatePtr? TimeToLive AllowUpdateAny? AgeRecord? ZoneScope
Add-DnsServerResourceRecordAAAA ZoneName!^ Name! IPv6Address! | CreatePtr? TimeToLive
Add-DnsServerResourceRecordCName ZoneName!^ Name! HostNameAlias! | TimeToLive ZoneScope
Add-DnsServerResourceRecordMX ZoneName!^ Name! MailExchange! Preference! | TimeToLive
Add-DnsServerResourceRecordPtr ZoneName!^ Name! PtrDomainName! | TimeToLive
Add-DnsServerResourceRecord ZoneName!^ | Name! A? AAAA? CName? MX? Ptr? NS? Srv? Txt? IPv4Address IPv6Address HostNameAlias MailExchange Preference PtrDomainName NameServer DomainName Priority Weight Port DescriptiveText CreatePtr? TimeToLive ZoneScope
Remove-DnsServerResourceRecord ZoneName!^ RRType Name RecordData | InputObject^
Set-DnsServerResourceRecord NewInputObject! OldInputObject! ZoneName! | ZoneScope
Get-DnsServerResourceRecord ZoneName!^ Name RRType | Node? ZoneScope
Set-DnsServerForwarder IPAddress | UseRootHint Timeout EnableReordering
Add-DnsServerForwarder IPAddress!
Remove-DnsServerForwarder IPAddress!
Get-DnsServerForwarder
Set-DnsServerRecursion | Enable AdditionalTimeout SecureResponse
Set-DnsServerScavenging ScavengingState | RefreshInterval NoRefreshInterval ScavengingInterval ApplyOnAllZones?
Set-DnsServerZoneAging Name!^ Aging | RefreshInterval NoRefreshInterval ScavengeServers
Add-DnsServerRootHint NameServer! IPAddress!
Get-DnsServerRootHint
Remove-DnsServerRootHint NameServer IPAddress | InputObject^
Set-DnsServerSetting InputObject^ | All?
Set-DnsServerDiagnostics | All DebugLogging
Invoke-DnsServerZoneSign ZoneName!^ | SignWithDefault? DoResign?
Add-DnsServerSigningKey ZoneName!^ Type CryptoAlgorithm | KeyLength
Add-DnsServerTrustAnchor Name | CryptoAlgorithm KeyProtocol Base64Data KeyType KeyTag DigestType Digest Root?
Import-DnsServerResourceRecordDS ZoneName! DSSetFile!
Export-DnsServerDnsSecPublicKey ZoneName! Path
Add-DnsServerClientSubnet Name! | IPv4Subnet IPv6Subnet
Add-DnsServerZoneScope ZoneName! Name!
Add-DnsServerQueryResolutionPolicy Name! | Action! Fqdn ClientSubnet ServerInterface ZoneScope ZoneName QType TimeOfDay ProcessingOrder Condition ApplyOnRecursion? RecursionScope
Get-DnsServerStatistics ZoneName
Clear-DnsServerCache
# DHCP 서버
Add-DhcpServerInDC DnsName IPAddress
Get-DhcpServerInDC
Remove-DhcpServerInDC DnsName IPAddress
Add-DhcpServerSecurityGroup
Add-DhcpServerv4Scope StartRange! EndRange! Name! SubnetMask! | Description State LeaseDuration Type SuperscopeName Delay MaxBootpClients ActivatePolicies
Set-DhcpServerv4Scope ScopeId!^ | Name StartRange EndRange Description State LeaseDuration
Remove-DhcpServerv4Scope ScopeId!^
Get-DhcpServerv4Scope ScopeId^
Set-DhcpServerv4OptionValue OptionId Value | ScopeId^ DnsServer Router DnsDomain WinsServer ReservedIP PolicyName VendorClass UserClass Wpad
Get-DhcpServerv4OptionValue OptionId | ScopeId^ All?
Add-DhcpServerv4OptionDefinition Name! OptionId! Type! | Description DefaultValue MultiValued? VendorClass
Add-DhcpServerv4ExclusionRange ScopeId!^ StartRange! EndRange!
Get-DhcpServerv4ExclusionRange ScopeId^
Add-DhcpServerv4Reservation ScopeId!^ IPAddress! ClientId! | Name Description Type
Get-DhcpServerv4Reservation ScopeId^
Get-DhcpServerv4Lease ScopeId^ | AllLeases?
Add-DhcpServerv4Failover Name! | PartnerServer! ScopeId! ServerRole ReservePercent LoadBalancePercent MaxClientLeadTime AutoStateTransition StateSwitchInterval SharedSecret
Set-DhcpServerv4DnsSetting | ScopeId^ DynamicUpdates DeleteDnsRRonLeaseExpiry UpdateDnsRRForOlderClients NameProtection DisableDnsPtrRRUpdate
Set-DhcpServerDnsCredential Credential!
Add-DhcpServerv4Superscope SuperscopeName! ScopeId!
Add-DhcpServerv4Policy Name! Condition! | ScopeId ProcessingOrder Enabled MacAddress VendorClass Fqdn
Add-DhcpServerv6Scope Prefix! Name! | Description Preference State
Set-DhcpServerv6OptionValue OptionId Value | Prefix DnsServer DomainSearchList
Backup-DhcpServer Path!
Restore-DhcpServer Path!
Invoke-DhcpServerv4FailoverReplication ScopeId | Name
Set-DhcpServerSetting | ConflictDetectionAttempts ActivatePolicies DynamicBootp
# 파일·디스크·공유
New-SmbShare Name! Path! | FullAccess ChangeAccess ReadAccess NoAccess Description FolderEnumerationMode CachingMode EncryptData ConcurrentUserLimit ContinuouslyAvailable ScopeName Temporary?
Set-SmbShare Name!^ | Description FolderEnumerationMode CachingMode EncryptData ConcurrentUserLimit
Remove-SmbShare Name!^
Get-SmbShare Name^
Grant-SmbShareAccess Name!^ | AccountName! AccessRight!
Revoke-SmbShareAccess Name!^ | AccountName!
Block-SmbShareAccess Name!^ | AccountName!
Get-SmbShareAccess Name!^
New-SmbMapping LocalPath RemotePath | Persistent UserName Password
Set-SmbServerConfiguration | EnableSMB1Protocol EncryptData RequireSecuritySignature
New-PSDrive Name! PSProvider! Root! | Persist? Scope Description
Get-Disk Number^ | FriendlyName UniqueId
Set-Disk Number^ | IsOffline IsReadOnly PartitionStyle
Initialize-Disk Number!^ | PartitionStyle
Clear-Disk Number!^ | RemoveData? RemoveOEM?
New-Partition DiskNumber!^ | Size UseMaximumSize? DriveLetter AssignDriveLetter? GptType IsActive? IsHidden? Offset Alignment
Set-Partition DriveLetter^ | NewDriveLetter DiskNumber PartitionNumber IsActive NoDefaultDriveLetter
Resize-Partition DriveLetter^ | Size! DiskNumber PartitionNumber
Remove-Partition DriveLetter^ | DiskNumber PartitionNumber
Get-Partition DiskNumber^ PartitionNumber | DriveLetter
Add-PartitionAccessPath DiskNumber^ PartitionNumber^ AccessPath | DriveLetter AssignDriveLetter?
Format-Volume DriveLetter^ | FileSystem NewFileSystemLabel AllocationUnitSize Full? Compress? Partition
Set-Volume DriveLetter^ | NewFileSystemLabel
Get-Volume DriveLetter^ | FileSystemLabel
New-Volume DiskNumber | FriendlyName! DriveLetter FileSystem Size StoragePoolFriendlyName ResiliencySettingName AccessPath ProvisioningType
Get-PhysicalDisk FriendlyName | CanPool
New-StoragePool FriendlyName! | StorageSubSystemFriendlyName PhysicalDisks! ResiliencySettingNameDefault ProvisioningTypeDefault
New-VirtualDisk FriendlyName! | StoragePoolFriendlyName! Size UseMaximumSize? ResiliencySettingName ProvisioningType NumberOfColumns PhysicalDiskRedundancy NumberOfDataCopies
Get-VirtualDisk FriendlyName
Enable-DedupVolume Volume! | UsageType
Set-DedupVolume Volume! | MinimumFileAgeDays
Start-DedupJob Type! Volume!
Mount-DiskImage ImagePath!^
Dismount-DiskImage ImagePath!^
Enable-BitLocker MountPoint!^ | EncryptionMethod UsedSpaceOnly? TpmProtector? PasswordProtector? Password RecoveryPasswordProtector? RecoveryKeyPath StartupKeyProtector? SkipHardwareTest? AdAccountOrGroup TpmAndPinProtector? Pin TpmAndStartupKeyProtector?
Add-BitLockerKeyProtector MountPoint!^ | PasswordProtector? Password RecoveryPasswordProtector? AdAccountOrGroupProtector? AdAccountOrGroup TpmProtector?
Get-BitLockerVolume MountPoint
Backup-BitLockerKeyProtector MountPoint!^ KeyProtectorId!
# DFS·FSRM·iSCSI·백업·Work Folders
New-DfsnRoot Path! TargetPath! | Type! Description EnableAccessBasedEnumeration TimeToLiveSec EnableSiteCosting EnableInsiteReferrals State
Set-DfsnRoot Path!^ | EnableAccessBasedEnumeration Description EnableSiteCosting
New-DfsnRootTarget Path! TargetPath!
Get-DfsnRoot Path
New-DfsnFolder Path! TargetPath! | Description EnableInsiteReferrals EnableTargetFailback TimeToLiveSec State TargetState
Get-DfsnFolder Path!
New-DfsnFolderTarget Path! TargetPath! | State ReferralPriorityClass
New-DfsReplicationGroup GroupName! | Description DomainName
New-DfsReplicatedFolder GroupName!^ FolderName! | DfsnPath Description FileNameToExclude DirectoryNameToExclude
Add-DfsrMember GroupName!^ ComputerName! | Description
Add-DfsrConnection GroupName!^ SourceComputerName! DestinationComputerName! | Description DisableConnection
Set-DfsrMembership GroupName! FolderName! ComputerName! | ContentPath PrimaryMember StagingPath StagingPathQuotaInMB ReadOnly ConflictAndDeletedQuotaInMB
Update-DfsrConfigurationFromAD ComputerName
New-FsrmQuotaTemplate Name! | Size! SoftLimit? Threshold Description
New-FsrmQuota Path! | Size SoftLimit? Template Threshold Description
New-FsrmAutoQuota Path! Template!
New-FsrmQuotaThreshold Percentage! | Action
New-FsrmAction Type! | MailTo Subject Body EventType Command
New-FsrmFileGroup Name! IncludePattern | ExcludePattern Description
New-FsrmFileScreen Path! | IncludeGroup Active? Template Notification Description
New-FsrmFileScreenTemplate Name! | IncludeGroup Active? Notification
New-FsrmFileScreenException Path! | IncludeGroup
New-FsrmClassificationPropertyDefinition Name! | Type! Description DisplayName PossibleValue
New-FsrmClassificationRule Name! | Property! Namespace! ClassificationMechanism! PropertyValue ContentString ContentRegularExpression ReevaluateProperty Parameters
New-FsrmFmjCondition Property! | Condition! Value DateOffset
New-FsrmFmjAction Type! | ExpirationFolder Command CommandParameters RmsTemplate
New-FsrmFileManagementJob Name! | Namespace! Action Condition Schedule Continuous? Description FileNamePattern
New-FsrmScheduledTask | Time! Weekly Monthly RunDuration
Start-FsrmClassification | RunDuration Queue?
Start-FsrmFileManagementJob Name!
Set-FsrmSetting | SmtpServer AdminEmailAddress FromEmailAddress
New-IscsiVirtualDisk Path! SizeBytes | Description ParentPath UseFixed?
New-IscsiServerTarget TargetName! | InitiatorIds
Set-IscsiServerTarget TargetName! | InitiatorIds EnableChap Chap EnableReverseChap ReverseChap
Add-IscsiVirtualDiskTargetMapping TargetName! Path! | Lun
New-IscsiTargetPortal TargetPortalAddress! | TargetPortalPortNumber InitiatorPortalAddress
Get-IscsiTarget NodeAddress | IscsiTargetPortal
Connect-IscsiTarget NodeAddress^ | IsPersistent IsMultipathEnabled TargetPortalAddress AuthenticationType ChapUsername ChapSecret InitiatorPortalAddress
Get-IscsiSession
New-WBPolicy
Get-WBPolicy
New-WBFileSpec FileSpec! | Exclude? NonRecursive?
Add-WBFileSpec Policy! FileSpec!
New-WBBackupTarget | NetworkPath Credential VolumePath Disk NonInheritAcl? RemovableDrive
Add-WBBackupTarget Policy! Target!
Add-WBSystemState Policy!
Add-WBBareMetalRecovery Policy!
Add-WBVolume Policy! Volume!
Set-WBSchedule Policy! Schedule!
Set-WBPolicy Policy! | AllowDeleteOldBackups?
Start-WBBackup Policy! | Async?
New-SyncShare Name! Path! User | RequireEncryption RequirePasswordAutoLock UserFolderName
Set-SyncServerSetting | ADFSUrl AdminEmailAddress
# 인증서
Install-AdcsCertificationAuthority | CAType CACommonName CADistinguishedNameSuffix KeyLength HashAlgorithmName CryptoProviderName ValidityPeriod ValidityPeriodUnits OutputCertRequestFile ParentCA DatabaseDirectory LogDirectory OverwriteExistingKey? CertFile CertFilePassword
Install-AdcsWebEnrollment | CAConfig
Install-AdcsOnlineResponder
Install-AdcsNetworkDeviceEnrollmentService | ServiceAccountName ServiceAccountPassword RAName CAConfig ApplicationPoolIdentity?
Install-AdcsEnrollmentPolicyWebService | AuthenticationType SSLCertThumbprint KeyBasedRenewal?
Install-AdcsEnrollmentWebService | CAConfig AuthenticationType SSLCertThumbprint ApplicationPoolIdentity? AllowKeyBasedRenewal? RenewalOnly? ServiceAccountName ServiceAccountPassword
Add-CATemplate Name!
Remove-CATemplate Name!
Get-CATemplate
Add-CACrlDistributionPoint Uri! | PublishToServer? PublishDeltaToServer? AddToCertificateCdp? AddToFreshestCrl? AddToCrlCdp? AddToCrlIdp?
Remove-CACrlDistributionPoint Uri!^
Get-CACrlDistributionPoint
Add-CAAuthorityInformationAccess Uri! | AddToCertificateAia? AddToCertificateOcsp?
Remove-CAAuthorityInformationAccess Uri!^
Get-CAAuthorityInformationAccess
Get-Certificate | Template Url SubjectName DnsName CertStoreLocation Credential Request
New-SelfSignedCertificate | DnsName Subject CertStoreLocation NotAfter FriendlyName KeyExportPolicy KeyLength KeyUsage Type TextExtension HashAlgorithm
Import-Certificate FilePath!^ CertStoreLocation
Export-Certificate Cert!^ FilePath! | Type
Import-PfxCertificate FilePath!^ CertStoreLocation | Password Exportable?
Export-PfxCertificate Cert!^ FilePath! | Password ProtectTo ChainOption
# 웹
New-Website Name! | PhysicalPath Port Ssl? HostHeader IPAddress ApplicationPool SslFlags Id
Get-Website Name
Remove-Website Name!^
Start-Website Name!^
Stop-Website Name!^
New-WebBinding Name^ | Protocol Port IPAddress HostHeader SslFlags
Get-WebBinding Name^ | Protocol Port HostHeader IPAddress
Remove-WebBinding Name^ | Protocol Port HostHeader IPAddress BindingInformation
Set-WebBinding Name | BindingInformation PropertyName Value HostHeader Port
New-WebAppPool Name!
Restart-WebAppPool Name!^
New-WebApplication Name! | Site PhysicalPath ApplicationPool
New-WebVirtualDirectory Name! | Site PhysicalPath Application
ConvertTo-WebApplication PSPath!^ | ApplicationPool
Set-WebConfigurationProperty Filter! | Name! Value! PSPath Location AtIndex AtElement Clr
Get-WebConfigurationProperty Filter! | Name! PSPath Location
Add-WebConfigurationProperty Filter! | Name! Value! PSPath Location AtIndex
Remove-WebConfigurationProperty Filter! | Name! AtElement PSPath Location
Add-WebConfiguration Filter! | Value PSPath Location AtIndex
Set-WebConfiguration Filter! | Value PSPath Location Metadata
Clear-WebConfiguration Filter! | PSPath Location
Install-WebApplicationProxy | FederationServiceName! CertificateThumbprint! FederationServiceTrustCredential! TlsClientPort
Add-WebApplicationProxyApplication Name! | BackendServerUrl! ExternalUrl! ExternalCertificateThumbprint ExternalPreauthentication ADFSRelyingPartyName DisableTranslateUrlInRequestHeaders BackendServerAuthenticationSPN EnableHTTPRedirect? UseOAuthAuthentication?
Set-WebApplicationProxyConfiguration | ADFSUrl
# 원격 액세스·VPN·NPS
Install-RemoteAccess | VpnType DAInstallType PrerequisitesPolicy? ConnectToAddress InternalInterface InternetInterface ClientGpoName ServerGpoName DeployNat? NlsUrl NlsCertificate IPAddressRange IPv6Prefix RadiusServer SharedSecret MsgAuthenticator EntryPointName Legacy? CapacityKbps IPsecRootCertificate
Set-RemoteAccess | SslCertificate ConnectToAddress InternetInterface InternalInterface UseHttp UserAuthentication
Get-RemoteAccess
Add-VpnS2SInterface Name! Destination! | Protocol! AuthenticationMethod SharedSecret IPv4Subnet IPv6Subnet Persistent? AutoConnectEnabled NumberOfTries RetryInterval UserName Password Domain Certificate EncryptionType CustomPolicy? EncryptionMethod IntegrityCheckMethod DHGroup PfsGroup CipherTransformConstants AuthenticationTransformConstants SALifeTimeSeconds ResponderAuthenticationMethod LocalVpnTrafficSelector RemoteVpnTrafficSelector AdminStatus SourceIpAddress GreTunnel? GreKey
Set-VpnS2SInterface Name! Destination | Protocol AuthenticationMethod SharedSecret IPv4Subnet Persistent
Connect-VpnS2SInterface Name!^
Get-VpnS2SInterface Name
Set-VpnAuthProtocol | UserAuthProtocolAccepted TunnelAuthProtocolsAdvertised RootCertificateNameToAccept CertificateAdvertised SharedSecret CertificateEKUsToAccept MachineAuthProtocolAccepted MachineCertificateEKUsToAccept
Set-VpnIPAddressAssignment | IPAssignmentMethod IPAddressRange IPv6Prefix IPAddressAssignmentMethod
Set-VpnServerConfiguration | TunnelType CustomPolicy? EncryptionMethod IntegrityCheckMethod DHGroup PfsGroup CipherTransformConstants AuthenticationTransformConstants IdleDisconnectSeconds SALifeTimeSeconds
Add-VpnConnection Name! ServerAddress! TunnelType | AuthenticationMethod EncryptionLevel L2tpPsk AllUserConnection? SplitTunneling? RememberCredential? UseWinlogonCredential? DnsSuffix EapConfigXmlStream MachineCertificateEKUFilter IdleDisconnectSeconds
Set-VpnConnection Name! | ServerAddress TunnelType SplitTunneling AuthenticationMethod EncryptionLevel DnsSuffix RememberCredential UseWinlogonCredential AllUserConnection?
Get-VpnConnection Name | AllUserConnection?
Add-VpnConnectionRoute ConnectionName! DestinationPrefix! RouteMetric | AllUserConnection?
Add-VpnConnectionTriggerDnsConfiguration ConnectionName! DnsSuffix! DnsIPAddress | DnsSuffixSearchList
Add-VpnConnectionTriggerApplication ConnectionName! ApplicationID!
Add-VpnConnectionTriggerTrustedNetwork ConnectionName! DnsSuffix!
Set-VpnConnectionIPsecConfiguration ConnectionName! | AuthenticationTransformConstants CipherTransformConstants DHGroup EncryptionMethod IntegrityCheckMethod PfsGroup
Add-DAClient | SecurityGroupNameList GpoName DomainName EntrypointName DownlevelSecurityGroupNameList
Set-DAClient | OnlyRemoteComputers DownlevelComputers ForceTunnel
Set-DAClientExperienceConfiguration | PolicyStore FriendlyName SupportEmail PreferLocalNamesAllowed CorporateResources ManualEntryPointSelectionAllowed PreferLocalNamesAllowed
Enable-DAMultiSite | Name EntryPointName GslbFqdn ManualEntryPointSelectionAllowed
Add-DAEntryPoint | Name RemoteAccessServer ConnectToAddress ClientIPv6Prefix IPv6Prefix InternalInterface InternetInterface
New-NpsRadiusClient Name! Address! | SharedSecret AuthAttributeRequired VendorName Disabled
Register-NpsServer
Export-NpsConfiguration Path!
Import-NpsConfiguration Path!
# AD FS
Install-AdfsFarm | CertificateThumbprint! FederationServiceName! FederationServiceDisplayName GroupServiceAccountIdentifier ServiceAccountCredential SigningCertificateThumbprint DecryptionCertificateThumbprint OverwriteConfiguration? SQLConnectionString
Add-AdfsFarmNode | PrimaryComputerName CertificateThumbprint GroupServiceAccountIdentifier ServiceAccountCredential OverwriteConfiguration?
Add-AdfsRelyingPartyTrust | Name! Identifier MetadataUrl WSFedEndpoint SamlEndpoint IssuanceAuthorizationRules IssuanceTransformRules AccessControlPolicyName EnableJWT TokenLifetime AutoUpdateEnabled MonitoringEnabled
Add-AdfsNonClaimsAwareRelyingPartyTrust | Name! Identifier! IssuanceAuthorizationRules AdditionalAuthenticationRules AccessControlPolicyName AlwaysRequireAuthentication?
Set-AdfsProperties | EnableIdPInitiatedSignonPage AutoCertificateRollover ExtendedProtectionTokenCheck
Set-AdfsGlobalAuthenticationPolicy | PrimaryIntranetAuthenticationProvider PrimaryExtranetAuthenticationProvider AdditionalAuthenticationProvider DeviceAuthenticationEnabled WindowsIntegratedFallbackEnabled
Grant-AdfsApplicationPermission | ClientRoleIdentifier! ServerRoleIdentifier! ScopeNames AllowAllRegisteredClients?
Add-AdfsClient ClientId! Name! RedirectUri | Description
# Hyper-V·클러스터
New-VM Name | MemoryStartupBytes Generation NewVHDPath NewVHDSizeBytes VHDPath NoVHD? SwitchName Path BootDevice
Set-VM Name!^ | ProcessorCount DynamicMemory? StaticMemory? MemoryStartupBytes MemoryMinimumBytes MemoryMaximumBytes AutomaticStartAction AutomaticStopAction CheckpointType
Get-VM Name
Start-VM Name!^
Stop-VM Name!^ | TurnOff?
New-VHD Path! SizeBytes | Dynamic? Fixed? Differencing? ParentPath BlockSizeBytes
New-VMSwitch Name! | SwitchType NetAdapterName AllowManagementOS EnableEmbeddedTeaming Notes
Get-VMSwitch Name
Add-VMHardDiskDrive VMName!^ ControllerType ControllerNumber ControllerLocation Path | DiskNumber ShareVirtualDisk? SupportPersistentReservations?
Add-VMDvdDrive VMName!^ | Path ControllerNumber ControllerLocation
Get-VMDvdDrive VMName^
Add-VMNetworkAdapter VMName^ | SwitchName Name ManagementOS? StaticMacAddress
Get-VMNetworkAdapter VMName^ | Name ManagementOS? All?
Set-VMNetworkAdapter VMName^ | Name MacAddressSpoofing DhcpGuard StaticMacAddress AllowTeaming DeviceNaming
Set-VMNetworkAdapterVlan VMName^ | Access? Trunk? VlanId AllowedVlanIdList NativeVlanId VMNetworkAdapterName
Connect-VMNetworkAdapter VMName!^ | SwitchName Name
Set-VMProcessor VMName!^ | Count ExposeVirtualizationExtensions CompatibilityForMigrationEnabled
Set-VMMemory VMName!^ | DynamicMemoryEnabled MinimumBytes StartupBytes MaximumBytes
Set-VMFirmware VMName!^ | FirstBootDevice BootOrder EnableSecureBoot SecureBootTemplate
Set-VMKeyProtector VMName!^ | NewLocalKeyProtector? KeyProtector
Enable-VMTPM VMName!^
Enable-VMMigration
Set-VMHost | VirtualMachinePath VirtualHardDiskPath EnableEnhancedSessionMode VirtualMachineMigrationAuthenticationType UseAnyNetworkForMigration
Enable-VMReplication VMName!^ ReplicaServerName! ReplicaServerPort! AuthenticationType! | ReplicationFrequencySec
Set-VMReplicationServer ReplicationEnabled | AllowedAuthenticationType ReplicationAllowedFromAnyServer DefaultStorageLocation
Checkpoint-VM Name!^ SnapshotName
Test-Cluster Node | Include Ignore
New-Cluster Name! | Node StaticAddress NoStorage? IgnoreNetwork AdministrativeAccessPoint ManagementPointNetworkType
Get-Cluster Name
Add-ClusterNode Name!^ | NoStorage? Cluster
Set-ClusterQuorum | NodeMajority? NodeAndDiskMajority NodeAndFileShareMajority DiskWitness FileShareWitness NoWitness? CloudWitness? AccountName AccessKey Cluster
Get-ClusterAvailableDisk | Cluster
Add-ClusterDisk InputObject!^ | Cluster
Add-ClusterSharedVolume Name^ | Cluster
Add-ClusterVirtualMachineRole VMName | Name VMId Cluster
Add-ClusterFileServerRole | Name Storage StaticAddress Cluster
Add-ClusterScaleOutFileServerRole Name | Cluster
Add-ClusterGenericServiceRole | ServiceName! Name Storage StaticAddress CheckpointKey Cluster
Add-ClusterIscsiTargetServerRole | Name Storage StaticAddress IgnoreNetwork Cluster
Get-ClusterGroup Name | Cluster
Get-ClusterResource Name | Cluster
Get-ClusterParameter Name | Cluster
Set-ClusterParameter Name Value | Multiple Cluster
Set-ClusterOwnerNode Owners | Group Resource Cluster
Move-ClusterGroup Name!^ Node | Cluster
Enable-ClusterStorageSpacesDirect | CacheState PoolFriendlyName Autoconfig SkipEligibilityChecks?
New-NlbCluster InterfaceName! ClusterPrimaryIP! | ClusterName OperationMode SubnetMask HostName DedicatedIP
Add-NlbClusterNode | NewNodeName! NewNodeInterface! InterfaceName
Get-NlbCluster HostName
Get-NlbClusterPortRule Port | InterfaceName NodeName
Remove-NlbClusterPortRule Port | InterfaceName NodeName InputObject^
Add-NlbClusterPortRule StartPort! EndPort! | Protocol Mode Affinity Timeout IP InterfaceName
# WDS·RDS·기타
Import-WdsBootImage | Path! NewImageName NewDescription NewFileName Multicast? DisplayOrder
Import-WdsInstallImage | Path! ImageGroup ImageName NewImageName UnattendFile NewFileName Multicast?
New-WdsInstallImageGroup Name!
Get-WdsInstallImage | ImageGroup ImageName
Set-WdsInstallImage | ImageName! ImageGroup UserFilter UnattendFile NewImageName
New-WdsClient | DeviceName! DeviceID! Group User JoinDomain JoinRights WdsClientUnattend
Get-WindowsImage | ImagePath! Index Name
New-RDSessionDeployment ConnectionBroker! WebAccessServer! SessionHost!
New-RDVirtualDesktopDeployment ConnectionBroker! WebAccessServer! VirtualizationHost! | CreateVirtualSwitch?
New-RDSessionCollection CollectionName! SessionHost! ConnectionBroker! | CollectionDescription PooledUnmanaged? PersonalUnmanaged?
New-RDVirtualDesktopCollection CollectionName! | PooledManaged? PersonalManaged? PooledUnmanaged? VirtualDesktopTemplateName VirtualDesktopTemplateHostServer VirtualDesktopAllocation StorageType CentralStoragePath VirtualDesktopNamePrefix UserGroups ConnectionBroker Domain OU CustomSysprepUnattendFilePath LocalStoragePath
New-RDRemoteApp CollectionName! | Alias DisplayName! FilePath! ShowInWebAccess UserGroups CommandLineSetting RequiredCommandLine FolderName ConnectionBroker FileVirtualPath IconPath
Set-RDSessionCollectionConfiguration CollectionName! | UserGroup IdleSessionLimitMin DisconnectedSessionLimitMin ClientDeviceRedirectionOptions ConnectionBroker SecurityLayer EncryptionLevel MaxRedirectedMonitors
Set-RDCertificate Role! ImportPath | Password ConnectionBroker Thumbprint
Set-RDLicenseConfiguration | Mode! LicenseServer ConnectionBroker
Set-RDWorkspace Name! ConnectionBroker
Add-RDServer Server! Role! ConnectionBroker | GatewayExternalFqdn
Get-RDServer ConnectionBroker
Set-RDDeploymentGatewayConfiguration | GatewayMode GatewayExternalFqdn LogonMethod UseCachedCredentials BypassLocal ConnectionBroker
New-LocalUser Name!^ | Password FullName Description PasswordNeverExpires? AccountNeverExpires? NoPassword? UserMayNotChangePassword?
Set-LocalUser Name!^ | Password FullName Description PasswordNeverExpires
Enable-LocalUser Name!^
Disable-LocalUser Name!^
Remove-LocalUser Name!^
Get-LocalUser Name^
New-LocalGroup Name!^ | Description
Add-LocalGroupMember Group!^ Member!
Get-LocalGroup Name
Get-LocalGroupMember Group!^
Enable-WindowsOptionalFeature | FeatureName! Online? All? NoRestart? Path
Add-WindowsCapability | Name! Online? Source
Set-MpPreference | DisableRealtimeMonitoring ExclusionPath
Install-Module Name!^ | Scope AllowClobber?
# 파일·항목
Get-ChildItem Path^ Filter | Recurse? File? Directory? Include Exclude Name? Depth Hidden?
Set-Location Path^
Get-Location
Push-Location Path^
Pop-Location
New-Item Path! | Name ItemType Value^ Target
Remove-Item Path!^ | Recurse? Include Exclude Filter
Copy-Item Path!^ Destination | Recurse? ToSession FromSession Container? Filter
Move-Item Path!^ Destination
Rename-Item Path!^ NewName!
Get-Item Path!^
Test-Path Path!^ | PathType
Get-Content Path!^ | Raw? Tail TotalCount Encoding
Set-Content Path! Value^ | Encoding NoNewline?
Add-Content Path! Value^ | Encoding NoNewline?
Clear-Content Path!
Out-File FilePath! Encoding | Append? InputObject^ Width NoNewline?
New-ItemProperty Path! | Name! Value PropertyType Type
Set-ItemProperty Path!^ Name Value | Type
Get-ItemProperty Path!^ Name
Remove-ItemProperty Path! Name!
Get-Acl Path^
Set-Acl Path! AclObject^
Expand-Archive Path!^ DestinationPath
Compress-Archive Path!^ DestinationPath
Import-Csv Path!^ Delimiter | Encoding Header
Export-Csv Path! | NoTypeInformation? Encoding Append? InputObject^ Delimiter
Invoke-WebRequest Uri! | OutFile UseBasicParsing? Method
# 객체·출력
Where-Object Property Value | FilterScript EQ NE Like NotLike Match NotMatch Contains In GT LT GE LE
ForEach-Object Process | Begin End MemberName
Select-Object Property | First Last Skip Unique? ExpandProperty ExcludeProperty
Sort-Object Property | Descending? Unique?
Group-Object Property
Measure-Object Property | Sum? Average? Maximum? Minimum? Line?
Format-Table Property | AutoSize? Wrap? HideTableHeaders? GroupBy
Format-List Property
Out-Null
Out-String
Out-Host
Write-Output InputObject^
Write-Host Object^ | ForegroundColor NoNewline? BackgroundColor
Read-Host Prompt | AsSecureString?
ConvertTo-SecureString String!^ | AsPlainText? Key
ConvertFrom-SecureString SecureString!^
Get-Credential Credential | UserName Message
New-Object TypeName! ArgumentList | Property ComObject
Get-Date Date | Format
Start-Sleep Seconds^ | Milliseconds
Import-Module Name!^ | DisableNameChecking?
Get-Module Name | ListAvailable?
Get-Command Name^ | Module Noun Verb
Get-Help Name | Full? Examples? Detailed? Online?
Update-Help
Get-Member Name
Get-Alias Name
Get-History
Clear-Host
Get-Variable Name
Set-Variable Name! Value^
Remove-Variable Name!
New-TimeSpan Start End | Days Hours Minutes Seconds
Get-Random InputObject^ | Minimum Maximum Count
Join-Path Path!^ ChildPath!
Split-Path Path!^ | Parent? Leaf?
Get-CimInstance ClassName! | Filter
Get-WmiObject Class! | Filter
Get-PSDrive Name
`;
