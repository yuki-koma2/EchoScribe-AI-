# セットアップと起動手順

このページでは、EchoScribe AI をローカル環境で初めて動かすまでの手順を説明します。所要時間は API キーの取得を除けば数分です。

## 前提

- **Node.js 18.18 以上**。Next.js 14 (App Router) が動作する最小バージョンです。`node -v` で確認できます。
- npm（Node.js に同梱）。
- Google AI Studio で取得した **Gemini API キー**（文字起こしに必須）。取得手順は [04-api-keys.md](./04-api-keys.md) を参照してください。

> 補足: `package.json` に `engines` フィールドは設定されていないため、バージョンは強制されません。上記は実際に動作させるための推奨環境です。

## 手順

リポジトリのルート（`package.json` のある階層）で、上から順に実行します。

```bash
# 1. 依存パッケージをインストール
npm install

# 2. 環境変数ファイルを作成
cp .env.local.example .env.local

# 3. .env.local を開き、GEMINI_API_KEY に取得したキーを貼り付ける
#    例: GEMINI_API_KEY=AIza...
#    キー取得: https://aistudio.google.com/apikey

# 4. 開発サーバーを起動
npm run dev

# 5. ブラウザで開く
#    → http://localhost:3000
```

`.env.local` は `.gitignore` 済みで、Git にコミットされません。API キーはサーバー側の Route Handler (`app/api/transcribe/route.ts` → `lib/gemini.ts`) でのみ読み込まれ、ブラウザには渡りません。

## npm scripts 一覧

`package.json` の `scripts` に定義されているコマンドは次の 4 つです。

| コマンド | 実体 | 用途 |
| --- | --- | --- |
| `npm run dev` | `next dev` | 開発サーバーを起動。ホットリロード付きで `http://localhost:3000` を提供。通常の開発はこれを使う。 |
| `npm run build` | `next build` | 本番用に最適化したビルドを生成。デプロイ前や型エラーの確認に使う。 |
| `npm run start` | `next start` | `npm run build` で生成済みの成果物を本番モードで起動。事前に `build` が必要。 |
| `npm run lint` | `next lint` | ESLint（Next.js 標準ルール）でコードを静的検査する。 |

## 環境変数

設定は `.env.local` に記述します。雛形は `.env.local.example` にあります。

| 変数名 | 必須 | 既定値 | 説明 |
| --- | --- | --- | --- |
| `GEMINI_API_KEY` | はい | （なし） | Google AI Studio で取得する Gemini の API キー。未設定だと文字起こしリクエストが失敗する。 |
| `GEMINI_MODEL` | いいえ | `gemini-3.5-flash` | 文字起こしに使う Gemini モデル名。精度重視なら `gemini-2.5-pro` / `gemini-3-pro`、速度重視なら `gemini-2.5-flash` も指定可能。 |
| `MAX_UPLOAD_MB` | いいえ | `250` | 1 リクエストの最大アップロードサイズ(MB)。超過は `413`。0 以下で無効。 |
| `RATE_LIMIT_MAX` | いいえ | `5` | レート制限: ウィンドウあたりの許可回数。超過は `429`。0 以下で無効。 |
| `RATE_LIMIT_WINDOW_MS` | いいえ | `60000` | レート制限のウィンドウ幅(ミリ秒)。 |

既定モデルは `lib/gemini.ts` の `const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash";` で定義されています。`MAX_UPLOAD_MB` / `RATE_LIMIT_*` は `app/api/transcribe/route.ts` のエンドポイント保護用で、公開運用時の意味は [06-deployment.md](./06-deployment.md) を参照してください（ローカル単独利用なら既定のままで問題ありません）。

API キーの取得方法・モデルの選び方などの詳細は [04-api-keys.md](./04-api-keys.md) を参照してください。

## テストについて

このプロジェクトには **テストランナーは導入されていません**。`package.json` の `scripts` に `test` は定義されておらず、Jest / Vitest / Playwright などの依存も入っていません。動作確認は次の「動作確認のヒント」と、ブラウザでの実際の操作で行ってください。

## 動作確認のヒント

API キーを設定する前でも、画面左の **「サンプルを読み込む」** ボタンで UI の挙動を確認できます。これは `lib/sampleData.ts` のデモデータを `lib/markdown.ts` の `buildMarkdown` で Markdown 化して表示するだけで、Gemini への通信は行いません（`app/page.tsx` の `loadSample`）。

サンプル表示で、プレビュー（吹き出し風）/ 生 Markdown / 編集の 3 表示モード、コピー、`.md` 保存といった機能がひと通り動くことを確認できます。実際の音声を使った文字起こしには `GEMINI_API_KEY` が必要です。

## よくあるトラブル

### `GEMINI_API_KEY` が未設定／空のままリクエストすると失敗する

`lib/gemini.ts` の `getClient()` はキーが無い場合に次の日本語メッセージで例外を投げ、UI 上部にそのままエラー表示されます。

```
GEMINI_API_KEY が設定されていません。.env.local に追記してください。
```

このエラーが出たら `.env.local` にキーを記述し、**開発サーバーを再起動**してください（環境変数は起動時に読み込まれます）。

### 長尺・大容量の音声をアップロードすると失敗する

サーバーレス環境（Vercel など）にはリクエストボディサイズや実行時間の上限があり、長尺ポッドキャストを丸ごと送ると失敗することがあります。デプロイ環境ごとの制約と回避策は [06-deployment.md](./06-deployment.md) を参照してください。なお `lib/gemini.ts` 側でも、音声の前処理が 5 分を超えるとタイムアウトとして扱われます。
