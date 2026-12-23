/** 카드 글에 섞인 `코드`와 **굵게**만 보이는 대로 바꾼다 (줄바꿈·명령은 그대로) */
export default function Inline({ text }: { text: string }) {
  const parts = text.replace(/^```\w*[ \t]*\n?/gm, "").split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/g);
  return (
    <>
      {parts.map((p, i) => {
        if (p.length > 2 && p.startsWith("`") && p.endsWith("`"))
          return (
            <code key={i} className="rounded bg-surface-2 px-1 font-mono text-[0.92em]">
              {p.slice(1, -1)}
            </code>
          );
        if (p.length > 4 && p.startsWith("**") && p.endsWith("**")) return <strong key={i}>{p.slice(2, -2)}</strong>;
        return p;
      })}
    </>
  );
}
