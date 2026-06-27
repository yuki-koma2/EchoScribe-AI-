# EchoScribe AI

ポッドキャスト収録（mp3 など）をアップロードして、**配信・ブログ用の Markdown** を高精度に書き起こす Next.js アプリです。文字起こしは Google Gemini が音声を直接解析します。API キーはサーバー側（Next.js Route Handler）で秘匿され、ブラウザには一切出ません。

## できること

- **mp3 を直接アップロード**（wav / m4a / aac / flac / ogg も可、最長約9.5時間）
- **話者分離**（ON/OFF）— 話者A / 話者B のように対話形式へ整列＋タイムスタンプ付与
- **フィラー除去（ケバ取り）**（ON/OFF）— 「えー」「あのー」などを除いて読みやすく
- **3構成の Markdown 自動生成** — 概要 / 主要トピック（表）/ 文字起こし本文
- **3表示モード** — プレビュー（吹き出し風）/ 生Markdown / その場編集
- **ワンクリック保存（.md）・コピー**
- **ローカル履歴**（localStorage に自動保存、ワンクリックで再表示）
- **サンプル読み込み** — 音声が手元になくても挙動を確認可能

## セットアップ

前提: Node.js 18.18 以上。

```bash
# 1. 依存をインストール
npm install

# 2. API キーを設定
cp .env.local.example .env.local
# .env.local を開き GEMINI_API_KEY を貼り付ける
#   キー取得: https://aistudio.google.com/apikey

# 3. 開発サーバー起動
npm run dev
# → http://localhost:3000
```

## モデルについて

デフォルトは `gemini-3.5-flash`（速度と精度のバランス）。`.env.local` の `GEMINI_MODEL` で変更できます。

| 用途 | 推奨モデル |
| --- | --- |
| 標準（速度・コスト重視） | `gemini-3.5-flash`（既定）/ `gemini-2.5-flash` |
| 精度・難しい多人数音声 | `gemini-2.5-pro` / `gemini-3-pro` |

## 話者分離の精度について

話者分離は音声から声質で推定するため、声が似ている・発話がかぶる・BGM が大きいといった条件では取り違いが起こりえます。**精度が気になる場合はトグルをオフ**にすれば、話者ラベルなしのタイムスタンプ付きテキストとして書き起こします（本文の文字起こし精度自体は分離の有無に依存しません）。

## 仕組み（データフロー）

```
ブラウザ ──mp3──▶ /api/transcribe (サーバー)
                      │  Gemini File API へアップロード
                      │  → generateContent（audioTimestamp 有効）で構造化 JSON 取得
                      │  → 概要 / トピック / 本文を Markdown へ整形
                      ▼
ブラウザ ◀── JSON(markdown + 構造化データ) ──┘
```

- `app/api/transcribe/route.ts` … 音声受け取り・サーバー処理のエンドポイント
- `lib/gemini.ts` … Gemini 呼び出し（File API アップロード → 文字起こし → JSON 解析）
- `lib/markdown.ts` … 構造化データ → Markdown 整形
- `app/page.tsx` … UI（入力・プレビュー・編集・履歴）

## 注意点

- **大きな音声ファイルとデプロイ先**: Vercel など一部のサーバーレス環境にはリクエストボディ上限（例: 4.5MB）や実行時間上限があります。長尺ポッドキャストを丸ごと送る用途では、**ローカル実行**、または上限が緩い実行環境（自前サーバー / Cloud Run 等）での運用を推奨します。さらに堅牢にするなら、ブラウザから Gemini File API へ直接アップロード → サーバーは file URI だけ受け取る構成に拡張できます。
- **コスト**: 音声は処理量に応じて課金されます。長時間音声を繰り返し流す前に、短いクリップで挙動と精度を確認するのがおすすめです。
- API キーは `.env.local`（gitignore 済み）にのみ置き、クライアントへ渡さないでください。
