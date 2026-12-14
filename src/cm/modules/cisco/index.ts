import type { Problem } from "@/cm/core/types";
import { IosDevice } from "./device";

export { IosDevice } from "./device";
export { DEVICES } from "./profile";

const PHYSICAL: [RegExp, string][] = [
  [/^gi?g?a?b?i?t?e?t?h?e?r?n?e?t?$/i, "GigabitEthernet"],
  [/^fa?s?t?e?t?h?e?r?n?e?t?$/i, "FastEthernet"],
  [/^se?r?i?a?l?$/i, "Serial"],
];

/** 정답·준비 설정에 나오는 물리 인터페이스. 모델에 없는 포트(모듈, 다른 기종)도 문제를 풀 수 있게 장비에 추가한다 */
export function usedInterfaces(p: Pick<Problem, "setup" | "answer">): string[] {
  const out = new Set<string>();
  for (const step of [...(p.setup ?? []), ...(p.answer ?? [])]) {
    if (typeof step !== "string") continue;
    for (const line of step.split("\n")) {
      const m = line.match(/(?:^\s*int\w*\s+(?:ran?g?e?\s+)?|\b(?:interface|source|unnumbered|passive-interface|source-interface)\s+)([a-z]+ ?\d.*)$/i);
      if (!m) continue;
      for (const part of m[1].replace(/\s*([-,])\s*/g, "$1").replace(/^([a-z]+) (\d)/i, "$1$2").split(/[, ]/)) {
        const r = part.match(/^([a-z]+)([\d/]*?)(\d+)(?:\.\d+)?(?:-(?:[a-z]+)?(?:[\d/]*\/)?(\d+))?$/i);
        const type = r && PHYSICAL.find(([re]) => re.test(r[1]))?.[1];
        if (!r || !type) continue;
        for (let n = +r[3]; n <= Math.min(+(r[4] ?? r[3]), +r[3] + 64); n++) out.add(type + r[2] + n);
      }
    }
  }
  return [...out];
}

export const createCisco = (p: Pick<Problem, "track" | "device" | "env" | "setup" | "answer">) =>
  new IosDevice(p.track === "cisco-pt" ? "pt" : "cml", p.device, {
    hostname: p.env?.hostname,
    interfaces: [...(p.env?.interfaces ?? []), ...usedInterfaces(p)],
  });
