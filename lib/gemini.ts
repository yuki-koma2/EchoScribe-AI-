import {
  GoogleGenAI,
  createUserContent,
  createPartFromUri,
} from "@google/genai";
import { tmpdir } from "os";
import { join } from "path";
import { writeFile, unlink } from "fs/promises";
import { randomUUID } from "crypto";
import type { TranscriptData, TranscribeOptions } from "./types";

const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash";

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY が設定されていません。.env.local に追記してください。",
    );
  }
  return new GoogleGenAI({ apiKey });
}

/** 出力フォーマット指示（必ず JSON のみを返すよう厳格に縛る） */
function buildPrompt(opts: TranscribeOptions): string {
  const diarRule = opts.diarization
    ? `各発話に話者ラベルを付与する。話者は声質で識別し "話者A" "話者B" のように一貫した名前を割り当てる。同一人物には必ず同じラベルを使う。`
    : `話者の識別は行わない。各セグメントの speaker は null とする。`;

  const fillerRule = opts.fillerRemoval
    ? `「えー」「あのー」「えっと」などのフィラー（口癖・言い淀み）や意味のない繰り返しを除去し、読みやすく自然な日本語に整える。ただし発言の意味は変えない。`
    : `フィラーや言い淀みもできるだけ忠実に残し、発話のニュアンスを保つ。`;

  return `あなたは日本語ポッドキャストの高精度文字起こし担当です。
添付された音声を最初から最後まで丁寧に書き起こし、以下の JSON だけを出力してください。

# ルール
- 出力は有効な JSON オブジェクト1つのみ。前後の説明文・コードフェンス（\`\`\`）は一切付けない。
- ${diarRule}
- ${fillerRule}
- タイムスタンプは各セグメントの開始時刻を "MM:SS" 形式で付ける（1時間超は "MM:SS" の分が60を超えてよい、もしくは "HH:MM:SS" でもよい）。
- 音声の言語が日本語であることを前提に、固有名詞や専門用語はできる限り正確に表記する。
- 長い音声でも省略せず全編を書き起こす。

# 出力 JSON スキーマ
{
  "summary": "エピソード全体を2〜4文で要約した紹介文",
  "topics": [
    { "time": "MM:SS", "title": "その時間帯で話している議題の見出し" }
  ],
  "segments": [
    { "speaker": "話者A または null", "time": "MM:SS", "text": "発話本文" }
  ]
}`;
}

/** モデルの返答テキストから JSON 部分を安全に取り出す */
function parseJson(raw: string): TranscriptData {
  let text = raw.trim();
  // ```json ... ``` フェンスを除去
  text = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");
  // 最初の { から最後の } までを抽出
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start !== -1 && end !== -1 && end > start) {
    text = text.slice(start, end + 1);
  }

  const parsed = JSON.parse(text);
  return {
    summary: typeof parsed.summary === "string" ? parsed.summary : "",
    topics: Array.isArray(parsed.topics)
      ? parsed.topics
          .filter((t: any) => t && typeof t.title === "string")
          .map((t: any) => ({ time: String(t.time ?? ""), title: t.title }))
      : [],
    segments: Array.isArray(parsed.segments)
      ? parsed.segments
          .filter((s: any) => s && typeof s.text === "string")
          .map((s: any) => ({
            speaker:
              s.speaker == null || s.speaker === "null"
                ? null
                : String(s.speaker),
            time: String(s.time ?? ""),
            text: s.text,
          }))
      : [],
  };
}

/**
 * 音声ファイルを文字起こしして構造化データを返す。
 * 長尺対応のため File API へアップロードしてから generateContent する。
 */
export async function transcribeAudio(
  buffer: Buffer,
  mimeType: string,
  opts: TranscribeOptions,
): Promise<TranscriptData> {
  const ai = getClient();

  // SDK の files.upload はパス指定が最も安定するため一時ファイル経由でアップロード
  const tmpPath = join(tmpdir(), `echoscribe-${randomUUID()}`);
  await writeFile(tmpPath, buffer);

  let uploadedName: string | undefined;
  try {
    let file = await ai.files.upload({
      file: tmpPath,
      config: { mimeType },
    });
    uploadedName = file.name;

    // 処理が終わる（ACTIVE）まで待機
    const startedAt = Date.now();
    while (file.state === "PROCESSING") {
      if (Date.now() - startedAt > 5 * 60 * 1000) {
        throw new Error("音声の前処理がタイムアウトしました。");
      }
      await new Promise((r) => setTimeout(r, 2000));
      file = await ai.files.get({ name: file.name as string });
    }
    if (file.state === "FAILED") {
      throw new Error("音声ファイルの処理に失敗しました（FAILED）。");
    }

    const response = await ai.models.generateContent({
      model: MODEL,
      contents: createUserContent([
        buildPrompt(opts),
        createPartFromUri(file.uri as string, file.mimeType as string),
      ]),
      config: {
        // 音声のみのファイルで正確なタイムスタンプを得るために必須
        audioTimestamp: true,
        temperature: 0.2,
        responseMimeType: "application/json",
      },
    });

    const text = response.text;
    if (!text) {
      throw new Error("モデルから空の応答が返りました。");
    }
    return parseJson(text);
  } finally {
    // 後始末: 一時ファイルとアップロード済みファイルを削除
    await unlink(tmpPath).catch(() => {});
    if (uploadedName) {
      await ai.files.delete({ name: uploadedName }).catch(() => {});
    }
  }
}

export { MODEL };
