# manager-app

Obsidian vault の `Manager/`（manager = Claude Code が管理するタスク・メッセージ・ブリーフ）をダッシュボード 1 枚で見ながら、埋め込んだターミナルの claude と話すデスクトップアプリ。Electrobun 2（Hutch）製。

## 画面

- **左: ダッシュボード** — 自己改善（開閉式。既定は畳む。状態は localStorage の `folded`）/ WBS（ガントチャート、今日の 2 日前〜2 週間先、土日と祝日は斜線）/ エージェント / 今日のブリーフ（予定を縦のタイムライン、その下にブリーフの抜粋）/ 実行状況（mgr / sub mgr / worker。「活動」は今日の全区間を新しい順に出し、多いときは枠の中でスクロール）/ 動いているもの。カードの並びは下の「カードの並べ替え」。
- **祝日** — holidays-jp API（https://holidays-jp.github.io/api/v1/date.json）から 1 日 1 回取り、userData の `holidays.json` に控える。営業日の計算（準備の期限など）にも使う。
- **ファイル・URL** — 各セッションとワーカーの記録から、出てきたファイル（Read / Write / Edit と本文中のパス）と URL を拾い、実行状況のその mgr / sub mgr / worker の下に並べる（読んだ / 書いた / 直した / 開いた / 言及、ファイル名とタイトル）。md はアプリ内のタブで、ほかのファイルは既定のアプリで、URL はブラウザで開く。
- **ノートのタブ** — ダッシュボードの右上のタブで、ダッシュボードと開いたノートを切り替える（Esc でダッシュボードへ）。vault 外の md（ホーム配下）も開ける。
- **実行状況** — 各タブのセッションが呼んだサブエージェント（ワーカー）を `~/.claude/projects/<cwd>/<session>/subagents/` から 2 秒ごとに読み、種類・依頼内容・状態・直近のツールを出す。状態は 作業中 / 完了（`agent-<id>.meta.json` の `finished: true`）/ 失敗・止めた（親の `<session>.jsonl` の queue-operation にある task-notification の `<status>failed</status>` / `<status>killed</status>`、meta の `stoppedByUser`）/ 止まっている（どれでもなく 5 分更新なし）。親の jsonl は前回の続きだけ読む。ノートは盤面の上に重ねて開く（Esc で戻る）。
- **実行状況の自動開閉** — セッション（mgr / システム / sub mgr）の行は、会話が続いている間は中身（ファイル・URL と worker）を開き、途切れたら畳んで数だけ出す。会話中 = worker が作業中、または claude が動いていて出力中か最後の出力から 10 分以内（`RUN_ACTIVE_MS`、`src/mainview/runs-fold.ts`。テストあり）。左の ▾ / ▸ で手でも開閉でき、手で変えたものは次に会話中かどうかが変わるまで自動で戻さない（自動は始まった・途切れた瞬間だけ効く）。worker の帯のチップから来たときは開く。開閉と最後の出力の時刻は localStorage の `runsFold` / `runsBusyAt` に保ち、再描画・再読み込みのあとも保つ（保存できなくても動く）。最後の出力の時刻は画面側で TermInfo の `active` の変わり目から取るので、画面を開く前の出力は数えない。
- **右: ターミナル** — 普通の `claude` を PTY で動かし、xterm.js で表示する。スラッシュコマンド・skill・許可の確認はいつもどおり使える。タブで mgr・システム・自己改善・sub mgr を切り替える。ターミナルの上には今のレイヤー（mgr / sub mgr のタイトルなど）のラベルを常に出し、worker がいるときはその下にチップを横に並べる。
- **配置** — 既定はターミナルが右、ダッシュボード:ターミナル = 7:3。境界はドラッグで変えられ、ダブルクリックで 7:3 に戻る（どちらも最小幅を割らず、ターミナルは幅の変化に合わせて合わせ直す。計算は `src/mainview/layout.ts`、テストあり）。ターミナルは右固定（下に置く切り替えは廃止。古い localStorage の `termSide` は読まない）。
- **文字の大きさ** — ⌘- で小さく、⌘⇧- で大きく（⌘= でも大きく）、⌘0 で既定の 11px に戻す。フォントは JetBrainsMono Nerd Font Mono。
- **選んだ文を入力欄へ** — ノートやブリーフの文を選ぶと「付箋にして話す」が出る。`[参照] ファイル › 見出し` と引用を、いま開いているターミナルの入力欄に貼る（送信はしない）。「話す」ボタンも同じ。
- **エージェントの設定** — 「エージェント」カードの worker（`.claude/agents/*.md`）の行で、model（sonnet / opus / haiku / inherit。既に別の値があれば選択肢に残す）と effort（未指定 / low / medium / high / xhigh / max）をドロップダウンで変える。選ぶとすぐ、その定義ファイルの frontmatter の `model` / `effort` の行だけを書き換える（他の行・本文・改行コードは変えない。未指定は `effort` 行を消す、行がなければ `model` の直後に足す）。書く前にファイルの更新時刻を確かめ、画面を読んだあとに別で更新されていたら書かずに断る。tmp → rename で書き、書き込み先は `Manager/.claude/agents/` 直下の `*.md` に限る（`src/bun/agent-config.ts`、テストあり。RPC は `saveAgent`、選択肢は `src/shared/agent-options.ts`）。変更は次に起動する worker から有効（動いている worker は変わらない）。対話（mgr・sub mgr）と定期実行の行は表示だけで、ここからは変えない。
- **ターミナルの読み取りミラーカード** — 縦タブのターミナル（mgr / sub mgr / システム）をダッシュボードへドラッグ＆ドロップすると、そのセッションの出力の下の十数行を読み取り専用で見せるカードになる（入力なし。クリックまたは「本タブで開く」で本タブへ）。pty と同じ大きさの xterm に、bun が控えている出力（RPC `termMirror`。起動も大きさの変更もしない）と以後の出力（`termData`）を流し込み、下の部分だけを見せる。大きさが変わっていたり閉じられたりした場合は 30 秒ごと・前面に戻ったときに読み直し、閉じられていれば「見つからない」を出す。カード ID は `term:<ターミナル id>`、同じセッションは 1 枚、× で閉じる、開いている一覧は localStorage の `boardLayout.terms` に保ち再起動後も復元する（src/bun の変更を含むのでアプリの再起動が必要）。
- **mgr 専用 GUI（関係図）** — mgr のタブだけが持つ画面。⌘J の順は **GUI → Claude → Shell → File**（mgr 以外は従来どおり Claude → Shell → File）。mgr の既定は GUI（Claude を選ぶと localStorage の `mgrClaude` に覚える）。縦長 1 画面で、上部バー（対応待ち・作業中・失敗/停滞の件数、外部書き込みの承認台帳 = Sheets の残り日数と取り消し）→ 関係図（mgr 上端、sub mgr・worker・ジョブをノードに。状態は形・色・動き・進捗リング、人待ちはバッジ + 脈動、停滞したタスクは点線リング、ジョブの失敗・時刻を過ぎても未実行は赤、handoff を届けた直後は辺に点が流れる。完了・待機が多いときは「+N」に畳む）→ ノードを押したときだけ最小のカード（見出し 1 行・選択肢・自由入力・「詳しく」で奥。回答は ask の回答経路、許可確認は「タブを開く」）→ 下端に mgr への入力欄。判定・配置・畳みは `src/mainview/mgr-gui-model.ts`（純関数・テストあり）、描画は `mgr-gui.ts`、スタイルは `mgr-gui.css`（分けてある）。縦タブの領域は既定で隠し、dock ヘッダーの「タブ」で開閉する（localStorage の `vtabsHidden`。sub mgr のタブを開くと一時的に出る）。mgr から sub mgr への handoff では、sub mgr のタブを前に出さず静かに届ける（toast と辺の動きで知らせる）。mgr の発言の構造化描画は未実装（会話はターミナルで見る）。RPC `approvals` / `approvalRevoke` を足したのでアプリの再起動が必要。
- **人への構造化した問い（ask）** — セッションが人に問うとき `state/ui/ask-<YYYYMMDD-HHMMSS>.json`（質問・選択肢・自由回答可）を書く。アプリが 2 秒ごとに読み、該当セッションの縦タブに「!」（複数は件数）を出し、押すと回答ポップ（質問・選択肢・自由回答・前後の問い）が開く。回答は `handoff-*-ask.json` を書いて既存の配達で、そのセッションに「人の発言」（`[人の回答] 質問: … 回答: …`）として貼る（`src/bun/ask.ts`、RPC `asks` / `askAnswer`、push `asksChanged`。純関数は `src/shared/ask.ts`）。日付またぎ・12 時間超・期限切れの open は messages/（kind=確認）へ移す。書き忘れの検出（Stop hook）は vault の `scripts/hooks/ask-guard.ts`、設計は vault の `drafts/mgr-gui/ask-protocol.md`。src/bun の変更を含むのでアプリの再起動が必要。
- **md カード** — md ファイルをダッシュボードへドラッグ＆ドロップすると、その内容を読み取り専用のカードで表示する（File タブの行・Finder・ターミナルで選んだパスなど。`.md` の絶対パスだけ受ける。`src/mainview/drop.ts` の既存のパス取り出しを再利用）。md を開いたタブ（上のタブ列）もドラッグ元になり、ダッシュボードへ落とすと同じ md カードになる（元のタブは残る。ダッシュボードが見えているときに落とす）。ドロップ位置は並べ替えと同じ置き先の判定（行の中ほど = 左右、縁・行間 = 新しい行）で、カード ID は `md:<パス>`。同じファイルは 1 枚（再ドロップは位置を変える）。表示は既存の md 描画（見出し・表・コード・リンク。HTML は無害化）で、frontmatter は折りたたみ。更新は 30 秒ごと・前面に戻ったときに読み直す。見出しの × で閉じる、「タブで開く」で従来のタブ。ファイルが無いときは「見つからない」を表示して閉じられる。開いている md は localStorage の `boardLayout`（`md` にパスの配列、並びは rows に同じ ID）に保ち、再起動後も復元する。読み取りは既存の md オープンと同じ規則（~ 以下の .md）。 編集: vault 内の md のカードは見出しの「編集」で編集モード（生の本文の textarea）になり、⌘S（または保存ボタン）で保存、Esc・取消で閉じる。保存前にディスクの更新時刻が読み込み時と同じか確認し、変わっていれば上書きせず警告する（一時ファイルに書いて rename、ノートは作らない、vault 外を指すリンクは不可）。vault 外の md は読み取りのみ（編集ボタンなし）。編集中は盤面の再描画と自動の再読み込みを止める。RPC `readMdRaw` / `saveMd`（`src/bun/mdsave.ts`、アプリの再起動が必要）。
- **タイムブロック** — タイムラインの列「タイムブロック」で、今日の DailyNote（`<vault>/DailyNote/YYYY-MM-DD.md`、Manager/ の兄弟）の `## Goal` 見出しの配下に `- [ ] 13:15 - 13:35 [[ノート名]]` の行を作る・変える・消す（`src/shared/timeblock.ts` の純関数、`src/bun/dailynote.ts` の読み書き、RPC `timeblocks` / `timeblockEdit`。テストあり）。空き時間のドラッグで新規（タイトルを入れて Enter）、ブロックのドラッグで移動、下端で終了時刻（15 分刻み）、ダブルクリックでタイトル、×を 2 回押して削除。カレンダーの予定のうち DailyNote にまだ無いものは点線の「提案」ブロックで出て、クリックすると `261130 予定名`（先頭に yymmdd）で確定する。入力欄は時刻（15 分刻みの select）・ノート・見出しの 3 つで、書き出しは `[[ノート#見出し]]`（見出しなしは `[[ノート]]`、`|別名` は保つ）。ノート欄は「今日の Goal のノート + 直近に使ったノート」から絞り込み（↑↓・Tab・Enter）、新規の初期値は直前のノート。見出し欄は選んだノートの既存の見出しが候補（RPC `noteHeadings` が Obsidian の規則で vault から探して読むだけ。ノートは作らない）。ブロックは「ノート › 見出し」の表示で、同じノートは同じ色。提案の確定も同じ入力欄を通す。ブロックを alt+クリックすると、その `[[ノート#見出し]]` を従来のタブで開く（ノートの解決は noteHeadings と同じ Obsidian の規則。見出しがあればそこへスクロール。未作成なら「見つからない」と表示するだけで作らない。alt+ドラッグでは何も始まらない）。見出し付きで確定・タイトル変更したとき、ノートが vault 内にあって見出しが無ければ、ノート末尾に空行 + `## 見出し` を自動で追記する（追記のみ。ノートは作らない・本文は変えない。同じ見出し（レベル・大文字小文字・前後の空白の差は同一）があれば何もしない。一時ファイル + rename、追記したらトーストで知らせる。追記の失敗で DailyNote の保存は止めない。人の承認 2026-11-30）。行の同定は時刻とノート名で、外で編集されて見つからなければ何も書かず通知する。`- [x]` の行は表示のみ。過去日は読み取りのみ。リンク先のノート本体は作らない（Obsidian の未作成リンクのまま）。Goal 見出しが無い日は最初の見出しの手前に作り、ファイルが無ければ人の DailyNote と同じ見出し構成で作る。vault の guard-write hook は Claude Code のツール呼び出しにだけ効くので、このアプリの書き込みは対象外。
- **タイムラインの実行状況** — 今日のタイムライン（ブリーフ内）の右側のレーンに、活動の記録の区間（タスク / 関連の仕事 / 関係ないこと / 離席）と worker の稼働区間（開始〜終了、作業中は現在時刻まで伸びて強調）を載せる。カテゴリごとに色分け（oklch の L・C を揃えて色相で区別。`src/mainview/timeline-runs.ts`、テストあり）。凡例のチェックボックスで「実行状況」全体とカテゴリごとの表示を切り替える（既定は全部表示。localStorage の `timelineRuns` = `{"show":true,"hidden":[カテゴリ…]}`、壊れた値は既定）。sub mgr のセッションとジョブは開始・終了の時刻を持たないので載せない（「実行状況」カードに残す）。worker の稼働は人の活動ではないので「活動記録」列には含めず、別の列「エージェント稼働」（種別名と所要時間。既定は非表示、凡例の「エージェント稼働を表示」で ON。localStorage の timelineRuns は `{"show":活動記録の表示,"hidden":[…],"agents":bool}`、agents の無い旧い値は非表示に移行）に出す。活動記録のバーは、同じカテゴリで連続・隙間 5 分以内の区間を 1 本にまとめる（別カテゴリが間に挟まれば分ける）。ラベルは「カテゴリ 合計時間」、ポップアップに各区間（時間・アプリ・要約・タスク、上限 15 件）が並び、行をクリックするとその区間の元データへ飛ぶ（バーからポップアップへ移れるよう 250ms の猶予）。まとめたバーのクリックは最長の区間の元データ。バーのクリックは元データへジャンプする（`timeline-jump.ts`。活動: タスクノート > 要約の URL > 要約のファイルパス > 記録元の state/activity/<日>.jsonl。worker: 呼んだ sub mgr のタブ。予定: Meet > メモ等のリンク > calendar/upcoming.md > その日のブリーフ。ジャンプ先が無いバーはクリックできる印を出さず、ポップアップに「元データなし」と理由を出す）。タイムラインの見出しに「◀ 前日 / 今日 / 翌日 ▶」と日付があり、過去日も見られる（`timeline-day.ts`、RPC `dayView`）。予定は calendar/upcoming.md に残っている前日から、活動の記録は state/activity/ にある日付まで遡れる（範囲外は画面に注記）。worker の稼働は直近 12 時間ぶんしか残らないので過去日にはほぼ出ない。タイムラインの縮尺（1 時間の px。`timeline-fit.ts`）は、行の高さが決まっている（固定または 2 枚行の自動）ときカードの高さに収まるよう自動で変わり（基準は表示範囲の 15 時間。16〜64px/時、下限を割るとカード内スクロール）、高さが未固定なら 36px/時。表示範囲は基本 6:00〜21:00。0:00〜24:00 をすべて描き、範囲外はタイムライン枠内の縦スクロールで見る（初期位置は 6:00、スクロール位置は時刻で覚えて描き直しでも保つ）。過去日は現在時刻の線と作業中表現を出さない。表示日は保存せず、再読込で今日に戻る。
- **カードの並べ替え** — ダッシュボードのカード（自己改善 / WBS / 今日のブリーフ / 実行状況 / 動いているもの / エージェント。この順が既定で、1 枚 1 行の縦並び）は、見出しをつかんで動かせる（Trello 風。`src/mainview/board-dnd.ts`、pointer events の自前実装）。配置は「行 × 最大 2 列」のグリッド。1 枚だけの行は常に行いっぱい（全幅。行のリサイズハンドルは絶対配置なので、全幅の指定は `.brow.n1` のクラスで行い :only-child には頼らない）、2 枚の行は左右に並ぶ。5px 動くと始まり、カードが浮いて（影・やや傾き・半透明）、移動先に点線の空きスロットが出る。1 枚だけの行の中ほどに持っていくとその左右に並び（2 列）、行の上下の縁・行の間に持っていくと新しい行になる。3 列目は作れない。2 枚の行は左右の間の縦ハンドル（ホバーで見える）をドラッグして幅の比を変えられる（行ごと・最小 25%・ダブルクリックで 50:50。`src/mainview/board-resize.ts`）。行の左右のカードは高い方に高さを揃える。行の下端（行間）の横ハンドル（ホバーで見える・ns-resize）をドラッグすると行の高さを固定できる（最小 120px・ダブルクリックで自動に戻す。カードの見出しで開閉すると、その行の固定は解けて内容に合わせる。固定した行のはみ出しはカード内スクロール。1 列表示でも有効）。端でオートスクロール、Esc で取り消し。見出しの中のボタン・リンク・入力は動かさない（押すとこれまでどおり開閉）。並びは localStorage の `boardLayout`（`{"v":2,"rows":[[カード ID,…],…],"ratios":{"左ID|右ID":0.6},"heights":{"行のID|…":360}}`。heights は行のカード ID を `|` でつないだキーごとの高さ px（無ければ自動。組み合わせが変わった行の高さは捨てる。1 列に畳んだ行は ID 単独のキーで、カードが存在する間は残る）。ratios は任意（無ければ全部 50:50）で、2 枚の行の組み合わせごとに持つ。D&D で組み合わせが変わった行・2 枚でなくなった行の比は捨て、新しく 2 枚になった行は 50:50 から始まる。旧形式の列配列 `[[左列…],[右列…]]` は読み込み時に行へ自動変換（i 番目どうしを同じ行に組む）。壊れた値は既定、未知の ID は捨て、欠けた ID は末尾に 1 枚 1 行で補う）。盤面の幅が 900px 未満のときは 1 列に畳んで表示し、並べ替えはできない（保存した並びは広げると戻る）。つかんでいる間は盤面の描き直しを止め、離したあとに反映する。並びのモデルと置き先の判定は `board-layout.ts`（テストあり）。
- **アイデアタブ** — ノートのタブの並びの「アイデア」（`src/mainview/ideas-tab.ts`、純関数は `ideas-view.ts`。作りは関係者タブと同じ）。「表」「グラフ」を切り替える（localStorage `ideasTabView`、既定は表）。状態（既定は 新規・温め中。すべて / 各状態も）と route で絞り込む（`ideasStatus` / `ideasRoute`）。表の列はタイトル・状態・route・紐づけ先・source・作成日で、見出しでソート（`ideasSort`、既定は作成日の新しい順）。行（グラフではアイデアのノード）を押すと右に詳細（`## 内容` `## 補完` `## 次の一手`、ノートを開く・話す）。選んだときだけ出て、「閉じる ›」か Esc で閉じる。ダッシュボードにアイデアのカードはない。タスクの「アイデア n」は、1 件ならそのノート、複数ならこのタブをそのタスクの分に絞って開く。
- **タスクの印** — WBS のタスクに、紐づくアイデアの数（1 件ならそのノート、複数ならアイデアタブをそのタスクの分に絞って開く）と「下調べ」（`research/<タスク名>.md` があれば。押すと開く）を小さく出す。
- **先読み** — （夜の下調べは廃止。ファイルがあれば表示するだけ）`state/plan/lookahead.json` から、WBS では推奨開始日に小さな三角（重いものは朱）を出す。
- **シートタブ** — ダッシュボードの隣の固定タブ「シート」。sheet-preview のハブ（`http://localhost:8765/`）を iframe（sandbox は allow-scripts / same-origin / forms / modals / popups）で出す読み取りタブ。ハブはアプリ起動時に `src/bun/sheethub.ts` が自動起動する（`GET 127.0.0.1:8765/api/ping` が `app: "sheet-preview"` ならそのまま、応答なしなら `node ~/.claude/skills/sheet-preview/scripts/serve.ts` を detached で起動、serve.ts が無ければ起動せず案内、8765 が別プロセスなら起動せず「別プロセスで使用中」を案内。失敗はログのみ。起動時に `SHEET_PREVIEW_EXPORT_DIR=<Manager>/exports` を渡すので、シートの「Excel 書き出し」ボタン（ダイアログなし）は `Manager/exports/<名前>-日時.xlsx` に出す。「名前を付けて…」で名前・保存先（`~/Documents/` 配下）を指定。ハブは起動時のコードで動き続けるので、sheet-preview を更新したら `pkill -f sheet-preview/scripts/serve.ts` してアプリを開き直す）。止めるには `src/bun/index.ts` の `void ensureHub(hubDeps);` を消して再ビルド、起動済みの node は `pkill -f sheet-preview/scripts/serve.ts`。開くたび（と画面が再び見えたとき）に `/api/ping` で（bun 側の RPC `sheetHub` 経由）生きているか確かめ、未起動なら iframe を出さずに起動コマンドと「再確認」ボタンを出す。シートタブを見ているあいだの ⌘- / ⌘⇧-（⌘= でも）/ ⌘0（既定の 80% に戻す）は盤面ではなくシートの表示倍率（60〜200%、10% 刻み。倍率はハブ側の localStorage に保存）を変える（iframe 外にフォーカスがあるときは postMessage でハブに伝える。盤面ズームは .sheet-frame の逆数 zoom で打ち消している）。`src/mainview/sheet-tab.ts`、テストあり。
- **判断待ちのバッジ** — 人の判断・入力で止まっているセッション（許可確認・質問（AskUserQuestion）・plan の承認）の縦タブに、朱色の丸い「!」を出す（ツールチップに「判断待ち: 許可確認 / 質問 / 承認」）。ただの待機（idle）は出さない。前面のタブでも、応答するまで出る。検出は主に vault の hook（`scripts/hooks/waiting.ts`。Notification / PreToolUse / PostToolUse / UserPromptSubmit / Stop / SessionEnd で `state/ui/waiting-<ターミナル id>.json` を書く・消す。`MANAGER_UI=1` のセッションだけ）、補助に pty 画面の末尾の目印（`src/bun/waiting.ts` にパターンを集約。出力後に人が入力したら応答済みとみなす）。判断待ちの間は声かけ・handoff・compact を流し込まない（`readyForNudge` が false）。hook は新しく起動したセッションから効く（動いている claude は pty の補助だけ）。
- **縦タブの幅とツールチップ** — 縦タブの左端（ターミナルとの境）をドラッグして幅を変える（120〜480px。ドックが狭いときはターミナル本体に 240px 残す。ダブルクリックで既定の 200px）。値は localStorage の `vtabsW` に保つ。タブにマウスを 300ms 置くと、タイトル全文と補足（役職・タスクのパス）をツールチップで出す（× の上では出さない）。計算は `src/mainview/vtabs.ts`、テストあり。
- **アイデアのグラフ** — アイデアタブの「グラフ」。ノードはアイデア（丸）・紐づくタスク（四角。route=タスク）・目標（ひし形。route=目標）・PJ（輪。`project`）。エッジはアイデア→紐づけ先。配置は固定（上段 = 紐づけ先、中段 = その下にアイデア、下段 = どこにも紐づかない単独のアイデア）。絞り込みはグラフにも効く。ノードのドラッグ、ホイールで拡大縮小、背景のドラッグで移動、ダブルクリックで全体、ホバーで隣だけ強調、アイデアのノードは押すと詳細、ほかは押すとノートを開く。
- **関係者タブ** — ノートのタブの並びの「関係者」（「アイデア」の隣）。`memory/people/` の人物ノートと `memory/pj/`（`type: pj`）の `## 関係者` を読む（書式は vault の `docs/schema.md`「人物ノートとプロジェクトの関係者」）。上のバーで **グラフ ⇄ 表** を切り替え（localStorage の `peopleView`）、プロジェクトのプルダウン（`peoplePj`）と「退役を含む」（`peopleRetired`。既定は隠す）で絞る。グラフ（アイデアのグラフと同じ canvas・操作）は人物（丸。社内 = 青、外部 = 橙、プロジェクトの色の縁取り、退役は薄く）とプロジェクト（四角）、エッジは member_of（所属）・reports_to / commands（矢印）・works_with（破線）・client_of / introduced_by（点線の矢印）。プロジェクトを選ぶとその関係者だけを出し、PJ ノートの commands / reports_to を上から下の階層（commands A -> B は A が上、reports_to A -> B は B が上。循環は後ろ向きの弧を無視、弧のない人は works_with の相手と同じ段、相手がいなければ最下段）に並べ、PJ のノードを最上段に置く（PJ ノートに無い人事上の指揮・報告は細い破線）。ノードか表の行を押すと右に詳細（人物: 社内・外部 / 所属 / 役割 / Slack / Backlog（未登録は「—未登録」、未確認は「未確認」）/ 所属プロジェクトと役割 / 関係 / プロフィール、プロジェクト: 要約の冒頭 / 関係者 / 指揮・報告・協働）と「ノートを開く」「話す」（[参照] を貼る）。表の列は 氏名 / 社内・外部 / 所属 / 役割 / Slack / Backlog / 参加プロジェクト / 更新日（見出しで並べ替え。表は最大 300 行）。**組織の見方**: バーの「プロジェクト / 組織」で別モードに切り替える（`peopleMode`）。組織は `memory/org/` の `type: org` ノート（`parent` で会社→部→課→グループと任意の深さにネスト。書式は schema.md「組織ノート」）で、人物の所属は PJ 参画とは独立（主所属 fm `org` + 兼務 `belongs_to`）。組織モードでは左に組織ツリー（人数 = 配下を含む重複なし、▾▸ で折りたたみ、選ぶと配下・兼務を含めて絞る。`peopleOrg`）が出て、グラフは組織を親→子で上から下・人は主所属の下（兼務は破線）、表の所属列は「会社 / 部 / 課」表記。組織ノートに解決できない `org` の文字列はそのまま表示（ツリーでは「組織ノートなし」）。純関数は `src/mainview/org-view.ts`。タブが見えているときだけ描き、データが変わっていなければ描き直さない。読み込みは `src/bun/people.ts`（`Vault.people()` / `projects()` が `scan()` のたびにディスクから読むので、起動時の再読込にも含まれ、監視は `memory/` の md の変更で動く）、画面は `src/mainview/people-tab.ts`、グラフ・階層レイアウト・表の純関数は `src/mainview/people-view.ts`、テストあり。
- **エージェント** — どんなエージェントがいるかの一覧。対話（mgr / sub mgr（開いているタブの数とタスク名）。役割・モデル・状態）、worker（`Manager/.claude/agents/*.md` の name・description の先頭 1 文・model、`tools` に Write / Edit / Bash がなければ「読むだけ」。いま動いている数）、定期実行（`jobs/*.md` の時刻・曜日・model・前回の結果。無効は薄く）、アプリの見張り（声かけ・活動の記録の有効 / 無効）。押すと定義ファイル（mgr・sub mgr は skill `manager-app`、Clawd くんは `buddy/CLAUDE.md`、見張りは `settings/manager-app.md`）を開く。
- **色分け（大分類と小分類）** — `src/mainview/index.css` 末尾の `--seg-*`（大分類）と `--sub-*`（小分類）で定義（ライト値のあとにダーク値で上書き）。大分類は「カードの左の太い線 + 見出し左の形の印」。色だけに頼らず形と文字でも分かる。朱 `--shu`・緑 `--ok`・WBS 進捗線 `.pline`・予定の `--ev-*` とは別の色。

  | 大分類 | 色 | 印 |
  |---|---|---|
  | 自己改善 | 緑 | ◇ |
  | WBS | 青緑 | ■ |
  | エージェント | 灰青 | ▼ |
  | 今日のブリーフ | 藍 | ◉ |
  | 実行状況 | 黄土 | ⬟ |
  | 動いているもの | 砂 | ◐ |

  | 小分類 | 見分け方 |
  |---|---|
  | WBS | 行頭の内側の線: 親 = 太く濃い、子 = 中、孫以下 = 細く薄い（レイアウトは動かさない） |
  | タスクの印 | アイデア = 桃の枠、下調べ = 青の枠、重い = 破線（`tb-idea` / `tb-research`） |
  | 実行状況の役割 | mgr = 実線、システム・自己改善 = 二重線、sub mgr = 破線、worker = 点線（`rk-main` / `rk-system` / `rk-self` / `rk-task`） |

  クラス名の決定は `src/mainview/seg.ts`（テストは `seg.test.ts`）。
