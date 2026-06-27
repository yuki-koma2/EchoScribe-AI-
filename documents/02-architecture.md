# アーキテクチャ

EchoScribe AI は Next.js 14 (App Router) 製の小さなアプリですが、「クライアント (`app/page.tsx`) → Route Handler (`app/api/transcribe/route.ts`) → Gemini 呼び出し (`lib/gemini.ts`) → Markdown 整形 (`lib/markdown.ts`)」という一方向のデータフローと、それを貫く 1 つのデータ契約 `TranscriptData` で構成されています。このドキュメントは、初めてこのリポジトリを触る開発者がコードを追えるよう、その構造と流れを整理します。

## ディレクトリ構成

ソースは `app/`(UI とサーバー処理)と `lib/`(再利用ロジック・型)の 2 つに分かれています。

```
echoscribe-ai/
├── app/
│   ├── layout.tsx              ルートレイアウト（フォント・globals.css の読込）
│   ├── page.tsx                UI 本体（"use client"。アップロード/設定/プレビュー/履歴）
│   ├── globals.css             Tailwind ベースのグローバルスタイル
│   └── api/
│       └── transcribe/
│           └── route.ts        POST /api/transcribe（サーバー側エンドポイント）
├── lib/
│   ├── gemini.ts               Gemini 呼び出し（transcribeAudio / buildPrompt / parseJson）
│   ├── markdown.ts             構造化データ → Markdown 整形（buildMarkdown）
│   ├── types.ts                中心データ契約・各種型定義
│   └── sampleData.ts           デモ用のサンプル TranscriptData
├── next.config.mjs             Next.js 設定
├── tailwind.config.ts          Tailwind 設定
├── tsconfig.json               TypeScript 設定（@/* エイリアス）
├── package.json                依存・スクリプト
├── .env.local.example          環境変数のサンプル
└── README.md
```

各ファイルの役割は次のとおりです。

| ファイル | 種別 | 役割 |
| --- | --- | --- |
| `app/layout.tsx` | サーバー | HTML の枠組みとフォント、`globals.css` を読み込む |
| `app/page.tsx` | クライアント | 音声選択、トグル設定、API 呼び出し、3 表示モード、`localStorage` 履歴 |
| `app/api/transcribe/route.ts` | サーバー | `FormData` を受け取り `transcribeAudio` → `buildMarkdown` を実行して JSON を返す |
| `lib/gemini.ts` | サーバー | Gemini File API へのアップロードと `generateContent`、プロンプト生成、防御的パース |
| `lib/markdown.ts` | 共有 | `TranscriptData` を配信向け Markdown に整形（サーバー・クライアント両方で使用） |
| `lib/types.ts` | 共有 | `TranscriptData` ほか全レイヤーが共有する型 |
| `lib/sampleData.ts` | 共有 | 「サンプルを読み込む」で使うデモデータ |

API キー(`GEMINI_API_KEY`)を扱うのは `lib/gemini.ts` だけで、これはサーバー専用の Route Handler からのみ呼ばれます。`app/page.tsx`(`"use client"`)にキーは一切流れません。

## 1 リクエストのデータフロー

ユーザーが音声を選んで「文字起こしを開始」を押すと、次の順で処理が進みます。

