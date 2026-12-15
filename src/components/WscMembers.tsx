"use client";
import { useCallback, useEffect, useState } from "react";
import type { WscMember, WscMembersView } from "@/app/api/wsc/members/route";
import { api } from "@/lib/api";

const URL = "/api/wsc/members";

/** 설정 → WSC 멤버 (관리자에게만 보임): 친구의 사용자 코드를 넣으면 다시 배포하지 않아도 바로 WSC를 쓸 수 있다 */
export default function WscMembers() {
  const [view, setView] = useState<WscMembersView | null>(null);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const failed = (err: unknown) => setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
  const load = useCallback(() => api<WscMembersView>(URL).then(setView), []);
  useEffect(() => {
    load().catch(failed);
  }, [load]);

  async function run(work: () => Promise<unknown>, done: string) {
    setBusy(true);
    setMsg(null);
    try {
      await work();
      setMsg({ ok: true, text: done });
      await load();
      return true;
    } catch (err) {
      failed(err);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const who = name.trim();
    const ok = await run(
      () => api(URL, { method: "POST", body: { code, name } }),
      `${who} 님을 추가했어요. 친구가 ITNSA를 새로고침하면 WSC 메뉴가 보여요.`,
    );
    if (ok) {
      setCode("");
      setName("");
    }
  }

  function remove(m: WscMember) {
    if (!confirm(`${m.name} 님을 WSC 멤버에서 뺄까요? 바로 WSC를 쓸 수 없게 돼요. (학습 기록은 그대로 남아요)`)) return;
    void run(() => api(URL, { method: "DELETE", body: { code: m.code } }), `${m.name} 님을 뺐어요.`);
  }

  return (
    <section className="card flex flex-col gap-4 p-5">
      <div>
        <h2 className="text-base font-bold">WSC 멤버</h2>
        <p className="mt-1 text-sm leading-relaxed text-muted">
          여기에 추가한 사람은 바로 WSC 메뉴를 쓸 수 있어요. 코드는 친구의 <b className="text-ink">설정 → 내 사용자 코드</b>에 있어요. 다른 사람이 친구 이메일로
          가입했을 수도 있으니 꼭 본인에게 직접 받으세요.
        </p>
      </div>

      {view?.state === "no-table" && (
        <p className="rounded-lg bg-warn-soft px-3 py-2 text-xs leading-relaxed text-warn">
          멤버 목록을 아직 안 만들었어요. Supabase SQL Editor에서 <b>supabase/wsc-members.sql</b>을 한 번 실행해 주세요. (DEPLOY.md 6번)
        </p>
      )}
      {view?.state === "not-admin" && (
        <p className="rounded-lg bg-warn-soft px-3 py-2 text-xs leading-relaxed text-warn">
          데이터베이스에는 관리자로 등록돼 있지 않아서 멤버를 바꿀 수 없어요. <b>supabase/wsc-members.sql</b>에 내 사용자 코드를 넣고 다시 실행해 주세요.
        </p>
      )}

      {view?.state === "ready" && (
        <>
          <form onSubmit={add} className="flex flex-col gap-2 sm:flex-row">
            <input
              className="input min-w-0 font-mono text-[13px] sm:flex-[2]"
              aria-label="친구의 사용자 코드"
              placeholder="친구의 사용자 코드"
              autoComplete="off"
              spellCheck={false}
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
            <input
              className="input min-w-0 sm:flex-1"
              aria-label="이름"
              placeholder="이름"
              autoComplete="off"
              maxLength={30}
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <button className="btn btn-primary shrink-0" disabled={busy}>
              추가
            </button>
          </form>

          {view.members.length === 0 ? (
            <p className="text-sm text-muted">아직 추가한 사람이 없어요.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-line">
              {view.members.map((m) => (
                <li key={m.code} className="flex items-center gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{m.name}</p>
                    <p className="truncate text-xs text-muted" title={m.code}>
                      {new Date(m.addedAt).toLocaleDateString("ko-KR")} 추가 · <span className="font-mono">{m.code}</span>
                    </p>
                    {!m.active && <p className="text-xs text-warn">추가한 관리자가 빠져서 지금은 못 써요. 삭제한 뒤 다시 추가해 주세요.</p>}
                  </div>
                  <button type="button" className="btn btn-sm shrink-0" aria-label={`${m.name} 삭제`} disabled={busy} onClick={() => remove(m)}>
                    삭제
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {!view && !msg && <p className="text-sm text-muted">불러오는 중…</p>}
      {msg && (
        <p role="status" className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? "bg-good-soft text-good" : "bg-bad-soft text-bad"}`}>
          {msg.text}
        </p>
      )}
    </section>
  );
}
