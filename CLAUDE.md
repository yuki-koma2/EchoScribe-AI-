# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 概要

EchoScribe AI は、ポッドキャスト音声（mp3 など）をアップロードして配信・ブログ用の Markdown へ書き起こす Next.js 14（App Router）アプリ。文字起こしは Google Gemini が音声を直接解析する。API キーはサーバー側（Route Handler）でのみ扱い、クライアントには渡さない。

詳細な仕様ドキュメントは [`documents/`](documents/README.md) にある（概要 / アーキテクチャ / セットアップ / API キー / 公開安全性 / デプロイ）。

## コマンド

```bash
npm install        # 依存インストール（Node.js 18.18 以上）
npm run dev        # 開発サーバー → http://localhost:3000
npm run build      # 本番ビルド
npm run start      # ビルド済みを起動
npm run lint       # next lint
```

テストランナーは未導入（テストコードなし）。

環境変数は `.env.local`（gitignore 済み）に置く。`cp .env.local.example .env.local` してから設定する。

- `GEMINI_API_KEY`（必須）— 未設定だと `lib/gemini.ts` が起動時ではなくリクエスト時に例外を投げる
- `GEMINI_MODEL`（任意・既定 `gemini-3.5-flash`）— 精度重視なら `gemini-2.5-pro` / `gemini-3-pro`

## アーキテクチャ

### データフロー（1リクエストの流れ）

```
app/page.tsx (client)  ──FormData(file, diarization, fillerRemoval)──▶
app/api/transcribe/route.ts  ──▶  lib/gemini.ts: transcribeAudio()
                                    1. 一時ファイルへ書き出し → Gemini File API へ upload
                                    2. state が PROCESSING の間ポーリング（最大5分）→ ACTIVE 待ち
                                    3. generateContent（audioTimestamp:true, responseMimeType:json）
                                    4. parseJson() で TranscriptData へ正規化
                                    5. finally で一時ファイルとアップロード済みファイルを削除
route.ts  ──▶  lib/markdown.ts: buildMarkdown()  ──▶  { title, data, markdown } を JSON 返却
```

### 中心となる契約: `TranscriptData`

`lib/types.ts` の `TranscriptData`（`summary` / `topics[]` / `segments[]`）がこのアプリの背骨。

- **プロンプトがこの形を生成する**: `lib/gemini.ts` の `buildPrompt()` が出力 JSON スキーマをそのまま指示しており、型・プロンプト・整形の3者がこの形で噛み合っている。型を変えるならプロンプトの「出力 JSON スキーマ」節も合わせて直す。
- **2つの独立した消費者**: `lib/markdown.ts`（保存・コピー用 Markdown）と `app/page.tsx` の `Preview` コンポーネント（吹き出し表示）が、それぞれ独立に `TranscriptData` を読んで描画する。表示と Markdown は別経路なので片方だけ直すとずれる。
- **`parseJson()` は防御的**: モデル応答からコードフェンス除去・最初の `{` から最後の `}` まで抽出・型チェック付き正規化を行う。LLM の出力ブレを吸収する層なので、ここを緩めると壊れたデータが下流に流れる。

### 機能トグルはプロンプトで効く（後処理ではない）

`diarization`（話者分離）と `fillerRemoval`（フィラー除去）は、`buildPrompt()` 内のルール文を切り替えることで実現している。後処理フィルタではなくモデルへの指示の差。挙動を変えたい場合はプロンプト文を編集する。

### クライアント状態（`app/page.tsx`）

- 単一クライアントコンポーネント。サブコンポーネント（`Preview` / `Processing` / `Panel` など）は同ファイル内に定義。
- 履歴は localStorage（キー `echoscribe-history`、保存時に先頭30件へ slice）。
- 表示モードは `preview` / `raw` / `edit` の3つ。`edit` で編集した Markdown（`editedMarkdown`）が保存・コピーの対象で、`result.markdown`（元データ）とは別管理。

## デプロイ上の制約（重要）

このアプリは**長尺音声をサーバーへ丸ごと送る**前提で、ローカル実行向けにチューニングされている。

- `route.ts`: `runtime = "nodejs"`、`maxDuration = 300`
- `next.config.mjs`: `experimental.serverActions.bodySizeLimit = "512mb"`

Vercel などサーバーレス環境にはリクエストボディ上限（例 4.5MB）や実行時間上限があり、長尺ファイルでは失敗しうる。本番運用するなら、自前サーバー / Cloud Run 等、または「ブラウザから Gemini File API へ直接アップロードし、サーバーは file URI だけ受け取る」構成への拡張を検討する。

### エンドポイント保護（簡易ガード）

`route.ts` は IP 単位のレート制限（`lib/rateLimit.ts`）とアップロードサイズ上限を持つ。いずれも環境変数で調整可能: `MAX_UPLOAD_MB`（既定250）/ `RATE_LIMIT_MAX`（既定5）/ `RATE_LIMIT_WINDOW_MS`（既定60000）。レート制限は**インメモリ実装で単一インスタンス向け**（サーバーレス／複数インスタンスでは共有ストアへ要差し替え）。**認証は未実装**なので、公開デプロイ時は別途追加が必要。

## 規約

- TypeScript strict 有効。パスエイリアスは `@/*` → リポジトリルート（例 `@/lib/gemini`）。
- コメント・UI 文言・エラーメッセージはすべて日本語。既存のトーンに合わせる。
