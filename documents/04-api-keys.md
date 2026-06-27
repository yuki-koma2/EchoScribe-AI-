# 必要な API キーの解説

EchoScribe AI を動かすために用意するキーは、**Google Gemini の API キー 1 つだけ**です。このページでは、なぜそれだけで足りるのか、どこで取得し、どう設定し、どのように使われるのかを順を追って説明します。初めてこのリポジトリを触る方でも、ここを読めば文字起こしを動かせる状態にできます。

## 必要なのは Gemini API キー 1 つだけ

このアプリが文字起こしに使う外部サービスは Google Gemini のみです。`package.json` の依存関係を見ると、ランタイムの依存は次の通りで、外部 API クライアントは `@google/genai` しかありません。

| パッケージ | 用途 |
| --- | --- |
| `@google/genai` | Gemini を呼び出すための公式 SDK（音声アップロード・文字起こし） |
| `next` / `react` / `react-dom` | アプリのフレームワーク・UI |

`lib/` 以下を確認しても、外部 API を呼んでいるのは `lib/gemini.ts` の Gemini 呼び出しだけです。文字起こし結果の整形（`lib/markdown.ts`）や型定義（`lib/types.ts`）、履歴保存（ブラウザの `localStorage`）はすべてローカルで完結しており、追加の API キーは不要です。OpenAI などの他社サービスや、独自のデータベース・認証サービスへの依存もありません。

つまり、文字起こしに用意すべき環境変数は実質的に次の 2 つだけです。

| 環境変数 | 必須 | 説明 |
| --- | --- | --- |
| `GEMINI_API_KEY` | 必須 | Google Gemini の API キー |
| `GEMINI_MODEL` | 任意 | 使用するモデル名（未指定なら `gemini-3.5-flash`） |

このほか、エンドポイント保護用の任意変数（`MAX_UPLOAD_MB` / `RATE_LIMIT_MAX` / `RATE_LIMIT_WINDOW_MS`）があります。API キーとは無関係で、ローカル単独利用なら未設定で構いません。詳細は [06-deployment.md](./06-deployment.md) を参照してください。

## API キーの取得方法（Google AI Studio）

Gemini の API キーは Google AI Studio から無料で発行できます。

