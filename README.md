# エンジニアと経営者の対話ブリッジ

エンジニアと経営者の相談を、AIが相手の言葉に変換するアプリです。相談は GitHub の Issue として登録され、変換結果はコメントで返ります。

- デモページ: https://rimgo.github.io/engineer-executive-bridge/
- 対応するAI: Claude(Anthropic)、Gemini(Google)
- 相談を登録する: [技術から経営へ](../../issues/new?template=tech-to-exec.yml) / [経営から技術へ](../../issues/new?template=exec-to-tech.yml)

## 何をするか

会話がかみ合わない原因の多くは、資料の形式にあります。技術の資料は「どう作るか」に、経営の資料は「何を決めるか」に答える形で書かれるためです。このアプリは、書き手の言葉を受け手の問いに答える形へ書き直します。

AIは相手の代わりに答えません。行うのは次の3つです。

1. **変換**: 相談を、相手が判断や設計に使える1枚に書き直す
2. **質問**: 足りない情報を、書き手への確認事項として返す
3. **照合**: 受け手が言い直した理解を、元の相談と比べてずれを指摘する

## 使い方

1. 上のリンクから、向きに合った書式で Issue を登録します。
2. 1分ほどで、AIの変換結果がコメントで返ります。
3. 受け手は、コメントの先頭に次の指示を付けて返信します。

| 指示 | 働き |
|---|---|
| `/reply 本文`(`/返信`) | 受け手の返事を、書き手の言葉に変換する |
| `/check 本文`(`/確認`) | 受け手が言い直した理解を、元の相談と照合する |
| `/retry`(`/再変換`) | 相談の本文を直したあと、変換をやり直す |

## 設定

### 1. APIキーを登録する

Settings → Secrets and variables → Actions → New repository secret で、次のどちらか、または両方を登録します。

| 名前 | 値 |
|---|---|
| `ANTHROPIC_API_KEY` | Claude API のキー |
| `GEMINI_API_KEY` | Gemini API のキー(Google AI Studio で発行) |

両方を登録した場合は Claude を先に使い、呼び出しに失敗したときだけ Gemini に切り替えます。順序は変数 `BRIDGE_PROVIDER` で変えられます。どのAIが変換したかは、返信の末尾に表示されます。

キーは Secrets にだけ置き、ファイルや Issue には書かないでください。

### 2. デモページを公開する

Settings → Pages で、Source を「Deploy from a branch」、Branch を `main` の `/docs` にします。

### 3. 必要に応じて変数を設定する

Settings → Secrets and variables → Actions → Variables で設定します。すべて省略できます。

| 名前 | 既定 | 意味 |
|---|---|---|
| `BRIDGE_PROVIDER` | 未設定 | 先に使うAI。`anthropic` または `gemini`。未設定ならキーがあるものを Claude、Gemini の順に使う |
| `BRIDGE_MODEL` | Claude は `claude-sonnet-5-5`、Gemini は `gemini-3.5-flash` | 変換に使うモデル。名前が `claude` で始まれば Claude、`gemini` で始まれば Gemini に適用される |
| `BRIDGE_ALLOW_PUBLIC` | 未設定 | `true` にすると、誰の相談でも変換する |

## 費用と安全のための制限

- 既定では、リポジトリの管理者と協力者の相談だけを変換します。公開リポジトリで誰でも Issue を登録できるため、第三者の投稿で API の費用が発生するのを防ぐ設定です。体験会などで開放するときだけ `BRIDGE_ALLOW_PUBLIC` を `true` にしてください。
- ワークフローの権限は、Issue への書き込みとリポジトリの読み取りだけです。AIの出力はコメントとして投稿されるだけで、コードやファイルは変更されません。
- 相談の本文は、登録したキーのAI事業者(Anthropic または Google)に送信されます。指示ではなく変換対象のデータとして渡します。本文に命令文が書かれていても従わないよう指示していますが、完全には防げません。出力は必ず人が確認してください。
- 公開リポジトリです。社外秘の情報、個人情報、実在の金額は登録しないでください。社内で使う場合は、非公開リポジトリに複製してください。

## 構成

```
.github/ISSUE_TEMPLATE/   相談の入力書式(2方向)
.github/workflows/        Issue とコメントをきっかけに動くワークフロー
scripts/translate.mjs     変換の本体(依存パッケージなし)
prompts/                  AIに渡す変換の規則(文章で書かれており、編集できる)
docs/                     デモページとサンプル
```

変換の規則を変えたいときは、`prompts` フォルダの文章を直してください。コードの変更は要りません。

## 手元で試す

AIを呼ばずに、AIへ渡す文面だけを確認できます。

```sh
echo '{"issue":{"number":1,"title":"[技術→経営] 試験","body":"応答を30%短縮。12人月。","labels":[],"author_association":"OWNER"},"sender":{"type":"User"}}' > /tmp/event.json
DRY_RUN=1 GITHUB_EVENT_PATH=/tmp/event.json GITHUB_REPOSITORY=RimgO/engineer-executive-bridge node scripts/translate.mjs
```

## 背景

変換の規則は、製造業のエンジニア出身経営者8人の経歴分析と、原価企画、品質機能展開、方針管理、A3報告書といった既存の手法をもとに整理したものです。

Created by RinK ・ MIT License
