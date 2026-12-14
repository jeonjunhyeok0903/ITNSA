/** 장비별 추가 버튼 (Linux의 가상 디스크 추가 등) */
import { useState } from "react";
import type { Simulator } from "@/cm/core/types";
import Icon from "./Icon";

interface WithDisks extends Simulator {
  addDisk(size: string): string;
}
const hasDisks = (s: Simulator): s is WithDisks => "addDisk" in s;

export default function SimTools({ sim, onChange, onMessage }: { sim: Simulator; onChange: () => void; onMessage?: (text: string) => void }) {
  const [size, setSize] = useState("10G");
  const [added, setAdded] = useState("");
  if (!hasDisks(sim)) return null;
  return (
    <div className="flex items-center gap-1.5">
      {added && <span className="text-xs text-good">{added} 추가됨</span>}
      <select className="input !w-auto !px-2 !py-1 !text-[13px]" aria-label="디스크 크기" value={size} onChange={(e) => setSize(e.target.value)}>
        {["1G", "5G", "10G", "20G", "50G"].map((s) => (
          <option key={s}>{s}</option>
        ))}
      </select>
      <button
        className="btn btn-sm"
        onClick={() => {
          const name = sim.addDisk(size);
          setAdded(`/dev/${name}`);
          onMessage?.(`가상 디스크 /dev/${name} (${size}) 를 연결했습니다. lsblk로 확인하세요.`);
          onChange();
        }}
      >
        <Icon name="disk" size={15} /> 디스크 추가
      </button>
    </div>
  );
}