```text
[ブラウザ] app/page.tsx
   │  FormData を組み立てる
   │    file           … 音声ファイル（File）
   │    diarization    … "true" / "false"
   │    fillerRemoval  … "true" / "false"
   │  fetch("/api/transcribe", { method: "POST", body: fd })
   ▼
[サーバー] app/api/transcribe/route.ts  (runtime="nodejs", maxDuration=300)
   │  1. form.get("file") が File か検証（違えば 400）
   │  2. mimeType が "audio/" 始まりか検証（違えば 400）
   │  3. diarization / fillerRemoval を boolean 化して TranscribeOptions に
   │  4. file.arrayBuffer() → Buffer
   │  5. transcribeAudio(buffer, mimeType, opts)
   ▼
[サーバー] lib/gemini.ts  transcribeAudio()
   │  a. os.tmpdir() に echoscribe-<uuid> として一時ファイルを writeFile
   │  b. ai.files.upload({ file: tmpPath, config:{ mimeType } })  ← File API へアップロード
   │  c. file.state === "PROCESSING" の間 2 秒おきに ai.files.get() でポーリング
   │       └ 経過が 5 分（5*60*1000ms）を超えたらタイムアウトで throw
   │       └ "FAILED" になったら throw
   │  d. ai.models.generateContent({
   │       model, contents:[ buildPrompt(opts), createPartFromUri(file.uri, file.mimeType) ],
   │       config:{ audioTimestamp:true, temperature:0.2, responseMimeType:"application/json" } })
   │  e. parseJson(response.text) → TranscriptData に正規化
   │  finally: 一時ファイル unlink + アップロード済みファイル ai.files.delete（失敗は握り潰す）
   ▼
[サーバー] route.ts に戻る
   │  6. title = ファイル名から拡張子を除いたもの
   │  7. buildMarkdown(title, data, opts.diarization)  ← lib/markdown.ts
   │  8. NextResponse.json({ title, data, markdown })
   ▼
[ブラウザ] app/page.tsx
      result に保存し、プレビュー表示 + localStorage 履歴へ追加
```

ポイントは次の 3 つです。

- **長尺対応のため File API を経由する。** 音声を inline で渡さず、いったん一時ファイルに書き出してから Gemini の File API にアップロードします。SDK の `files.upload` はパス指定が最も安定するため、`Buffer` をそのまま渡さず一時ファイルを介します。
- **アップロード直後はすぐ使えない。** アップロードしたファイルは Gemini 側で前処理(`PROCESSING`)が走るため、`ACTIVE` になるまで 2 秒間隔でポーリングします。上限は 5 分で、超えるとタイムアウトエラーになります。
- **正確なタイムスタンプには `audioTimestamp: true` が必須。** 音声のみのファイルでセグメントの開始時刻を得るためのフラグです。あわせて `responseMimeType: "application/json"` で JSON 出力を促し、`temperature: 0.2` で揺れを抑えています。

なお `route.ts` の `maxDuration = 300`(秒)はローカル実行時に有効な設定で、5 分のポーリング上限と整合しています。

## 中心となるデータ契約: `TranscriptData`

このアプリの背骨は `lib/types.ts` の `TranscriptData` です。`summary`(概要)・`topics`(主要トピックのタイムライン)・`segments`(話者別・タイムスタンプ付き本文)の 3 つのフィールドを持ちます。

```ts
export interface TranscriptData {
  summary: string;              // エピソード概要（紹介文）
  topics: TranscriptTopic[];    // { time: string; title: string }
  segments: TranscriptSegment[];// { speaker: string | null; time: string; text: string }
}
```

重要なのは、この 1 つの形が **4 つのレイヤーで同じ構造として噛み合っている** ことです。

| レイヤー | ファイル | 関わり方 |
| --- | --- | --- |
| 型定義 | `lib/types.ts` | `summary` / `topics[].time,title` / `segments[].speaker,time,text` を定義 |
| プロンプト | `lib/gemini.ts` `buildPrompt()` | Gemini に返させる JSON スキーマを上記と同じキーで明記 |
| 整形 | `lib/markdown.ts` `buildMarkdown()` | `summary`→概要、`topics`→表、`segments`→本文として読む |
| 表示 | `app/page.tsx` `Preview` | 同じフィールドを概要カード・トピック表・吹き出しに描画 |

このため、`TranscriptData` のフィールドを変更すると影響範囲はこの 4 か所に及びます。例えば `segments` に新しいフィールドを足したい場合は、(1) `lib/types.ts` の `TranscriptSegment` に追加し、(2) `buildPrompt()` の出力スキーマに同じキーを書き、(3) `parseJson()` の正規化マップに通し、(4) `buildMarkdown()` と `Preview` の描画を更新する、という連鎖を踏む必要があります。どこか 1 つでも形がずれると、出力 Markdown かプレビューが期待どおりになりません。

