/** 장비 종류(플랫폼·모델)별 인터페이스와 기본값 */

export type Platform = "cml" | "pt";
export type Kind = "router" | "l2switch" | "l3switch";

export interface Profile {
  platform: Platform;
  kind: Kind;
  model: string;
  version: string;
  image: string;
  hostname: string;
  physical: string[];
  /** 트렁크로 바꾸기 전에 encapsulation 지정이 필요한 스위치 */
  needsEncap: boolean;
  /** 새로 만든 VLAN 인터페이스가 shutdown 상태인지 */
  sviShutdown: boolean;
}

const range = (prefix: string, from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => prefix + (from + i));

const MODELS: Record<string, Omit<Profile, "platform">> = {
  // CML
  iosv: {
    kind: "router", model: "IOSv", version: "15.9(3)M6", image: "VIOS-ADVENTERPRISEK9-M", hostname: "Router",
    physical: range("GigabitEthernet0/", 0, 7), needsEncap: false, sviShutdown: false,
  },
  iosvl2: {
    kind: "l3switch", model: "IOSvL2", version: "15.2(20200924:215240)", image: "VIOS_L2-ADVENTERPRISEK9-M", hostname: "Switch",
    physical: [0, 1, 2, 3].flatMap((s) => range(`GigabitEthernet${s}/`, 0, 3)), needsEncap: true, sviShutdown: true,
  },
  // Packet Tracer
  "2911": {
    kind: "router", model: "CISCO2911/K9", version: "15.1(4)M4", image: "C2900-UNIVERSALK9-M", hostname: "Router",
    physical: [...range("GigabitEthernet0/", 0, 2), "Serial0/0/0", "Serial0/0/1", "Serial0/1/0", "Serial0/1/1"], needsEncap: false, sviShutdown: false,
  },
  "4321": {
    kind: "router", model: "ISR4321/K9", version: "15.5(3)S5", image: "X86_64_LINUX_IOSD-UNIVERSALK9-M", hostname: "Router",
    physical: [...range("GigabitEthernet0/0/", 0, 1), "Serial0/1/0", "Serial0/1/1"], needsEncap: false, sviShutdown: false,
  },
  "2960": {
    kind: "l2switch", model: "WS-C2960-24TT-L", version: "15.0(2)SE4", image: "C2960-LANBASEK9-M", hostname: "Switch",
    physical: [...range("FastEthernet0/", 1, 24), ...range("GigabitEthernet0/", 1, 2)], needsEncap: false, sviShutdown: false,
  },
  "3560": {
    kind: "l3switch", model: "WS-C3560-24PS", version: "12.2(37)SE1", image: "C3560-ADVIPSERVICESK9-M", hostname: "Switch",
    physical: [...range("FastEthernet0/", 1, 24), ...range("GigabitEthernet0/", 1, 2)], needsEncap: true, sviShutdown: false,
  },
  "3650": {
    kind: "l3switch", model: "WS-C3650-24PS", version: "16.3.2", image: "CAT3K_CAA-UNIVERSALK9-M", hostname: "Switch",
    physical: [...range("GigabitEthernet1/0/", 1, 24), ...range("GigabitEthernet1/1/", 1, 4)], needsEncap: false, sviShutdown: false,
  },
};

const ALIAS: Record<Platform, Record<string, string>> = {
  cml: { router: "iosv", switch: "iosvl2", l3switch: "iosvl2" },
  pt: { router: "2911", switch: "2960", l3switch: "3560" },
};

/** 화면에서 고를 수 있는 장비 (자유 연습) */
export const DEVICES: Record<Platform, { id: string; label: string }[]> = {
  cml: [
    { id: "router", label: "라우터 (IOSv)" },
    { id: "switch", label: "스위치 (IOSvL2)" },
  ],
  pt: [
    { id: "router", label: "라우터 (2911)" },
    { id: "4321", label: "라우터 (4321)" },
    { id: "switch", label: "스위치 (2960)" },
    { id: "l3switch", label: "L3 스위치 (3560)" },
    { id: "3650", label: "L3 스위치 (3650)" },
  ],
};

export function getProfile(platform: Platform, device = "router", extra: string[] = []): Profile {
  const name = device.toLowerCase();
  const id = ALIAS[platform][name] ?? name;
  const m = MODELS[id] ?? MODELS[ALIAS[platform].router];
  return { platform, ...m, physical: [...m.physical, ...extra.filter((i) => !m.physical.includes(i))] };
}
