# 公開リポジトリ安全性チェックと注意点

このドキュメントは、EchoScribe AI の現在の作業ツリーを **新規の公開 GitHub リポジトリへ commit & push して安全か** を、実際のソース・設定ファイルに基づいて監査した結果をまとめたものです。これからこのリポジトリを公開しようとしている開発者向けに、押さえるべきポイントと推奨対応を整理しています。

## 結論: push して安全です

| 判定項目 | 結果 |
| --- | --- |
| 公開 push して安全か (`safeToPush`) | **はい (安全)** |
| 確信度 | 高 (high) |
| ブロッカー (push 前に必須の修正) | **なし** |
| 注意・改善推奨 | あり (後述) |

理由を要約すると次のとおりです。

- 実体のある API キーやシークレットがソース・設定・ドキュメントのどこにも存在しない。
- 個人情報 (ユーザーのメールアドレス `y_komatsu@3sunny.net` など) もどこにも出現しない。
- API キーはサーバー側の環境変数からのみ読み込まれ、クライアントへ露出する経路がない。
- 機密ファイル (`.env*.local`) とビルド成果物は `.gitignore` で確実に除外される。

残った所見はいずれも **コード品質・運用上の注意点** であり、リポジトリを「公開すること自体の危険」ではありません。

## 前提: このリポジトリは git 未初期化

このディレクトリは現時点で `git init` されていません。つまり **git 履歴が存在しない** ため、過去のコミットに古いキーや秘密が紛れ込んでいる、といった「履歴漏洩」のリスクは原理的にありません。

評価対象は **現在の作業ツリーのファイル内容のみ** です。最初の `git add -A` でステージされ、最初のコミットとして公開されるファイル集合だけを確認すればよい、という前提で監査しています。

実際にコミットされるのは、`.gitignore` で除外されない次の 18 ファイルです。いずれも公開して問題ないソース・設定・ドキュメントです。

```
.env.local.example   .gitignore           CLAUDE.md
README.md            next.config.mjs      package.json
package-lock.json    postcss.config.mjs   tailwind.config.ts
tsconfig.json        app/layout.tsx       app/page.tsx
app/globals.css      app/api/transcribe/route.ts
lib/gemini.ts        lib/markdown.ts      lib/sampleData.ts
lib/types.ts
```

## API キーの取り扱い (確認済み・良好)

最重要ポイントである「API キーが漏れないか」は、以下のとおりクリアしています。

### `.env.local` はコミットされない

`.gitignore` の内容は次の 7 行です。

```gitignore
/node_modules
/.next
/out
.env*.local
*.tsbuildinfo
next-env.d.ts
.DS_Store
```

4 行目の `.env*.local` が `.env.local` や `.env.production.local` にマッチするため、実キーを書き込む本物の環境変数ファイルは確実に無視されます。さらに、**作業ツリーには実際の `.env.local` が 1 つも存在しません** (存在するのは雛形の `.env.local.example` のみ)。`find` で確認済みです。したがって、たとえ誤って `git add` してもキーが漏れる状態にそもそもなっていません。

### `.env.local.example` は雛形 (実値なし)

`.env.local.example` はコミット対象ですが、中身はプレースホルダだけです。

```bash
GEMINI_API_KEY=ここにキーを貼る
GEMINI_MODEL=gemini-3.5-flash
```

`GEMINI_API_KEY` の値は文字どおり「ここにキーを貼る」というプレースホルダで、実キーは含まれません。`.example` で終わるテンプレートとして公開するのが正しい運用です。

### キーはサーバー側でのみ扱われる

`lib/gemini.ts:15` で `const apiKey = process.env.GEMINI_API_KEY;` と環境変数から読むだけで、コードのどこにもキー値はハードコードされていません。このコードは `app/api/transcribe/route.ts:7` の `export const runtime = "nodejs";` で Node.js ランタイムの Route Handler として動くため、キーがクライアントへ渡ることはありません。ソース全体を `AIza` / `sk-` / `PRIVATE KEY` 等のパターンでスキャンしても、ハードコードされた鍵は皆無でした。

