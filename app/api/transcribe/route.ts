import { NextRequest, NextResponse } from "next/server";
import { transcribeAudio } from "@/lib/gemini";
import { buildMarkdown } from "@/lib/markdown";
import { rateLimit } from "@/lib/rateLimit";
import type { TranscribeOptions } from "@/lib/types";

// サーバーサイドで API キーを秘匿したまま実行する
export const runtime = "nodejs";
export const maxDuration = 300; // 長尺音声向け（ローカル実行時に有効）

// ── 簡易ガード設定（いずれも環境変数で調整可能） ──
// 1リクエストあたりの最大アップロードサイズ（MB）。0 以下で無効。未指定なら 250。
const MAX_UPLOAD_MB = Number(process.env.MAX_UPLOAD_MB ?? "250");
// レート制限: RATE_LIMIT_WINDOW_MS の間、同一 IP から RATE_LIMIT_MAX 回まで許可。
// RATE_LIMIT_MAX を 0 以下にすると無効。未指定なら 5 回 / 60 秒。
const RATE_LIMIT_MAX = Number(process.env.RATE_LIMIT_MAX ?? "5");
const RATE_LIMIT_WINDOW_MS = Number(process.env.RATE_LIMIT_WINDOW_MS ?? "60000");

/** プロキシ経由でも実クライアント IP を推定する */
function getClientIp(req: NextRequest): string {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return req.headers.get("x-real-ip")?.trim() || "unknown";
}

export async function POST(req: NextRequest) {
  try {
    // 1) レート制限（IP 単位）。本体パース前に弾いて無駄な処理を避ける。
    const ip = getClientIp(req);
    const rl = rateLimit(`transcribe:${ip}`, RATE_LIMIT_MAX, RATE_LIMIT_WINDOW_MS);
    if (!rl.allowed) {
      return NextResponse.json(
        {
          error: `リクエストが多すぎます。${rl.retryAfterSec} 秒ほど待ってから再試行してください。`,
        },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } },
      );
    }

    const form = await req.formData();
    const file = form.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "音声ファイルが見つかりません。" },
        { status: 400 },
      );
    }

    // 2) サイズ上限チェック。過大なファイルでの課金・メモリ枯渇を防ぐ。
    if (MAX_UPLOAD_MB > 0 && file.size > MAX_UPLOAD_MB * 1024 * 1024) {
      const sizeMb = (file.size / 1024 / 1024).toFixed(1);
      return NextResponse.json(
        {
          error: `ファイルが大きすぎます（${sizeMb} MB）。上限は ${MAX_UPLOAD_MB} MB です。`,
        },
        { status: 413 },
      );
    }

    const mimeType = file.type || "audio/mpeg";
    if (!mimeType.startsWith("audio/")) {
      return NextResponse.json(
        { error: "対応していないファイル形式です（音声ファイルを選択してください）。" },
        { status: 400 },
      );
    }

    const opts: TranscribeOptions = {
      diarization: form.get("diarization") === "true",
      fillerRemoval: form.get("fillerRemoval") === "true",
    };

    const buffer = Buffer.from(await file.arrayBuffer());
    const data = await transcribeAudio(buffer, mimeType, opts);

    const title = file.name.replace(/\.[^/.]+$/, "") || "transcription";
    const markdown = buildMarkdown(title, data, opts.diarization);

    return NextResponse.json({ title, data, markdown });
  } catch (err: any) {
    console.error("[transcribe] error:", err);
    return NextResponse.json(
      { error: err?.message || "文字起こし中にエラーが発生しました。" },
      { status: 500 },
    );
  }
}
