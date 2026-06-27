import type { TranscriptData } from "./types";

/** MM:SS を秒数に変換（ソート用） */
function timeToSeconds(t: string): number {
  const parts = t.split(":").map((n) => parseInt(n, 10));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] ?? 0;
}

/**
 * 構造化データをメディア配信に適した Markdown へ整形する。
 * 構成: 概要 → 主要トピック（表） → 文字起こし本文
 */
export function buildMarkdown(
  title: string,
  data: TranscriptData,
  diarization: boolean,
): string {
  const lines: string[] = [];

  lines.push(`# ${title}`);
  lines.push("");

  if (data.summary?.trim()) {
    lines.push("## エピソード概要");
    lines.push("");
    lines.push(data.summary.trim());
    lines.push("");
  }

  if (data.topics?.length) {
    lines.push("## 主要トピック");
    lines.push("");
    lines.push("| 時間 | トピック |");
    lines.push("| --- | --- |");
    for (const topic of data.topics) {
      const safeTitle = topic.title.replace(/\|/g, "\\|");
      lines.push(`| \`${topic.time}\` | ${safeTitle} |`);
    }
    lines.push("");
  }

  lines.push("## 文字起こし");
  lines.push("");

  const segments = [...(data.segments ?? [])].sort(
    (a, b) => timeToSeconds(a.time) - timeToSeconds(b.time),
  );

  let lastSpeaker: string | null = null;
  for (const seg of segments) {
    const text = seg.text.trim();
    if (!text) continue;

    if (diarization && seg.speaker) {
      // 話者が変わったら見出し行、続く場合は本文だけ
      if (seg.speaker !== lastSpeaker) {
        lines.push(`**${seg.speaker}** \`[${seg.time}]\``);
        lastSpeaker = seg.speaker;
      } else {
        lines.push(`\`[${seg.time}]\``);
      }
      lines.push("");
      lines.push(text);
      lines.push("");
    } else {
      lines.push(`\`[${seg.time}]\` ${text}`);
      lines.push("");
    }
  }

  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}