## 話者分離 / フィラー除去は「後処理」ではなく「プロンプトの切替」

UI の 2 つのトグル(話者分離・フィラー除去)は、出力に対して後からフィルタをかけるのではなく、**Gemini に渡すプロンプト文そのものを差し替える** ことで実現されています。`lib/gemini.ts` の `buildPrompt(opts)` が `opts.diarization` / `opts.fillerRemoval` に応じてルール文を切り替えます。

- `diarization` が真なら「声質で話者を識別し "話者A" "話者B" のように一貫したラベルを付ける」、偽なら「話者識別は行わず `speaker` は `null`」と指示。
- `fillerRemoval` が真なら「『えー』『あのー』などのフィラーを除去して自然な日本語へ」、偽なら「フィラーや言い淀みもできるだけ忠実に残す」と指示。

つまり結果の品質はモデルの出力段階で決まり、`buildMarkdown()` 側では `diarization` フラグを「話者見出しを付けるかどうか」のレイアウト判断にのみ使います。トグルの挙動を変えたいときは、まず `buildPrompt()` の文言を見るのが正解です。

## `parseJson()` の防御的パース

LLM の応答は `responseMimeType: "application/json"` を指定しても、コードフェンスで囲まれたり前後に説明文が混ざったりすることがあります。`lib/gemini.ts` の `parseJson()` は、生テキストを `TranscriptData` に安全に変換するための防御層です。

1. **コードフェンス除去** — 先頭の ` ```json ` / ` ``` ` と末尾の ` ``` ` を正規表現で剥がす。
2. **brace 抽出** — 最初の `{` から最後の `}` までを切り出し、前後の余計な文字を捨てる。
3. **型チェックと正規化** — `JSON.parse` 後、`summary` は文字列でなければ空文字に、`topics` / `segments` は配列でなければ空配列にフォールバック。各要素も `title` / `text` が文字列のものだけを残し、`time` は `String()` で文字列化、`speaker` は `null` または `"null"` を `null` に寄せる。

この正規化があるため、下流の `buildMarkdown()` と `Preview` は「フィールドが必ず期待した型で存在する」前提でシンプルに書けます。モデルが多少崩れた JSON を返しても、UI がクラッシュしにくい設計です。

## クライアントの状態管理

`app/page.tsx` はすべての状態を React の `useState` で持つ単一コンポーネントです。永続化と表示の要点は次のとおりです。

- **localStorage 履歴(`echoscribe-history`)。** 文字起こしが成功するたびに、結果に `id` / `fileName` / `createdAt` / `options` を付けた `HistoryItem` を作り、`persistHistory()` で保存します。保存時は `items.slice(0, 30)` で **先頭 30 件まで** に制限。初回マウント時に `localStorage` から復元し、履歴項目をクリックすると `restore()` が結果とトグル設定(`diarization` / `fillerRemoval`)を一緒に復元します。書込みが失敗(容量超過など)しても握り潰します。
- **3 つの表示モード(`ViewMode`)。** `preview`(構造化データを吹き出しで描画)・`raw`(生 Markdown を `<pre>` 表示)・`edit`(`<textarea>` で編集)を切り替えます。
- **`editedMarkdown` と `result.markdown` の別管理。** API から返った Markdown は `result.markdown` に保持し、編集対象は別の `editedMarkdown` ステートに分けています。新しい結果やサンプル/履歴を読み込むたび `applyResult()` が `editedMarkdown = r.markdown` で同期。一方、コピー(`copy`)や保存(`saveMd`)・`raw` 表示は常に `editedMarkdown` を参照するため、`edit` モードでの手直しがそのままコピー・ダウンロードに反映されます。元データ(`result`)を壊さずに編集を重ねられる構造です。

サンプル(`loadSample`)は `lib/sampleData.ts` の `sampleData` を `buildMarkdown()` に通して同じ `applyResult()` の流れに乗せるため、API を呼ばずに UI 全体の挙動を確認できます。