- md ファイルは読むだけ。書き込みは manager（Claude Code）が行い、変更は自動で表示に反映する（`ideas/`・`research/`・`state/plan/*.json` も）。

## タスク：WBS と着手の準備

- 親子は frontmatter の `parent`（親のファイル名）、並びは `wbs`（1 / 1.1 / 1.2 …）。進みは子の完了数か、`## 手順` のチェック数。
- WBS の親行は左の ▾ / ▸ で畳む・開く（Enter / Space でも。`aria-expanded` 付き）。畳むと子も孫以降も隠れる。親行の右の数字は子孫の件数（孫以降を含む、表に出ている行の数）。既定は開いた状態。畳んだ親はタスクのパスで localStorage の `wbsCollapsed` に保ち、再読み込み・ファイル更新による再描画のあとも保つ（保存できない環境でも表示は動き、その場合は毎回開いた状態から）。ロジックは `src/mainview/wbs-fold.ts`（テストあり）。
- WBS には進捗線（イナズマ線）を重ねる。ヘッダーの今日から出て、開いているタスク（done / dropped 以外、畳んで隠れた行は除く）の現在位置（帯の左端〜右端の「進捗」の割合の点）を上から結び、下端の今日に戻る。今日より左は遅れ（朱 `--shu`）、右は先行（緑 `--ok`）、同じなら墨。帯の塗りも同じ進捗。進捗は `progress`（%）→ 子の完了率 → 手順のチェック率 → 0（done は 100）。予定がまだ来ていないタスクは今日のラインを通る。
- WBS の行に sub mgr のタブがあれば、そのタブの色（`tab-color.ts`）を行頭の線に出す。いま開いているタブの行は行全体を薄く塗り、線を太くする（タブを切り替えると追従。sub mgr がない行は色なし）。子は深さ 1 段ごとに 24px 字下げし、縦のガイド線を引く（親の題名は太字）。行とタブの対応・字下げ幅は `src/mainview/wbs-tab.ts`（テストあり）。
- WBS の子は、ファイル名が「親名_子名」でも表示は子の作業名だけ（親名の接頭辞を取る。`wbs-name.ts` の `childLabel`、vault は書き換えない）。作業名の全文はホバー（title）で見える。
- WBS の「作業」列の幅は、ヘッダ「作業」の右端をドラッグして変える（160〜900px、ダブルクリックで既定の 380px）。値は localStorage の `wbsNameW` に保ち、次回も維持する。他の列（日付）は残りの幅を等分のまま。
  - 子を持つ親の線は、自分の進捗ではなく子の実績で決める。開いている子孫の末端（孫以降も再帰）のうち最も遅れている（最も左の）位置に合わせ、親が子より遅れて見えることはない。予定（着手・期限）がなく位置が取れない子、done / dropped の子（子孫ごと）は除き、取れる子が 1 つもなければ親自身の進捗で引く。表示時の計算で、親の `progress` は書き換えない（帯の塗りは親自身の進捗のまま）。親の頂点は塗りつぶしの丸。
  - 進捗線は常に表示し、遅れ・先行で色分けする（切り替えはない）。畳む・再描画・リサイズ（ResizeObserver）で引き直す。読むだけでタスクノートは書かない。ロジックは `src/mainview/wbs-progress.ts`（テストあり）。
