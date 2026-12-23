"use client";
import { useEffect, useRef, useState } from "react";

/**
 * 말로 답하기 (퀴즈 서술형 답안).
 * - 기본: 녹음 → 16kHz WAV로 바꿔서 서버(Gemini)가 문제·주제를 참고해 받아쓰기 → 용어까지 정확
 *   (휴대폰 크롬·사파리·삼성 인터넷 모두 같은 방식이라 기기마다 인식 품질이 비슷함)
 * - Gemini 키가 없으면: 브라우저 음성 인식(Web Speech)으로 바로 받아쓰기
 */
const MAX_SEC = 120;

type SR = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};
function speechRecognition(): (new () => SR) | null {
  const w = window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** 녹음 파일(webm/mp4)을 16kHz 모노 WAV로 — 2분이어도 4MB 이하, Gemini가 확실히 읽는 형식 */
async function toWav16k(blob: Blob): Promise<Blob> {
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ac = new AC();
  const decoded = await ac.decodeAudioData(await blob.arrayBuffer());
  await ac.close().catch(() => {});
  const rate = 16000;
  const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * rate)), rate);
  const src = off.createBufferSource();
  src.buffer = decoded;
  src.connect(off.destination);
  src.start();
  const pcm = (await off.startRendering()).getChannelData(0);
  const buf = new ArrayBuffer(44 + pcm.length * 2);
  const v = new DataView(buf);
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, 36 + pcm.length * 2, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, "data");
  v.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 0x7fff, true);
  return new Blob([buf], { type: "audio/wav" });
}