1. ブラウザで [https://aistudio.google.com/apikey](https://aistudio.google.com/apikey) を開く。
2. Google アカウントでログインする。
3. 「API キーを作成 (Create API key)」を押す。既存の Google Cloud プロジェクトに紐付けるか、新規に作成するかを選べます。
4. 表示された API キー文字列をコピーする。

このキー文字列を、次の手順で `.env.local` に貼り付けます。キーは一度しか表示されないことがあるので、安全な場所に控えておいてください。

## API キーの設定方法（`.env.local`）

リポジトリにはテンプレート `.env.local.example` が用意されています。これをコピーして `.env.local` を作り、キーを記入します。

```bash
# リポジトリのルートで実行
cp .env.local.example .env.local
```

作成した `.env.local` を開き、`GEMINI_API_KEY` に取得したキーを貼り付けます。

```bash
# Google AI Studio で取得した API キー
GEMINI_API_KEY=AIza...（あなたのキー）

# 使用モデル（任意・未指定なら gemini-3.5-flash）
GEMINI_MODEL=gemini-3.5-flash
```

設定後は開発サーバーを起動（または再起動）すれば反映されます。

```bash
npm run dev
# → http://localhost:3000
```

> キーが未設定のままだと、文字起こし実行時にサーバー側で `GEMINI_API_KEY が設定されていません。.env.local に追記してください。` というエラーが返ります（`lib/gemini.ts` のチェック）。このメッセージが出たら、`.env.local` の記述とサーバーの再起動を確認してください。

### `.env.local` はコミットされません

`.gitignore` には次の行が含まれており、`.env.local` を含むローカル用の環境変数ファイルは Git の追跡対象から除外されています。

```
.env*.local
```

そのため、`.env.local` に書いたキーが誤ってコミットされる心配はありません。リポジトリにコミットしてよいのは、ダミー値の入ったテンプレート `.env.local.example` だけです。**実際のキーをテンプレート側やソースコードに書き込まないでください。**

## `GEMINI_MODEL` で使うモデルを選ぶ

使用するモデルは `GEMINI_MODEL` 環境変数で切り替えられます。`lib/gemini.ts` では次のように、未指定時のデフォルトが `gemini-3.5-flash` に設定されています。

```ts
const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash";
```

用途に応じて以下を目安に選んでください。速度・コストを優先するなら Flash 系、精度や難しい多人数音声を優先するなら Pro 系が推奨です。

| 用途 | 推奨モデル |
| --- | --- |
| 標準（速度・コスト重視） | `gemini-3.5-flash`（既定）/ `gemini-2.5-flash` |
| 精度・難しい多人数音声 | `gemini-2.5-pro` / `gemini-3-pro` |

迷ったら、まずは既定の `gemini-3.5-flash` のままで試すのがおすすめです。話者分離（ダイアライゼーション）が必要で声が似ている、発話が重なる、参加者が多いといった難しい音声では、Pro 系に切り替えると精度が上がる場合があります。

## キーはどのように使われるか（クライアントには渡らない）

このアプリは、API キーが**ブラウザに一切露出しない**設計になっています。キーを参照しているのは `lib/gemini.ts` の中だけで、ここは Node.js ランタイムのサーバーコード（Route Handler `app/api/transcribe/route.ts`）からのみ呼び出されます。

```ts
// lib/gemini.ts
const apiKey = process.env.GEMINI_API_KEY;
```

`app/api/transcribe/route.ts` には `export const runtime = "nodejs";` が宣言されており、文字起こし処理は完全にサーバー側で実行されます。ブラウザは音声ファイルをこのエンドポイントへ送り、戻ってくるのは整形済みの Markdown と構造化データだけです。Gemini への通信とキーの利用はサーバー内で閉じています。

```
ブラウザ ──音声──▶ /api/transcribe（サーバー: ここで GEMINI_API_KEY を使用）
ブラウザ ◀── Markdown + JSON ──┘   ← キーはブラウザに渡らない
```

### `NEXT_PUBLIC_` を付けないこと

Next.js では、環境変数名に `NEXT_PUBLIC_` という接頭辞を付けると、その値がクライアント（ブラウザ）向けのバンドルに埋め込まれて**誰でも閲覧できる**状態になります。`GEMINI_API_KEY` は必ず接頭辞なしのまま扱ってください。`NEXT_PUBLIC_GEMINI_API_KEY` のような名前を付けると、API キーがブラウザに漏れて第三者に悪用されます。本リポジトリでも `NEXT_PUBLIC_` を付けた環境変数は使用していません。

## コストの注意

Gemini の音声処理は、**音声の処理量（長さ）に応じて課金**されます。長尺のポッドキャストをいきなり丸ごと流す前に、まず短いクリップで挙動と精度を確認することをおすすめします。モデル選択（前述の表）もコストに影響するため、まずは Flash 系で試し、必要に応じて Pro 系に上げるとよいでしょう。最新の料金は Google AI Studio / Google の公式ドキュメントで確認してください。

## セキュリティ上の注意

- **キーを直接コミットしない**: 実際の `GEMINI_API_KEY` はソースコードやテンプレートに書かず、`.gitignore` 済みの `.env.local` にのみ置いてください。
- **キーをクライアントへ渡さない**: 前述の通り、`NEXT_PUBLIC_` 接頭辞は付けないでください。
- **公開デプロイ時の保護**: `app/api/transcribe/route.ts` には簡易ガード（IP 単位のレート制限・アップロードサイズ上限）が実装済みですが、**認証はまだありません**。またレート制限はインメモリ実装のためサーバーレスでは厳密に効きません。このまま無認証で公開すると、第三者がレート制限の範囲内であなたの Gemini キーで文字起こしを実行し課金が発生しうるため、公開する場合は認証を必ず追加してください。詳細は [06-deployment.md](./06-deployment.md)。

より詳しいセキュリティ上の論点は [05-security.md](./05-security.md)、公開デプロイの手順と注意点は [06-deployment.md](./06-deployment.md) を参照してください。