- 完了条件・手順・期限がそろうまで本着手しない（`ready: 未定義 / 定義中 / 着手可`）。準備の期限は `prep_due`、空なら着手日の前営業日、それもなければ期限の 3 営業日前。
- ダッシュボードに「今日決めること」「着手の準備」のカードはない（WBS で見る。準備の期限・未回答のメッセージは boot-manager が見る）。詳しくは `Manager/docs/schema.md` の「WBS」「着手の準備」。

## ターミナル（会話を混ぜない）

| タブ | 役割 | 寿命 |
|---|---|---|
| mgr | 人の窓口とルーティング。作業は sub mgr・worker に振る | 日付が変わると新しい会話にする（タブにボタンが出る） |
| 自己改善 | 自己改善 sub mgr = self impl mgr（固定 id `self`、タイトル「自己改善」）。自動 eod（ジョブ `eod`、毎日 3:00 に前日分を非対話で実行）と週次の自己改善（ジョブ `weekly-improve`、土日 4:00。金曜で終わる週のルールを自己判断で棚卸しして減らす方向に直し、ナレッジグラフを整える）の結果の受け取り・retro・改善。業務タスクとシステム改修は扱わない。人の判断が要るものは `messages/`（`from: self`）に起票し、終わったら mgr に `to: main` で返す | ずっと同じ会話（日替わりにしない。× はない） |
| システム | システム改修 sub mgr（固定 id `system`、タイトル「システム改修」）。manager システム自体の改修。実作業は worker `system-engineer` に出し、終わったら mgr に `to: main` で返す | ずっと同じ会話（日替わりにしない。× はない） |
| sub mgr | タスク 1 件の段取り。mgr が引き継ぎで立てる | × で閉じるまで。タスクが done / dropped になれば朝に自動で閉じる（`close_done_submgr`。タスクノートは残る） |

