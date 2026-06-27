"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { buildMarkdown } from "@/lib/markdown";
import { sampleData, SAMPLE_TITLE } from "@/lib/sampleData";
import type {
  HistoryItem,
  TranscribeOptions,
  TranscribeResult,
} from "@/lib/types";

const STAGES = [
  "音声をアップロード中…",
  "音声特徴を抽出中…",
  "話者を分類中…",
  "文章を整形中…",
  "Markdown を生成中…",
];

const HISTORY_KEY = "echoscribe-history";

type ViewMode = "preview" | "raw" | "edit";

export default function Home() {
  const [file, setFile] = useState<File | null>(null);
  const [diarization, setDiarization] = useState(true);
  const [fillerRemoval, setFillerRemoval] = useState(true);

  const [loading, setLoading] = useState(false);
  const [stageIndex, setStageIndex] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const [result, setResult] = useState<TranscribeResult | null>(null);
  const [editedMarkdown, setEditedMarkdown] = useState("");
  const [viewMode, setViewMode] = useState<ViewMode>("preview");

  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [copied, setCopied] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // 履歴の読み込み
  useEffect(() => {
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      if (raw) setHistory(JSON.parse(raw));
    } catch {
      /* noop */
    }
  }, []);

  // 処理中のステージ送り
  useEffect(() => {
    if (!loading) return;
    setStageIndex(0);
    const id = setInterval(() => {
      setStageIndex((i) => Math.min(i + 1, STAGES.length - 1));
    }, 1800);
    return () => clearInterval(id);
  }, [loading]);

  const persistHistory = useCallback((items: HistoryItem[]) => {
    setHistory(items);
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(items.slice(0, 30)));
    } catch {
      /* 容量超過などは無視 */
    }
  }, []);

  const applyResult = useCallback((r: TranscribeResult) => {
    setResult(r);
    setEditedMarkdown(r.markdown);
    setViewMode("preview");
    setCopied(false);
  }, []);

  const handleFiles = (files: FileList | null) => {
    const f = files?.[0];
    if (!f) return;
    if (!f.type.startsWith("audio/")) {
      setError("音声ファイル（mp3 など）を選択してください。");
      return;
    }
    setError(null);
    setFile(f);
  };

  const transcribe = async () => {
    if (!file || loading) return;
    setLoading(true);
    setError(null);

    const opts: TranscribeOptions = { diarization, fillerRemoval };
    const fd = new FormData();
    fd.append("file", file);
    fd.append("diarization", String(diarization));
    fd.append("fillerRemoval", String(fillerRemoval));

    try {
      const res = await fetch("/api/transcribe", { method: "POST", body: fd });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "文字起こしに失敗しました。");

      const r: TranscribeResult = {
        title: json.title,
        data: json.data,
        markdown: json.markdown,
      };
      applyResult(r);

      const item: HistoryItem = {
        ...r,
        id: crypto.randomUUID(),
        fileName: file.name,
        createdAt: Date.now(),
        options: opts,
      };
      persistHistory([item, ...history]);
    } catch (e: any) {
      setError(e?.message || "エラーが発生しました。");
    } finally {
      setLoading(false);
    }
  };

  const loadSample = () => {
    const markdown = buildMarkdown(SAMPLE_TITLE, sampleData, true);
    applyResult({ title: SAMPLE_TITLE, data: sampleData, markdown });
  };

  const saveMd = () => {
    if (!result) return;
    const blob = new Blob([editedMarkdown], {
      type: "text/markdown;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${result.title}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const copy = async () => {
    await navigator.clipboard.writeText(editedMarkdown);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const restore = (item: HistoryItem) => {
    applyResult(item);
    setDiarization(item.options.diarization);
    setFillerRemoval(item.options.fillerRemoval);
  };

  const removeHistory = (id: string) => {
    persistHistory(history.filter((h) => h.id !== id));
  };

  return (
    <div className="min-h-screen flex flex-col">
      {/* ヘッダー */}
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/80 backdrop-blur">
        <div className="mx-auto max-w-7xl px-6 py-4 flex items-center gap-3">
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-indigo-600 text-white">
            <SoundIcon />
          </div>
          <div>
            <h1 className="text-base font-semibold tracking-tight">
              EchoScribe <span className="text-indigo-600">AI</span>
            </h1>
            <p className="text-xs text-slate-500">
              ポッドキャスト収録を、配信・ブログ用の Markdown へ
            </p>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-6 py-6">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[360px_minmax(0,1fr)]">
          {/* 左カラム: 入力設定 + 履歴 */}
          <section className="flex flex-col gap-4">
            <Panel>
              <PanelTitle step="1" label="音声を選ぶ" />
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  handleFiles(e.dataTransfer.files);
                }}
                onClick={() => inputRef.current?.click()}
                className={`mt-3 cursor-pointer rounded-xl border-2 border-dashed px-4 py-7 text-center transition ${
                  dragOver
                    ? "border-indigo-400 bg-indigo-50"
                    : "border-slate-200 hover:border-indigo-300 hover:bg-slate-50"
                }`}
              >
                <input
                  ref={inputRef}
                  type="file"
                  accept="audio/*,.mp3,.wav,.m4a,.aac,.flac,.ogg"
                  className="hidden"
                  onChange={(e) => handleFiles(e.target.files)}
                />
                <UploadIcon />
                {file ? (
                  <p className="mt-2 break-all text-sm font-medium text-slate-700">
                    {file.name}
                    <span className="ml-1 text-xs text-slate-400">
                      （{(file.size / 1024 / 1024).toFixed(1)} MB）
                    </span>
                  </p>
                ) : (
                  <>
                    <p className="mt-2 text-sm font-medium text-slate-600">
                      クリック、またはドラッグ＆ドロップ
                    </p>
                    <p className="text-xs text-slate-400">
                      mp3 / wav / m4a / aac / flac / ogg
                    </p>
                  </>
                )}
              </div>
            </Panel>

            <Panel>
              <PanelTitle step="2" label="詳細設定" />
              <div className="mt-3 space-y-1">
                <Toggle
                  checked={diarization}
                  onChange={setDiarization}
                  title="話者分離"
                  desc="話者A / 話者B のように対話形式へ整列"
                />
                <Toggle
                  checked={fillerRemoval}
                  onChange={setFillerRemoval}
                  title="フィラー除去（ケバ取り）"
                  desc="「えー」「あのー」などを除き読みやすく"
                />
              </div>
            </Panel>

            <div className="space-y-2">
              <button
                onClick={transcribe}
                disabled={!file || loading}
                className="w-full rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {loading ? "文字起こし中…" : "文字起こしを開始"}
              </button>
              <button
                onClick={loadSample}
                disabled={loading}
                className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-600 transition hover:bg-slate-50 disabled:opacity-40"
              >
                サンプルを読み込む
              </button>
              {error && (
                <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-600">
                  {error}
                </p>
              )}
            </div>

            {/* 履歴 */}
            <Panel className="flex-1">
              <div className="flex items-center justify-between">
                <PanelTitle label="履歴" />
                <span className="text-xs text-slate-400">{history.length} 件</span>
              </div>
              <div className="scroll-thin mt-3 max-h-72 space-y-2 overflow-y-auto pr-1">
                {history.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-400">
                    まだ履歴はありません。
                    <br />
                    書き起こすとここに自動保存されます。
                  </p>
                ) : (
                  history.map((h) => (
                    <div
                      key={h.id}
                      className="group flex items-center gap-2 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2"
                    >
                      <button
                        onClick={() => restore(h)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p className="truncate text-sm font-medium text-slate-700">
                          {h.title}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {new Date(h.createdAt).toLocaleString("ja-JP", {
                            month: "numeric",
                            day: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </p>
                      </button>
                      <button
                        onClick={() => removeHistory(h.id)}
                        className="rounded p-1 text-slate-300 opacity-0 transition hover:text-rose-500 group-hover:opacity-100"
                        aria-label="削除"
                      >
                        <TrashIcon />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </Panel>
          </section>

          {/* 右カラム: プレビュー / 編集 */}
          <section className="min-h-[60vh]">
            <Panel className="flex h-full flex-col">
              {loading ? (
                <Processing stageIndex={stageIndex} />
              ) : !result ? (
                <EmptyState />
              ) : (
                <div className="flex h-full flex-col">
                  {/* ツールバー */}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                    <div className="flex rounded-lg bg-slate-100 p-0.5 text-sm">
                      {(
                        [
                          ["preview", "プレビュー"],
                          ["raw", "生Markdown"],
                          ["edit", "編集"],
                        ] as [ViewMode, string][]
                      ).map(([m, label]) => (
                        <button
                          key={m}
                          onClick={() => setViewMode(m)}
                          className={`rounded-md px-3 py-1.5 font-medium transition ${
                            viewMode === m
                              ? "bg-white text-indigo-600 shadow-sm"
                              : "text-slate-500 hover:text-slate-700"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={copy}
                        className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-medium text-slate-600 transition hover:bg-slate-50"
                      >
                        {copied ? "✓ コピーしました" : "コピー"}
                      </button>
                      <button
                        onClick={saveMd}
                        className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-semibold text-white transition hover:bg-indigo-700"
                      >
                        保存 (.md)
                      </button>
                    </div>
                  </div>

                  {/* 本体 */}
                  <div className="scroll-thin mt-4 flex-1 overflow-y-auto">
                    {viewMode === "preview" && (
                      <Preview result={result} />
                    )}
                    {viewMode === "raw" && (
                      <pre className="whitespace-pre-wrap break-words rounded-xl bg-slate-50 p-4 font-mono text-[13px] leading-relaxed text-slate-700">
                        {editedMarkdown}
                      </pre>
                    )}
                    {viewMode === "edit" && (
                      <textarea
                        value={editedMarkdown}
                        onChange={(e) => setEditedMarkdown(e.target.value)}
                        spellCheck={false}
                        className="h-full min-h-[50vh] w-full resize-none rounded-xl bg-slate-50 p-4 font-mono text-[13px] leading-relaxed text-slate-700 outline-none ring-indigo-200 focus:ring-2"
                      />
                    )}
                  </div>
                </div>
              )}
            </Panel>
          </section>
        </div>
      </main>

      <footer className="border-t border-slate-200 py-4 text-center text-xs text-slate-400">
        EchoScribe AI · Gemini で音声を直接解析 · API キーはサーバー側で秘匿
      </footer>
    </div>
  );
}

/* ---------- プレビュー（構造化データを吹き出し表示） ---------- */
function Preview({ result }: { result: TranscribeResult }) {
  const { data } = result;
  // 連続する同一話者をまとめる
  const groups: { speaker: string | null; items: typeof data.segments }[] = [];
  for (const seg of data.segments) {
    const last = groups[groups.length - 1];
    if (last && last.speaker === seg.speaker) last.items.push(seg);
    else groups.push({ speaker: seg.speaker, items: [seg] });
  }

  return (
    <div className="echo-fade-in space-y-6 pb-4">
      <h2 className="font-mono text-lg font-semibold text-slate-800">
        {result.title}
      </h2>

      {data.summary && (
        <div className="rounded-xl border border-indigo-100 bg-indigo-50 p-4">
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-indigo-500">
            概要
          </p>
          <p className="text-sm leading-relaxed text-slate-700">
            {data.summary}
          </p>
        </div>
      )}

      {data.topics.length > 0 && (
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
            主要トピック
          </p>
          <div className="overflow-hidden rounded-xl border border-slate-100">
            {data.topics.map((t, i) => (
              <div
                key={i}
                className="flex items-center gap-3 border-b border-slate-100 px-4 py-2 last:border-0"
              >
                <span className="font-mono text-xs text-indigo-600">
                  {t.time}
                </span>
                <span className="text-sm text-slate-700">{t.title}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div>
        <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400">
          文字起こし
        </p>
        <div className="space-y-4">
          {groups.map((g, i) => (
            <div key={i} className="border-l-2 border-indigo-200 pl-4">
              {g.speaker && (
                <p className="mb-1 text-sm font-semibold text-indigo-600">
                  {g.speaker}
                </p>
              )}
              <div className="space-y-1.5">
                {g.items.map((seg, j) => (
                  <p key={j} className="text-sm leading-relaxed text-slate-700">
                    <span className="mr-2 font-mono text-[11px] text-slate-400">
                      {seg.time}
                    </span>
                    {seg.text}
                  </p>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ---------- 処理中インジケータ ---------- */
function Processing({ stageIndex }: { stageIndex: number }) {
  return (
    <div className="flex h-full min-h-[50vh] flex-col items-center justify-center gap-6">
      <div className="relative h-1.5 w-56 overflow-hidden rounded-full bg-slate-100 echo-progress-bar" />
      <div className="space-y-2 text-center">
        {STAGES.map((s, i) => (
          <p
            key={s}
            className={`text-sm transition ${
              i === stageIndex
                ? "font-semibold text-indigo-600"
                : i < stageIndex
                  ? "text-slate-300 line-through"
                  : "text-slate-300"
            }`}
          >
            {s}
          </p>
        ))}
      </div>
      <p className="text-xs text-slate-400">
        長尺の音声ほど時間がかかります。タブは閉じずにお待ちください。
      </p>
    </div>
  );
}

/* ---------- 空状態 ---------- */
function EmptyState() {
  return (
    <div className="flex h-full min-h-[50vh] flex-col items-center justify-center gap-3 text-center">
      <div className="grid h-14 w-14 place-items-center rounded-2xl bg-slate-100 text-slate-400">
        <SoundIcon />
      </div>
      <p className="text-sm font-medium text-slate-500">
        ここに書き起こし結果が表示されます
      </p>
      <p className="max-w-xs text-xs text-slate-400">
        左から音声を選んで「文字起こしを開始」。試しに「サンプルを読み込む」でも確認できます。
      </p>
    </div>
  );
}

/* ---------- 小物コンポーネント ---------- */
function Panel({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-2xl border border-slate-200 bg-white p-4 shadow-sm ${className}`}
    >
      {children}
    </div>
  );
}

function PanelTitle({ step, label }: { step?: string; label: string }) {
  return (
    <div className="flex items-center gap-2">
      {step && (
        <span className="grid h-5 w-5 place-items-center rounded-md bg-indigo-50 font-mono text-[11px] font-semibold text-indigo-600">
          {step}
        </span>
      )}
      <h2 className="text-sm font-semibold text-slate-700">{label}</h2>
    </div>
  );
}

function Toggle({
  checked,
  onChange,
  title,
  desc,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  title: string;
  desc: string;
}) {
  return (
    <button
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-3 rounded-lg px-2 py-2 text-left transition hover:bg-slate-50"
    >
      <span>
        <span className="block text-sm font-medium text-slate-700">
          {title}
        </span>
        <span className="block text-xs text-slate-400">{desc}</span>
      </span>
      <span
        className={`relative h-5 w-9 flex-shrink-0 rounded-full transition ${
          checked ? "bg-indigo-600" : "bg-slate-200"
        }`}
      >
        <span
          className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition ${
            checked ? "left-4" : "left-0.5"
          }`}
        />
      </span>
    </button>
  );
}

/* ---------- アイコン ---------- */
function SoundIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="M3 10v4M7 7v10M11 4v16M15 8v8M19 11v2" />
    </svg>
  );
}
function UploadIcon() {
  return (
    <svg className="mx-auto text-indigo-400" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 16V4M7 9l5-5 5 5M5 20h14" />
    </svg>
  );
}
function TrashIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />
    </svg>
  );
}
