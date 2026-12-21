# 出走予定テンプレートの読み込み Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 出走管理タブで、貼り付けた出走予定テンプレートを確認の表に出し、問題の無い行を出走予定として登録できるようにする。

**Architecture:** すべて `ori_uma_manager.html` の中（1ファイル構成を守る）。読み取り（文字列→ブロック）と照合（ブロック→行と問題）は画面に触らない関数にして、Node の自動テストで確かめる。画面は折りたたみ欄＋確認の表で、登録は既存の `save()` を1回だけ呼ぶ。

**Tech Stack:** 素の HTML/JS（ライブラリなし）。テストは Node.js の `vm` で `<script>` を動かす（`ori-uma-results/tests/run-tests.mjs` と同じやり方、追加インストールなし）。

**Spec:** `docs/superpowers/specs/2026-12-21-entry-template-import-design.md`

## Global Constraints
- 保存名 `ori-uma-manager-v2` と保存データの形（`entries` の項目 `id,charId,turn,type,race,note,sourceUrl,cancelled`）は変えない。
- 手入力の「出走予定を登録」のメッセージ文面と止まる順番は変えない。
- 作業は `claude/entry-template-import` ブランチ。`main` への取り込みはユーザーの返事の後。
- 画面の色は既存のクラス（`.card` `.notice` `.muted` `.danger` など）を使う。

## Review Focus
- 同じ人の行を2件貼り、同じターン → 2件目が「同じターンに登録済みです」になる（Task 3 のテスト）。
- 全角数字の時期「２月前半」・名前の前後の全角空白 → 一致として扱う（Task 2/3 のテスト）。
- 【備考】が複数行 → 次の【…】行の前までを改行つきで備考にする（Task 2 のテスト）。
- 同じ名前のターンが2つある時期 → あいまいとしてエラー（Task 3 のテスト）。
- 「元に戻す」1回で読み込んだ全件が消える（Task 4 のブラウザ確認）。

---

### Task 1: テストの土台と、登録の確認処理の取り出し

**Files:**
- Create: `tests/run-tests.mjs`
- Modify: `ori_uma_manager.html`（`addEntry` の onclick）

**Interfaces:**
- Produces: `entryRuleProblem(entries, character, turn, type, race) -> string`（問題なしは `''`）。`entries` は確かめる相手の出走予定の配列（取消済みは中で除く）。確認の順番は今の onclick と同じ：NPC → 同じターン → レース名空 → 海外事前申請 → 海外上限 → 連続出走上限。
- Produces: テストの `loadApp(storage)` → `{ctx, run(code), errors}`。

- [ ] Step 1: `tests/run-tests.mjs` に、偽の画面部品で本体の `<script>` を動かす `loadApp` と、「空のデータで起動できる」テストを書き、`node tests/run-tests.mjs` で通るまで偽部品を足す。
- [ ] Step 2: `entryRuleProblem` のテスト（NPC／同じターン／海外未申請／海外上限2件／連続上限2で3連続）を書き、失敗を確かめる。
- [ ] Step 3: onclick の中の確認を `entryRuleProblem` に移し、onclick は `alert(p)` するだけにする。
- [ ] Step 4: テストが通ることを確かめる（`失敗 0件`、終了コード0）。
- [ ] Step 5: Commit。

### Task 2: テンプレートの読み取り

**Interfaces:**
- Produces: `parseEntryTemplates(text) -> {blocks:[{line, name, period, race, note, sourceUrl}], errors:[string]}`（`sourceUrl` は【申請元】【参考URL】【URL】の行、無ければ `''`）。
  - 【出走者】の行から次の【出走者】の前までを1ブロック。見出しは `【出走者】【時期】【出走レース名】【備考】`（`【レース名】` も出走レース名として読む）。見出しの後ろの値は前後の空白を除く。
  - 【備考】は次の【…】行の前まで複数行。
  - 【出走者】が1つも無い → errors に「【出走者】の行が見つかりません」。
  - テンプレートの前の文や、知らない【…】行は無視。