- 1 タブ = 1 つの claude セッション。2 回目以降は `--resume` で続きから。
- **worker の帯** — タブの下に、いまのタブの worker を 1 行のチップ（状態の印・種類・依頼内容）で並べる。いなければ帯は出ない。作業中は青の点滅、完了は 60 秒で消える、失敗（朱）・止めた（灰）はそのタブを見るまで（最長 30 分）、止まっている（黄）は 30 分で消える。ホバーで経過時間と直近のツール。押すとそのタブに切り替え、盤面の実行状況でその worker を目立たせる。ほかのタブには「worker N」のバッジ（いちばん悪い状態の色）を出す。
- 起動時に `--model sonnet` と `--append-system-prompt`（skill `manager-app` を読み込ませる。システムは担当と報告のしかたも書く）を付ける。
- タブの並びは mgr → システム → 自己改善 → タスク（開いた順）で固定。出力や入力があっても動かない（以前は最終活動順で、動いたタブが末尾へ移っていた）。
- 「システム」「自己改善」のタブは常にある。claude はタブを開いたとき、または `to: system` / `to: self` のメッセージが届いたときに立ち上がる。ダッシュボードの「自己改善」カード（自動 eod の最終実行・結果・スキップの有無・判断待ちの提案数と retro 提案数、その下に週次の自己改善の最終実行・結果の 1 行。`jobs/eod.md` と `jobs/weekly-improve.md` の `last_run` / `last_status` / `last_note` と `messages/` の `from: self`、status=提案 の retro から）のボタンでこのタブに入る（会話の埋め込みは作り直しになるので固定タブ + カードにした）。
- 一覧は `Manager/state/ui/sessions.json`（`kind`: main / system / self / task）。mgr は `node scripts/submgr.ts list` / `read <タスク名|system>` で中身を読む。

