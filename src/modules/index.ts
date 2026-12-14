/** 트랙 등록부. 새 과제 종류를 넣으려면 여기에 한 줄을 더하면 된다 */
import type { SimFactory } from "@/core/engine";
import type { ProblemFile } from "@/core/problems";
import type { Problem, Track } from "@/core/types";
import cml from "@/data/cisco-cml.json";
import pt from "@/data/cisco-pt.json";
import linux from "@/data/linux.json";
import mock from "@/data/mock.json";
import windows from "@/data/windows.json";
import { createCisco, DEVICES } from "./cisco";
import { createLinux, LINUX_DEVICES } from "./linux";
import { createWindows, WINDOWS_DEVICES } from "./windows";

export interface TrackInfo {
  id: Track;
  label: string;
  /** 몇 과제인지 */
  exam: string;
  icon: "router" | "switch" | "terminal" | "window";
  summary: string;
  /** 자유 연습에서 고를 장비 */
  devices: { id: string; label: string }[];
  make: SimFactory;
  samples: Problem[];
}

const list = (file: unknown) => (file as ProblemFile).problems;
/** 샘플 파일 + 같은 트랙의 모의 과제 */
const samples = (file: unknown) => [...list(file), ...list(mock).filter((m) => m.track === list(file)[0]?.track)];

export const TRACK_LIST: TrackInfo[] = [
  { id: "cisco-cml", label: "Cisco CML", exam: "3과제", icon: "router", summary: "IOSv · IOSvL2 명령어", devices: DEVICES.cml, make: createCisco, samples: samples(cml) },
  { id: "cisco-pt", label: "Cisco PT", exam: "4과제", icon: "switch", summary: "Packet Tracer 명령어", devices: DEVICES.pt, make: createCisco, samples: samples(pt) },
  { id: "linux", label: "Linux", exam: "1과제", icon: "terminal", summary: "Debian 13 셸 · 설정 파일", devices: LINUX_DEVICES, make: createLinux, samples: samples(linux) },
  { id: "windows", label: "Windows", exam: "2과제", icon: "window", summary: "Server 2025 PowerShell · GUI 순서", devices: WINDOWS_DEVICES, make: createWindows, samples: samples(windows) },
];

export const trackInfo = (id: string) => TRACK_LIST.find((t) => t.id === id);
export const makeSim: SimFactory = (p) => trackInfo(p.track)!.make(p);
export const BUILTIN = TRACK_LIST.flatMap((t) => t.samples);