## push 前に必須の対処 (ブロッカー)

**ブロッカーはありません。** 現在の作業ツリーをそのまま新規公開リポジトリへ commit & push して問題ありません。

## 注意・改善推奨 (cautions)

push 自体は安全ですが、公開前または公開後に対応しておくと良い品質・運用上の項目です。優先度の高い順に記載します。

### 1. `app/layout.tsx:6` — meta description がプレースホルダ "test" のまま

`app/layout.tsx` の `metadata.description` が `"test"` のまま残っています (`title` は `"EchoScribe AI"` と正しい)。

```tsx
export const metadata: Metadata = {
  title: "EchoScribe AI",
  description: "test",
};
```

セキュリティ上の危険はありませんが、デプロイすると全ページに `<meta name="description" content="test">` として出力され、検索結果や SNS プレビューに "test" が表示されます。公開前に実際の説明へ置き換えてください。

**推奨対応:** `description` を README のタグライン相当 (例: `"ポッドキャスト音声をアップロードして配信・ブログ用 Markdown を書き起こす"`) に修正する。

### 2. `app/api/transcribe/route.ts` — レート制限・サイズ上限は追加済み。ただし認証は未実装

`POST /api/transcribe` は、リクエストが通れば `transcribeAudio()` が呼ばれ、オーナーの `GEMINI_API_KEY` で有料の Gemini File API / `generateContent` が実行されます。現在は次の簡易ガードが実装されています（いずれも環境変数で調整可能）。

- **レート制限**: IP 単位で `RATE_LIMIT_WINDOW_MS`（既定 60 秒）の間に `RATE_LIMIT_MAX`（既定 5）回まで。超過時は `429` を返す（`lib/rateLimit.ts`）。
- **サイズ上限**: `MAX_UPLOAD_MB`（既定 250MB）を超えるファイルは `413` で拒否。
- MIME タイプの前方一致チェック (`mimeType.startsWith("audio/")`)。

ただし**認証は依然として未実装**です。また、レート制限カウンタは**プロセスメモリ保持のため単一インスタンス運用向け**で、複数インスタンス／サーバーレスではインスタンスごとに別カウンタになり厳密には効きません。

これは「リポジトリを公開すること」の安全性とは別問題です。**コードを GitHub に push するだけなら課金リスクは顕在化しません。** ただし、このコードをそのまま公開ホスティングへ **デプロイ** すると、無認証である以上、URL を知る第三者が（レート制限の範囲内とはいえ）オーナーのキーで課金を発生させられます (DoW = Denial of Wallet)。後述のとおり `next.config.mjs` の `bodySizeLimit=512mb` と `maxDuration=300` (5分) が組み合わさるため、1 リクエストあたりのコストも大きくなり得ます。

**推奨対応:** 公開運用する場合は、上記に加えて (1) 認証 / API トークンを `route.ts` に追加し、(2) サーバーレスで運用するならレート制限を Upstash 等の共有ストアベースへ差し替える。

### 3. `lib/gemini.ts:12` — デフォルトモデル名 `gemini-3.5-flash` が実在しない可能性

`lib/gemini.ts:12` のデフォルトモデルは次のとおりです。

```ts
const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash";
```

`.env.local.example` / README / CLAUDE.md でも一貫して `gemini-3.5-flash` を既定として記載していますが、Google の公開モデルラインにこの名称は存在しない可能性が高いです (実在は `gemini-2.5-flash` / `gemini-2.5-pro` / `gemini-3-pro` 系)。セキュリティの問題ではありませんが、`GEMINI_MODEL` を指定せずに clone してそのまま起動した新規ユーザーが、実在しないモデル指定で実行時エラーに遭う恐れがあります。

**推奨対応:** 既定値を実在するモデル (例: `gemini-2.5-flash`) に修正し、`.env.local.example` / README / CLAUDE.md の記述も合わせる。

### 4. `CLAUDE.md` が公開される

`CLAUDE.md` は `.gitignore` に記載がないため、トラッキングされて公開されます。内容は概要・コマンド・アーキテクチャ・規約などの開発メモのみで、鍵・内部 URL・個人情報といった機密は含まれておらず、**そのまま公開して支障はありません。**