### ドッキングシェル（claude と切り替えるターミナル）

- ターミナル枠の左上に「Claude | Shell | File」の切り替え。ふだんはシェルは隠れていて、「Shell」か **⌘J** で、いまの claude タブと入れ替わる形で出る。⌘J は Claude → Shell → File → Claude と押すたびに次へ進む（File の入力欄にフォーカスがあっても効く。切り替え後は Shell/Claude は端末、File は一覧にフォーカス）。claude は裏で動き続ける。
- シェルは claude タブごとに 1 つ。初めて出したときに起動する（cwd はそのタブの claude と同じ `Manager/`、`$SHELL -l`、なければ `/bin/zsh`）。タブを切り替えても生きていて、claude タブを閉じる（× / アプリ終了）と一緒に終わる。シェルで `exit` したら「Enter で再開する」と出る。画面のリロードでは、bun が持つ出力（128KB まで）を描き直す。
- シェルの入出力は claude の入力中・出力中の判定（handoff 配信の待ち・自動 compact・声かけ）に混ざらない。claude とは別の部品（`src/bun/shell.ts`、RPC `shellOpen` / `shellInput` / `shellResize` / `shellData`）で動く。スクロールバックは 1500 行。環境変数 `MANAGER_SHELL=1` が付く。
### File タブ（claude の cwd 起点のファイル一覧）

- 起点はそのタブの claude プロセスの cwd（`lsof -a -p <pid> -d cwd -Fn`。取れなければ `Manager/`）。File タブを開いたとき・cwd ボタン・30 秒より古いときの再表示で取り直す（常時ポーリングなし）。タブ（mgr / sub mgr）を切り替えると、そのタブの cwd に追従する。
- Explorer 風（UI の構成は file-explorer-mac〈Apache-2.0〉を参考にした。コードは複製していない）。上にツールバー: 戻る / 進む / 上へ・アドレスバー（パンくずをクリック＝階層へ、余白をクリック＝パス入力。絶対 / `~` / cwd 起点の相対。なければ短くエラー）・cwd に戻る・再読み込み・`.*`（隠しファイル。既定は非表示）。左に**フォルダツリー**（根は 起点 / ホーム / `/`。開くときに子を遅延読み込み。表示中のフォルダまで自動で開き、一覧と同期）。右に一覧（名前 / 更新日時 / 作成日時（birthtime。取れなければ —。ソートでは null が末尾）/ 種類 / サイズ。列見出しでソート、フォルダは常に先。列の境界とツリーとの境界はドラッグで幅を変えられ、ダブルクリックで既定に戻る。localStorage `fileCols`、`file-cols.ts`）。フォルダは単クリックで移動、ファイルは単クリックで選択・ダブルクリックで既定アプリ（ダブルクリックは自前判定。`file-click.ts`）、右クリックで 開く / Finder で表示 / パスをコピー。戻る・上へでは、前にいた場所の選択を復元する。
- アイコンは Claude Mod の filepicker（`~/Documents/github/Claude/Claude.Mod/filepicker`、MIT）と同じ流儀: nvim-web-devicons（MIT、Copyright (c) 2023 nvim-tree。表は `src/mainview/devicons.ts`、ライセンスは `src/mainview/LICENSE.nvim-web-devicons`）を、ファイル名全体 → 長い語尾の順に引き、Nerd Font のグリフで描く（Nerd Font が入っていないと文字化けする。ターミナルと同じ前提）。フォルダは開閉で別グリフ。`src/mainview/file-icons.ts`。
- サイドバーの根は 起点 / `~/`（ホーム）/ `/`。上に**お気に入り**（初期: `~/Downloads` `~/Documents` `~/Desktop` `~/.claude` `~/Documents/work` `~/Documents/github`。初回だけ種まきし、外したものは戻らない。localStorage `fileFavs`、壊れた値は初期値に戻す。存在しないフォルダは薄く出す）。一覧・ツリーのフォルダの右クリック「お気に入りに追加 / 外す」、お気に入り項目の右クリックで外す。クリックでその場所へ移動。`src/mainview/file-favs.ts`。
- キー: ↑↓ Home End 選択、Alt+←/→ 戻る・進む、Enter で開く・入る、Space で `qlmanage -p`（もう一度 Space か Esc で閉じる。別タブへ移っても閉じる）、Backspace で上へ。
- ターミナル（Claude / Shell）の出力のパス（絶対 / `~` / 相対。`path:12` は path だけで解決）は、存在するものだけ下線が出て、**Cmd+クリック**で File タブに切り替わり、該当ディレクトリ（ファイルなら親）で選択される。相対は claude の cwd 起点。検出は `src/shared/path-links.ts`、存在確認は RPC `filesProbe`（cwd は 5 秒、結果は 10 秒キャッシュ）、xterm の link provider は `src/mainview/term-links.ts`。折り返した行をまたぐパスは拾わない。
- 読み取りと open / reveal / qlmanage だけ（削除・移動・書き込みなし）。`src/bun/files.ts`、RPC `filesCwd` / `filesList` / `filesResolve` / `filesReveal` / `filesQuickLook` / `filesQuickLookClose`、画面は `src/mainview/file-tab.ts`（表示用の純関数は `file-format.ts`）。画面側のみの変更なので reload で反映される。

