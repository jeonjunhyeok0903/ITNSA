/** 자유 연습: 채점 없이 장비만 켜 놓고 쓰기 */
import { useMemo, useState } from "react";
import Terminal from "@/cm/core/ui/Terminal";
import type { TrackInfo } from "@/cm/modules";
import SimTools from "../SimTools";
import { go } from "../store";

export default function FreePage({ info, device }: { info: TrackInfo; device?: string }) {
  const current = info.devices.find((d) => d.id === device)?.id ?? info.devices[0].id;
  const [run, setRun] = useState(0);
  const sim = useMemo(
    () => info.make({ id: "free", track: info.id, title: "", category: "", description: "", device: current }),
    // run이 바뀌면 새 장비로 다시 시작
    [info, current, run],
  );
  const [, refresh] = useState(0);
  return (
    <div className="flex h-full flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <a className="btn btn-ghost btn-sm" href={`#/track/${info.id}`}>
          ← {info.label}
        </a>
        <h1 className="mr-auto font-bold">자유 연습</h1>
        {info.devices.length > 1 && (
          <select className="input !w-auto !py-1.5" aria-label="장비" value={current} onChange={(e) => go("free", info.id, e.target.value)}>
            {info.devices.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </select>
        )}
        <SimTools sim={sim} onChange={() => refresh((n) => n + 1)} />
        <button className="btn btn-sm" onClick={() => setRun((n) => n + 1)}>
          장비 초기화
        </button>
      </div>
      <Terminal sim={sim} className="min-h-0 flex-1 rounded-xl" onChange={() => refresh((n) => n + 1)} />
    </div>
  );
}