- [ ] Step 1: テスト：例の1件、2件続き、備考2行、【出走者】なし、全角空白つき。
- [ ] Step 2: 失敗を確かめる → 実装 → 通す → Commit。

### Task 3: 照合（名前・時期・区分・確認）

**Interfaces:**
- Consumes: `parseEntryTemplates`、`entryRuleProblem`、既存の `turns()`、`getTargets()`、`db.characters`。
- Produces: `resolveEntryTemplateRows(blocks, choices) -> [{line, name, period, race, note, sourceUrl, charId, turn, type, needsType, problem}]`。
  - `choices` は `{types:{[行番号]:'対象外レース'|'海外レース'}, urls:{[行番号]:string}, commonUrl:string}`。URLは `urls[行]`→ブロックの `sourceUrl`→`commonUrl` の順で最初の空でないもの。空でなく `safeSourceUrl` が `''` なら problem「参考URLは http:// または https:// から始まるURLを入力してください」。
  - 名前：`normName(s)=s.normalize('NFKC').replace(/\s+/g,'')` で一致するキャラクター。0人→「登録されていないキャラクターです」、2人以上→「同じ名前のキャラクターが複数あります」。
  - 時期：`turns()` の `name` を同じ正規化で比べる。0件→「ターン名称に「…」がありません」、2件以上→「「…」という名前のターンが複数あります」。
  - レース名が対象レースと一致→`type='対象レース'`。開催ターンが違う→「対象レース「…」は「（ターン名）」の開催です」。一致しない→ `typeChoices` の値、無ければ `needsType=true`・problem「区分を選んでください」。
  - 上の問題が無い行は `entryRuleProblem(db.entries＋それより上の問題なし行, …)` で確かめる。

- [ ] Step 1: テスト：例の行（区分未選択→needsType）、海外を選んで事前申請なし→海外の文面、対象レース一致・ターン違い、名前なし、全角「２月前半」、同じ人・同じターン2件、同名ターン2つ、【申請元】の読み取り、共通URLが空の行にだけ入る、`ftp://` は問題になる。
- [ ] Step 2: 失敗を確かめる → 実装 → 通す → Commit。

### Task 4: 画面と登録

**Files:** `ori_uma_manager.html`（出走管理の `addEntry` の下に `<details class="card" id="entryTemplateImport">`）、使い方（?）に1項目。

**Interfaces:**
- Consumes: Task 2/3。
- Produces: `registerEntryTemplateRows(rows) -> {added:number, skipped:number}`：問題なし行を手入力と同じ形で `db.entries.push`、開催ログ「出走申請」と `createStreakAchievementLog`、最後に `save()` を1回。

- [ ] Step 1: テスト：`registerEntryTemplateRows` で2件登録→entries+2、logs に出走申請2件、問題行は入らない。
- [ ] Step 2: 実装：欄（貼り付け欄・「読み取る」）、「まとめて入れる申請元URL」欄、確認の表（区分の選択は `select`、行ごとのURL欄、どちらも変えたら照合し直して表を描き直す）、「登録する」（区分未選択があれば止める／問題行は件数と理由を confirm で知らせてから）、「やめる」。登録後は貼り付け欄と表を空にし、結果を alert。
- [ ] Step 3: テストを通す → Commit。

### Task 5: ブラウザで確かめて資料を直す

- [ ] Step 1: ブラウザで、キャラクター・ターン名称を用意して例のテンプレートを読み込み、表示・登録・「元に戻す」・手入力の登録がこれまで通りかを確かめる。
- [ ] Step 2: `docs/保守手順書.md` の出走管理チェックリストに1行、README のテスト実行方法を追記（更新履歴は `main` へ取り込むときに書く）。
- [ ] Step 3: テストを通す → Commit。