- シェルを出している間にダッシュボードから「貼る」「1 行打つ」（スラッシュコマンド等）をすると、先に claude に戻してから送る。
- 反映には再起動が要る（bun 側の変更）。テスト: `pnpm test`（`src/bun/shell.test.ts`）。
- 無効にする・戻す: `git revert <この機能の commit>`（または `src/mainview/index.html` の `#modes` を消すと切り替えが出なくなり、シェルは一度も起動しない）。シェルを一度も出さなければプロセスは起動しない。

## セッション間メッセージ（handoff）

mgr・sub mgr・システムは、Write ツールで `Manager/state/ui/handoff-<YYYYMMDD-HHMMSS>.json` を書いて互いに送る（`src/bun/handoff.ts` が解釈、`src/bun/hub.ts` が届ける）。

```json
{ "to": "main | system | self | tasks/<名>.md", "from": "mgr | system | self | <sub mgr のタイトル>", "brief": "…", "reply_to": "<任意。to と同じ形式>" }
```

- 従来の `{ "task": "tasks/…md", "brief": "…" }` もそのまま使える（to = task、from = mgr）。
- 本文の先頭に `[<from> から]` を付ける（brief が `[` で始まるなら付けない。`[mgr から: 人の指示]` 互換）。`from` がなければ「不明」。`reply_to` があれば末尾に「返信は state/ui/handoff-*.json の to に <reply_to> を入れて送る」を足す。
- 宛先の claude が動いていなければ、本文を最初の発言にして立ち上げる（タスクの sub mgr はなければタブを作る）。動いていれば、声かけと同じ「送ってよい」条件（下記）を満たすまでファイルを残して待ち、満たしたら貼って送る。同じ宛先にはファイル名順に 1 件ずつ。
- 宛先が不正・タスクノートがない・brief が空・1 分たっても JSON として読めないものは、`Manager/state/ui/handoff-errors.log` に 1 行書いてファイルを消す（`reply_to` が不正なときは本文だけ届けて 1 行残す）。
- 画面: mgr からタスクの sub mgr への引き継ぎは、従来どおりそのタブを前に出す。それ以外（sub mgr から mgr への報告、システムへの依頼など）は「<from> から「<宛先>」に届いた」と知らせるだけで、画面は切り替えない。
- 確かめ方: `pnpm test`（`src/bun/handoff.test.ts`）。

## ファイルのドラッグ＆ドロップ

Finder のファイル（複数可）や、ほかのアプリからのパス・`file://` URL・テキストを落とせる（`src/mainview/drop.ts` / `src/bun/drop.ts`）。ドラッグ中は落とせる先がうっすら光る。ほかの場所に落としても何も起きない（webview がファイルを開かない）。

- **ターミナルのカード** — Terminal.app と同じく、エスケープした絶対パスを空白区切りで、いま見ているタブに貼る（送信しない）。画像のパスも同じ（claude が画像として読む）。パスでないテキストはそのまま貼る。
- **パスの取り方** — WKWebView はドロップされたファイルのローカルパスをページに渡さない。`text/uri-list` に `file://` があればそれを使い、なければドロップの直後にドラッグ用ペーストボードを Swift のヘルパー `native/drag-paths.swift` で読んで、名前と大きさが合うパスを使う。それでも分からない（ほかのアプリから画像を直接ドラッグしたなど）ときは、画面がファイルを読んで Bun に送り、一時ファイル（ターミナルは userData の `drops/`、上限 50MB）に書いてそのパスを使う。
- `drops/` は起動時に 7 日より古いものを消す。

## Ctrl 2 回でアプリを前に出す

**Ctrl を 2 回**（300ms 以内に Ctrl だけを 2 回）押すと、ほかのアプリが前面のとき、このアプリを前に出す。ヘルパーは `native/hotkey.swift`（NSEvent のグローバル監視）。ax-snapshot と同じく起動時に userData の `bin/` にコンパイルして常駐させる。アクセシビリティの権限が要る（ないときは 1 回だけ案内する）。

- 引き継ぎ・セッション間のやりとりは上の「セッション間メッセージ」。worker は mgr / sub mgr が呼ぶサブエージェント。
- サブエージェントは `Manager/.claude/agents/`: `judge`（opus、判断）、`researcher`（sonnet、下調べ）、`builder`（opus、コーディング・資料作成）、`system-engineer`（opus、manager システム自体の改修。システムのタブが呼ぶ）。

## 声かけ（mgr から話しかける）

アプリ（`src/bun/pulse.ts`）が 30 秒ごとにファイルを見て、きっかけがあれば mgr のターミナルに `[manager-app: 声かけ HH:MM] …` という合図を送る。合図を受けた mgr は先に調べたり下書きしたりしてから、人に話しかける。判定は決まった規則だけで行うので、きっかけがない間はトークンを使わない。

- きっかけ（平日・祝日以外の勤務時間内）
  - 始業（人がまだ話しかけていないとき）
  - 会議の 10 分前
  - Meet のある会議が終わって 10 分後
  - 新しい未読メッセージ（優先度 高 はすぐ届ける）
  - 13:30 の昼の確認（準備の期限・締切が来ているタスク）
  - doing のタスクがあるのに 90 分操作がないとき
  - 18:00 の終業
  - 脱線: 活動の記録で「関係ないこと」が `off_task_min`（30 分）続いたとき。なお続けば `off_task_repeat_min`（60 分）後にもう 1 回（1 区切りで最大 2 回）。すぐには言わない
  - 停滞: 同じタスクに `stuck_min`（90 分）いて、そのタスクノートがその間更新されていないとき（skill の「ストッパー」で出力を絞る提案をする）
- 予約: mgr が `state/ui/nudge-*.json`（`{ "at": "15:00", "text": "…" }`）を書くと、その時刻に合図が届く。
- 止まっていた間の取りこぼし（`src/bun/catchup.ts`）: アプリが落ちていた・再起動していた間に過ぎた予約は、再開後の最初の判定で 1 回だけ届ける（`HH:MM` は書いた日の時刻として扱い、10 分以上遅れたら本文に「遅れて届いた」と付ける。届けたらファイルを消し、`pulse.json` にも記録するので重複しない）。止まっていた間に届いた未読メッセージは、起動時に「既にある未読」として黙らせず、勤務時間内に通常どおり 1 回声かけする（30 秒ごとに `pulse-alive.json` へ生存時刻を書き、それより新しいものを拾う）。残った `handoff-*.json`・壁打ちの `feedback-*.json` は、起動後の最初の周回で通常どおり処理する。画面の状態は起動時に vault を読み直す（ファイル監視のイベントには頼らない）。
- 割り込まない: claude の出力が 15 秒止まり、人が最後にキーを打ってから 30 秒たち、入力欄に打ちかけの文字がなく、アプリが 15 秒以内に何も送っておらず、許可の確認が出ていないときだけ送る（`Term.readyForNudge`。セッション間メッセージと定期の compact も同じ条件）。
- 条件は `Manager/settings/manager-app.md` で変えられる。上限は 1 日 12 回で、急がない合図の間は 20 分あける。送ったきっかけは userData の `pulse.json` に記録する。
- 通知: 合図を送ったとき、アプリのウィンドウが前面でなければ macOS の通知も出す（`notify: false` で止める）。

