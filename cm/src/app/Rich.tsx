/** 문제 설명용 아주 작은 마크다운: 문단, - 목록, | 표 |, `코드`, **굵게** */
import { Fragment, type ReactNode } from "react";

function inline(text: string): ReactNode[] {
  return text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g).map((t, i) => {
    if (t.length > 2 && t.startsWith("`") && t.endsWith("`")) return <code key={i}>{t.slice(1, -1)}</code>;
    if (t.length > 4 && t.startsWith("**") && t.endsWith("**")) return <strong key={i}>{t.slice(2, -2)}</strong>;
    return <Fragment key={i}>{t}</Fragment>;
  });
}
const cells = (row: string) => row.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());

export default function Rich({ text, className = "" }: { text: string; className?: string }) {
  const out: ReactNode[] = [];
  const lines = text.replace(/\r/g, "").split("\n");
  for (let i = 0; i < lines.length; ) {
    const start = i;
    const take = (re: RegExp) => {
      while (i < lines.length && re.test(lines[i])) i++;
      return lines.slice(start, i);
    };
    if (!lines[i].trim()) i++;
    else if (/^\s*[-*] /.test(lines[i])) out.push(<ul key={start}>{take(/^\s*[-*] /).map((l, j) => <li key={j}>{inline(l.replace(/^\s*[-*] /, ""))}</li>)}</ul>);
    else if (/^\s*\|/.test(lines[i])) {
      const rows = take(/^\s*\|/).filter((l) => !/^[\s|:-]+$/.test(l)).map(cells);
      out.push(
        <table key={start}>
          <thead>
            <tr>{rows[0]?.map((c, j) => <th key={j}>{inline(c)}</th>)}</tr>
          </thead>
          <tbody>
            {rows.slice(1).map((r, j) => (
              <tr key={j}>{r.map((c, k) => <td key={k}>{inline(c)}</td>)}</tr>
            ))}
          </tbody>
        </table>,
      );
    } else {
      const para = take(/^(?!\s*[-*] |\s*\||\s*$).+/);
      if (!para.length) i++;
      out.push(<p key={start}>{para.map((l, j) => <Fragment key={j}>{j > 0 && <br />}{inline(l)}</Fragment>)}</p>);
    }
  }
  return <div className={`rich ${className}`}>{out}</div>;
}