export default function VoiceAnswer({ topic, question, onText }: { topic: string; question: string; onText: (text: string) => void }) {
  const [state, setState] = useState<"idle" | "recording" | "transcribing">("idle");
  const [useBrowser, setUseBrowser] = useState(false);
  const [sec, setSec] = useState(0);
  const [level, setLevel] = useState(0);
  const [live, setLive] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const stopRef = useRef<() => void>(() => {});
  // 받아쓰기는 몇 초 뒤에 돌아온다 — 녹음을 시작할 때의 onText를 쓰면 그사이 입력한 답이 되돌아간다
  const onTextRef = useRef(onText);
  onTextRef.current = onText;
  const startingRef = useRef(false); // 마이크 허용을 기다리는 동안 두 번 눌러도 녹음은 하나만
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      stopRef.current();
    };
  }, []);

  async function startRecording() {
    setMsg(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") return startBrowser();
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch {
      setMsg({ ok: false, text: "마이크를 쓸 수 없어요. 주소창 왼쪽의 자물쇠(사이트 설정)에서 마이크를 허용해 주세요." });
      return;
    }
    if (!aliveRef.current) return stream.getTracks().forEach((t) => t.stop());
    const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"].find((t) => MediaRecorder.isTypeSupported(t));
    const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);

    // 소리 크기 표시 (말하고 있는지 눈으로 확인)
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ac = new AC();
    const an = ac.createAnalyser();
    an.fftSize = 512;
    ac.createMediaStreamSource(stream).connect(an);
    const data = new Uint8Array(an.fftSize);
    let raf = 0;
    const tick = () => {
      an.getByteTimeDomainData(data);
      let peak = 0;
      for (const d of data) peak = Math.max(peak, Math.abs(d - 128));
      setLevel(Math.min(1, peak / 60));
      raf = requestAnimationFrame(tick);
    };
    tick();

    const started = Date.now();
    const timer = setInterval(() => {
      const s = Math.floor((Date.now() - started) / 1000);
      setSec(s);
      if (s >= MAX_SEC) stop();
    }, 250);

    let stopped = false;
    function stop() {
      if (stopped) return;
      stopped = true;
      clearInterval(timer);
      cancelAnimationFrame(raf);
      ac.close().catch(() => {});
      if (rec.state !== "inactive") rec.stop();
      stream.getTracks().forEach((t) => t.stop());
    }
    stopRef.current = stop;

    rec.onstop = async () => {
      if (!aliveRef.current) return; // 다른 퀴즈로 넘어갔으면 버린다
      setLevel(0);
      if (Date.now() - started < 700) {
        setState("idle");
        setMsg({ ok: false, text: "너무 짧아요. 버튼을 누르고 말한 뒤, 다 말하면 다시 눌러 주세요." });
        return;
      }
      setState("transcribing");
      try {
        const wav = await toWav16k(new Blob(chunks, { type: rec.mimeType || mime || "audio/webm" }));
        const fd = new FormData();
        fd.append("audio", wav, "answer.wav");
        fd.append("topic", topic);
        fd.append("question", question);
        const res = await fetch("/api/transcribe", { method: "POST", body: fd });
        const r = (await res.json()) as { text?: string; error?: string; fallback?: boolean };
        if (!res.ok) {
          if (r.fallback && speechRecognition()) {
            setUseBrowser(true);
            setMsg({ ok: false, text: "Gemini 키가 없어서 브라우저 음성 인식으로 바꿨어요. 마이크를 다시 눌러 말해 주세요." });
          } else setMsg({ ok: false, text: r.error ?? "받아쓰기에 실패했어요." });
        } else if (!r.text) setMsg({ ok: false, text: "말소리를 못 알아들었어요. 조금 더 크게 다시 말해 주세요." });
        else {
          onTextRef.current(r.text);
          setMsg({ ok: true, text: "받아쓴 내용을 답안에 넣었어요. 필요하면 고쳐서 제출하세요." });
        }
      } catch (err) {
        setMsg({ ok: false, text: err instanceof Error ? `받아쓰기 실패: ${err.message}` : "받아쓰기에 실패했어요." });
      } finally {
        setState("idle");
      }
    };

    rec.start(250);
    setSec(0);
    setState("recording");
  }

  /** Gemini 키가 없을 때: 브라우저 음성 인식 */
  function startBrowser() {
    const Ctor = speechRecognition();
    if (!Ctor) {
      setMsg({ ok: false, text: "이 브라우저는 음성 입력을 지원하지 않아요. 크롬이나 사파리에서 열어 주세요." });
      return;
    }
    const r = new Ctor();
    r.lang = "ko-KR";
    r.continuous = true;
    r.interimResults = true;
    let finalText = "";
    r.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) finalText += res[0].transcript + " ";
        else interim += res[0].transcript;
      }
      setLive((finalText + interim).trim());
    };
    r.onerror = (e) => {
      if (e.error === "not-allowed") setMsg({ ok: false, text: "마이크 권한을 허용해 주세요." });
      else if (e.error !== "no-speech" && e.error !== "aborted") setMsg({ ok: false, text: `음성 인식 오류: ${e.error}` });
    };
    r.onend = () => {
      setState("idle");
      setLive("");
      if (finalText.trim()) {
        onTextRef.current(finalText.trim());
        setMsg({ ok: true, text: "받아쓴 내용을 답안에 넣었어요." });
      }
    };
    stopRef.current = () => r.stop();
    r.start();
    setSec(0);
    setState("recording");
  }

  const toggle = () => {
    if (state === "recording") stopRef.current();
    else if (state === "idle" && !startingRef.current) {
      startingRef.current = true;
      void Promise.resolve((useBrowser ? startBrowser : startRecording)()).finally(() => (startingRef.current = false));
    }
  };

  const mm = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={toggle}
          disabled={state === "transcribing"}
          className={`inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold transition-colors disabled:opacity-60 ${
            state === "recording" ? "bg-bad text-white" : "bg-surface-2 text-ink hover:bg-line"
          }`}
          aria-label={state === "recording" ? "말하기 끝내기" : "말로 답하기"}
        >
          {state === "recording" ? (
            <span className="h-3 w-3 rounded-sm bg-white" />
          ) : (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="9" y="2" width="6" height="12" rx="3" />
              <path d="M5 10a7 7 0 0 0 14 0M12 17v5M8 22h8" />
            </svg>
          )}
          {state === "recording" ? `다 말했어요 · ${mm}` : state === "transcribing" ? "받아쓰는 중…" : "말로 답하기"}
        </button>
        {state === "recording" && (
          <span className="flex h-4 items-end gap-0.5" aria-hidden="true">
            {[0.5, 0.8, 1, 0.8, 0.5].map((k, i) => (
              <span key={i} className="w-1 rounded-full bg-bad transition-[height]" style={{ height: `${Math.max(3, level * k * 16)}px` }} />
            ))}
          </span>
        )}
        {state === "idle" && !msg && <span className="text-xs text-muted">버튼을 누르고 설명한 뒤 다시 누르면 글로 바뀌어요 (최대 2분)</span>}
      </div>
      {live && <p className="rounded-lg bg-surface-2 px-3 py-2 text-sm text-muted">{live}</p>}
      {msg && <p className={`text-xs ${msg.ok ? "text-good" : "text-bad"}`}>{msg.text}</p>}
    </div>
  );
}