## 会議の自動オープン（`src/bun/meeting-open.ts`）

会議の開始の 5 分前に、`calendar/upcoming.md` の予定の `Meet:` / `Teams:` のリンクを macOS の `open` で開く（ブラウザ / Teams が前に出る。アプリ自身は前に出さない）。開いたら 1 行のトーストで知らせる。声かけ（`nudge`）とは独立した 30 秒ごとの判定。

- 開く: Meet（meet.google.com）か Teams（teams.microsoft.com / teams.live.com）の https リンクがあり、辞退でない予定。未回答も開く（`meeting_open_unanswered: false` で止める）。社内 / 社外は区別しない。
- 開かない: リンクなし（対面だけ）・Zoom など他のリンク・終日・開始を過ぎた予定（起動直後に過去の会議を開かない）。
- 予定が古いとき（ジョブ calendar の `last_status: error` で、その回より前の取得 / 取得の回から 30 分たっても取れていない / ジョブが読めず 6 時間以上前の取得）は何も開かず、「予定が古いので会議を自動で開けない」を 1 日 1 回だけトーストで出す（前面でなければ macOS の通知も）。
- 二重に開かない: 開いた予定（日付・開始・件名・URL）を `Manager/state/ui/meeting-open.json` に残す。日が変わったら前日までの分を消す。
- 設定は `Manager/settings/manager-app.md` の `meeting_open` `meeting_open_before_min`（1〜60）`meeting_open_unanswered`。

## 文脈の compact（`src/bun/compact.ts`）

会話が膨らむと mgr が重くなるので、全タブ（mgr・システム・sub mgr）で 2 段で畳む。設定は `Manager/settings/manager-app.md`。

1. **claude 自身の自動 compact を早める** — claude の起動時の env に `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE`（`autocompact_pct`、既定 60）と `CLAUDE_CODE_AUTO_COMPACT_WINDOW`（`autocompact_window`、既定 200000）を足す。公式 docs（code.claude.com/docs/en/env-vars・model-config）では、前者は「auto-compact window に対して何 % で自動 compact するか」（既定の割合より上げられない）、後者はその窓のトークン数（100K〜1M）。sonnet は 1M の窓で既定では約 967K で畳むので、窓も小さくする（200K × 60% ≒ 12 万トークン）。0 なら渡さない。起動時にだけ効く。
2. **定期の `/compact`** — 1 分ごとに、claude が動いていて「送ってよい」状態のタブのうち、前回の compact（か起動）から `compact_min`（45 分）以上たち、文脈が `compact_tokens`（90000）を超えるものに、残す要点を指示した `/compact …` を送る（1 周 1 タブ、1 タブ 1 日 `compact_max_per_day`（6）回まで、`compact: false` で止める）。
   - 文脈の大きさは `~/.claude/projects/<cwd>/<session>.jsonl` の末尾 1MB で、最後の assistant 行の usage（`input_tokens + cache_read_input_tokens + cache_creation_input_tokens`）。それより後に compact の境目（`compact_boundary`）があれば、その `postTokens`。
   - 指示文: mgr は「未完了のタスクと next_action、人に確認中の事項、sub mgr に渡した依頼と返事待ちの件、決まったこと」、sub mgr は「担当タスクの完了条件・手順・決定・次の一手」、システムは「担当の改修の依頼・完了条件・手順・決定・worker に出した作業と結果・次の一手、mgr への報告待ち」、自己改善は「自動 eod の結果と未処理の提案、承認待ちの retro、人に確認中の事項、直近の改善の決定と次の一手、mgr への報告待ち」を残し、生ログ・ツール出力は捨てる。
   - 回数と最後に送った時刻は userData の `compact.json`。

## 完了した sub mgr の自動クローズ（`src/bun/closer.ts`）

- 日付が変わって最初の周回（アプリ起動後 20 秒、以降 60 秒ごと。朝にアプリを開いていなくても、起動後の最初の周回）で 1 日 1 回、`status` が done / dropped のタスクの sub mgr のタブを、人が × で閉じるのと同じ経路（`Hub.close` と `Shells.close`。claude の終了・タブの削除・`terms.json` と `sessions.json` の更新）で閉じる。同じタスクへの handoff（`to: tasks/<名>.md`）が来れば新しいタブ（新しいセッション）が立つ。
- 閉じない: 固定タブ（mgr・システム改修・自己改善）、タスクノートが読めない・完了でない、子が開いている親（`parent` が自分を指す子に done / dropped でないものがある）。
- 次の周回に回す（その日のうちは 60 秒ごとに再試行）: claude が動いていて、出力中・人が入力中（`readyForNudge` が false）か判断待ち（waiting バッジ）のタブ。
- 疑わしいので閉じずに mgr に知らせる（1 日 1 回だけ）: `updated` が 14 日より古い / `next_action` が空、未送信の handoff（宛先か送り元がそのタスク）、未完了の messages（`task` がそのタスク）。
- 閉じたらトースト（前面でなければ macOS 通知）と、mgr への handoff（`to: main`、`from: system`、1 行）で知らせる。何も閉じず何も疑わしくなければ何も出さない。
- 判定は純関数 `decideClose`（`closer.test.ts`）。記録は userData の `close-done.json`。設定は `settings/manager-app.md` の `close_done_submgr`（false で止める）。

## 活動の記録（脱線・停滞の材料）

`src/bun/activity.ts` と Swift のヘルパー `native/ax-snapshot.swift`。

- `activity_interval_min`（5 分）ごとに、平日の勤務時間内（声かけと同じ時間帯）で、人が操作中のときだけ採る。最後の入力から 5 分以上（`ioreg -c IOHIDSystem` の HIDIdleTime）なら「離席」、画面ロック中も「離席」として中身は読まない。
- 採るもの: 前面アプリの前面ウィンドウの Accessibility ツリーの文字（深さ 40・要素 4000・約 3 秒・合計 4000 字まで）。パスワード欄（AXSecureTextField）は読まない。Electron のアプリ（Slack・VS Code など）は `AXManualAccessibility`、Chrome 系は `AXEnhancedUserInterface` を立ててから読む。アプリ自身が前面のときは読まずに「関連の仕事」とする。
- 生の文字はメモリにだけ持つ。`classify_every_min`（15 分）ごとに未分類の分をまとめて haiku（`claude -p --model haiku --safe-mode --tools "" --strict-mcp-config --no-session-persistence`、作業場は userData の `classify/`）で分類し、`Manager/state/activity/YYYY-MM-DD.jsonl` に区間（`from`・`to`・`label`: task / related / off / idle・`task`・`app`・`summary`）だけを追記する。14 日より古いファイルは消す。分類の材料は today / doing のタスク（名前・next_action・完了条件の先頭）。
- 実行状況の最初の行に、最後の 1 区間を出す。
- `activity: false` で止める。

### ヘルパーのビルドと権限

- アプリは起動時に、ヘルパーの元（バンドルに文字列として同梱）を userData の `bin/ax-snapshot` に `/usr/bin/swiftc` でコンパイルする（元が変わったときだけ）。swiftc がなければ `xcode-select --install`。
- 手で試すとき: `pnpm build:native && native/bin/ax-snapshot`（前面アプリの JSON が出る）。`native/bin/hotkey` は Ctrl を 2 回押すと `summon` を出す。
- アクセシビリティの権限が要る。権限がないとき、画面に 1 回だけ案内を出す。システム設定 > プライバシーとセキュリティ > アクセシビリティで許可する。
  - 配布版: `manager.app` を許可する。
  - `pnpm dev`: ヘルパーはアプリの子プロセスなので、macOS は起動元の「責任のあるアプリ」に権限を問う。ターミナルから `pnpm dev` したなら、そのターミナル（Warp・Terminal・iTerm・VS Code など）を許可する。`manager-dev.app` を許可しても、ターミナルから起動している間は効かない。
  - 許可したらアプリを立ち上げ直す（案内は 1 起動に 1 回）。

## 使い方