**推奨対応 (任意):** エージェント向けの内部ガイダンスを公開したくないポリシーがある場合のみ、`.gitignore` に `CLAUDE.md` を追加する。

### 5. `next.config.mjs` の `bodySizeLimit = "512mb"` を本番に流用しない

`next.config.mjs` はボディ上限を 512mb まで緩めています。コメントどおり「ローカル実行向け」の意図的な設定です。

```js
// 長尺音声のアップロードに耐えるようボディ上限を緩める（ローカル実行向け）
experimental: {
  serverActions: { bodySizeLimit: "512mb" },
},
```

設定ミスではありませんが、閲覧者がこれを本番設定としてコピーすると、上記の無認証エンドポイントと組み合わさってメモリ枯渇・コスト増の温床になり得ます。

**推奨対応:** コメントが付いているので現状維持で可。「ローカル実行向け・本番設定として流用しない」旨の注意書きを README / 設定の近くに目立つ形で残す。

### 6. ビルド成果物の混入を最初の push 前に目視確認する

`tsconfig.tsbuildinfo` と `next-env.d.ts` はディスク上に存在しますが、それぞれ `.gitignore` の `*.tsbuildinfo` と `next-env.d.ts` にマッチするため **コミットされません** (`ls` と `.gitignore` の突き合わせで確認済み)。

**推奨対応:** 最初の push 前に `git add -A` のあと `git status` を実行し、これらの成果物や (将来作る可能性のある) `.env.local` が誤って追跡対象に入っていないことを目視確認する。

## 公開運用 (デプロイ) 時の追加注意

push そのものは安全ですが、**公開ホスティングへデプロイする** 段階では別途リスクが顕在化します。最重要は上記 cautions #2 です。

- レート制限（IP 単位）とサイズ上限は実装済みですが、`app/api/transcribe/route.ts` は**依然として無認証**のため、デプロイ URL を知る第三者がレート制限の範囲内でオーナーの `GEMINI_API_KEY` を使えます。
- レート制限はインメモリ実装のため、サーバーレス／複数インスタンスでは厳密に効きません（共有ストアへの差し替えが必要）。
- `bodySizeLimit=512mb` (`next.config.mjs`) と `maxDuration=300` (`route.ts`) により、1 リクエストの処理量・実行時間・コストが大きくなり得ます（サイズ上限 `MAX_UPLOAD_MB` で緩和可能）。
- デプロイ先 (例: Vercel) では実行時間上限がプランに依存し、`maxDuration=300` どおりに動かないことがあります。長尺音声はローカルや Cloud Run 等での実行が安全です。

**公開デプロイの前に、最低限、認証を追加してください**（レート制限・サイズ上限は導入済みだが、サーバーレスではレート制限を共有ストアベースへ差し替えること）。

## push 前チェックリスト

- [ ] `git init` 後、`git add -A` してから **`git status` を実行**し、追跡されるのが前述の 18 ファイルのみであることを確認した (`tsconfig.tsbuildinfo` / `next-env.d.ts` / `.env.local` が含まれていないこと)。
- [ ] 実際の `.env.local` を作成していないこと、または作成済みなら無視されていることを確認した (`git check-ignore .env.local` が出力を返す)。
- [ ] `app/layout.tsx` の `metadata.description` を `"test"` から実際の説明へ修正した。
- [ ] `lib/gemini.ts` の既定モデルを実在するモデル名に修正し、`.env.local.example` / README / CLAUDE.md の記述も合わせた。
- [ ] (公開デプロイする場合) `app/api/transcribe/route.ts` に**認証**を追加した（レート制限・サイズ上限は導入済み。サーバーレスならレート制限を共有ストアへ差し替える）。
- [ ] (任意) 内部ドキュメントを公開したくない場合は `.gitignore` に `CLAUDE.md` を追加した。
- [ ] (任意・将来用) `.gitignore` に `.vercel` / `*.log` / `.vscode` 等を予防的に追記した。

すべて確認できれば、新規の公開リポジトリへ安全に commit & push できます。