```sh
export PATH="$HOME/.hutch/bin:$PATH"
pnpm install          # 依存と bun（devDependencies で 1.4.4 に固定）
pnpm dev              # 起動（hutch electrobun dev）
pnpm typecheck
pnpm test             # 純関数のテスト（bun test src/bun src/mainview）
pnpm build            # 配布用ビルド
```

- アプリ本体の実行時の bun は Electrobun が同梱するもの（PTY は `Bun.spawn` の `terminal`）。pnpm で固定している bun は開発時のスクリプト用。
- Shift+Enter で改行。ターミナルのテキスト選択は、claude がマウスを使っている間は Option を押しながらドラッグ。
- 日本語の幅をそろえたいときは HackGen Console / PlemolJP Console / UDEV Gothic のどれかを入れると自動で使う。

環境変数:

| 変数 | 既定 |
|---|---|
| `MANAGER_DIR` | `~/Documents/Obsidian Vault/Manager` |
| `CLAUDE_PATH` | PATH 上の `claude`、なければ `~/.local/bin/claude` |
| `MANAGER_APP_ROOT` | 開発時のリロードで監視するリポジトリ。既定は dev のアプリの場所（`build/` の上）か起動元のディレクトリ |

### 開発時のリロード

`pnpm dev`（channel が dev）で動かしている間は、画面側の変更をアプリを再起動せずに反映する（`src/bun/dev-reload.ts`）。claude のセッション（mgr / sub mgr）は bun プロセスの子なので、再起動すると全部終わってしまう。それを避けるための仕組み。

- 反映されるもの: `src/mainview/` の ts と `index.html` / `index.css`、`src/shared/`。保存すると bun 側が画面を作り直し（ts は `Bun.build`、html / css はコピー）、WebView だけを `location.reload()` で読み込み直す。テスト（`*.test.ts`）の変更では読み込み直さない。
- 読み込み直しても残るもの: ターミナルは bun 側で動き続ける。画面は開き直したときに直近の出力（1 本 512KB まで）から描き直す。前に出していたターミナル・開いていたノートのタブ・スクロール位置は sessionStorage に控えて戻す（アプリを再起動すると消える）。折りたたみ・分割位置・文字の大きさなどは従来どおり localStorage に残る。
- ビルドに失敗したときは読み込み直さず、トーストとログにエラーを出す。直して保存し直せば反映される。
- 再起動が要るもの: `src/bun/` の変更、`electrobun.config.ts`、依存の追加。この仕組み自体も bun 側にあるので、入れた直後は 1 回の再起動で有効になる。
- 配布用（`pnpm build`、stable / canary）では動かない。
- 公式の `hutch electrobun dev --watch`（hutch.config.ts の `dev`）はアプリごと作り直して再起動する。こちらを使う場合も、`watchIgnore` で `src/mainview/` の変更では再起動しないようにしてある（画面の変更は上の仕組みが反映する）。

アプリ自身の状態（タブとセッション ID）は Electrobun の userData（`terms.json`。声かけの記録は `pulse.json`、定期の compact の記録は `compact.json`）に置く。Manager/ に書くのは、引き継ぎ・予約のファイルを読んで消すとき、届けられなかったメッセージの `state/ui/handoff-errors.log`、`state/ui/sessions.json`、自動で開いた会議の記録（`state/ui/meeting-open.json`）、活動の記録（`state/activity/`）だけ。

## アイコン

- ソース: `assets/icon.svg`（手書き SVG。紺の角丸正方形にカレンダー + チェック）。プレビュー用 PNG は `assets/icon-1024.png`。
- Electrobun は `electrobun.config.ts` の `build.mac.icons`（= `assets/icon.iconset`）を、ビルド時に iconutil で .icns にしてアプリに入れる。`.iconset` フォルダ（コミット済み）を指すので、.icns 自体は置かない。
- 作り直し（`rsvg-convert` は `brew install librsvg`）:

```sh
cd assets
rsvg-convert -w 1024 -h 1024 icon.svg -o icon-1024.png
rm -rf icon.iconset && mkdir icon.iconset
for s in 16 32 128 256 512; do
  rsvg-convert -w $s -h $s icon.svg -o icon.iconset/icon_${s}x${s}.png
  rsvg-convert -w $((s*2)) -h $((s*2)) icon.svg -o icon.iconset/icon_${s}x${s}@2x.png
done
iconutil -c icns icon.iconset -o /tmp/check.icns   # 検証用（不要なら省略）
```

- 反映: アプリの再起動（dev ならビルドし直し）が要る。dev ビルドで Dock のアイコンが変わるかは未確認（Hutch 2.0.6 の公開 API に dev での扱いの記述が無い）。変わらなければ `pnpm build`（stable）の .app で確認する。

## 構成

| パス | 内容 |
|---|---|
| `src/bun/index.ts` | ウィンドウ・メニュー・RPC の配線 |
| `src/bun/hub.ts` | タブの束ね役（日替わり・システム／自己改善のタブ・セッション間メッセージの配達・保存） |
| `src/bun/handoff.ts` / `handoff.test.ts` | セッション間メッセージの解釈（純関数）とテスト |
| `src/bun/compact.ts` | 自動 compact の env と、定期の `/compact` |
| `src/bun/term.ts` | claude 1 セッションを PTY で動かす（アプリから送ってよいかの判定） |
| `src/bun/vault.ts` | Manager/ の読み取り・frontmatter・準備状況・先読み・変更監視 |
| `src/bun/pulse.ts` | 声かけ（合図の規則） |
| `src/bun/catchup.ts` | 止まっていた間の取りこぼしを拾う純関数（予約の時刻解釈・遅れの注記・未読の seed 判定） |
| `src/bun/meeting-open.ts` / `meeting-open.test.ts` | 会議の自動オープン（開く予定の選び方・予定の古さ・二重オープン防止）とテスト |
| `src/bun/activity.ts` | 活動の記録（前面ウィンドウを採り、haiku で分類） |
| `src/bun/hotkey.ts` | Ctrl の 2 連打のヘルパーを常駐させる（アプリを前に出す） |
| `src/bun/native.ts` / `haiku.ts` | Swift のヘルパーのコンパイル / 1 回きりの haiku 呼び出し |
| `native/hotkey.swift` | Ctrl の 2 連打を見張るヘルパー |
| `src/bun/waiting.ts` | 判断待ちの検出（hook の印ファイルと pty の目印） |
| `src/mainview/vtabs.ts` | 縦タブの幅・ツールチップ位置の計算 |
| `src/mainview/drop.ts` / `src/bun/drop.ts` | ファイル・パスのドラッグ＆ドロップ（ターミナル） |
| `native/drag-paths.swift` | ドラッグ用ペーストボードのファイルの絶対パスを JSON で出すヘルパー |
| `src/bun/settings.ts` | `Manager/settings/manager-app.md` の読み取り |
| `native/ax-snapshot.swift` | 前面ウィンドウの Accessibility ツリーの文字を JSON で出すヘルパー |
| `src/bun/files.ts` / `files.test.ts` | File タブ（cwd 取得・1 階層 list・相対解決・Quick Look）とテスト |
| `src/bun/shell.ts` / `shell.test.ts` | ドッキングシェル（claude タブごとの PTY シェル。Term とは別）とテスト |
| `src/shared/types.ts` | RPC スキーマと共有の型 |
| `src/mainview/` | 画面（HTML / CSS / TS、xterm.js） |
| `src/mainview/graph.ts` | アイデア・関係者のグラフ（canvas、力学配置と固定配置、矢印） |
| `src/mainview/people-tab.ts` / `people-view.ts` / `org-view.ts` | 関係者タブ（DOM）/ グラフ・階層・表の純関数 / 組織ツリー・所属の解決・組織グラフ |
| `src/bun/people.ts` | memory/people・memory/pj の読み取り |
| `src/bun/dev-reload.ts` / `dev-reload.test.ts` | 開発時のリロード（画面側の変更で作り直して WebView だけ読み込み直す）とテスト |
| `src/mainview/reload-state.ts` / `reload-state.test.ts` | リロードの前後で戻す画面の控え（ターミナル・ノートのタブ・スクロール）とテスト |
