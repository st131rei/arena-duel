# Arena Duel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** GitHub Pages で動く、PeerJS による 1対1 見下ろし型シューター。

**Architecture:** 純粋なシミュレーション (`src/sim.js`) をホストだけが実行し、ゲストは入力を送って状態スナップショットを受け取り補間描画する。描画・入力・通信・UI はそれぞれ別モジュール。ビルド無しの ES Modules。

**Tech Stack:** HTML/CSS/JS (ES modules), Canvas 2D, PeerJS 1.5.4 (cdnjs), テストは Node 組み込み `node --test`。

**Spec:** `docs/superpowers/specs/2026-12-12-arena-duel-design.md`

## Global Constraints
- 依存はランタイムで PeerJS のみ: `https://cdnjs.cloudflare.com/ajax/libs/peerjs/1.5.4/peerjs.min.js`
- ビルド工程なし。GitHub Pages のサブパス (`/arena-duel/`) で動くよう相対パスのみ使用。
- peer id = `arena-duel-<CODE>`、CODE は紛らわしい文字 (0,O,1,I) を除く英大文字数字 4 文字。
- ルール: HP 3、3 ラウンド先取、Space ダッシュ（クールダウンあり）。
- 操作: WASD / マウス照準 / 左クリック射撃 / Space ダッシュ。
- シミュレーション 60Hz、スナップショット配信 30Hz。
- UI 文言は日本語。

## Review Focus
1. 相手が切断した → 両者に「相手が切断しました」と表示し、タイトルに戻れる（Task 4 で手動確認）。
2. 存在しない/使用中のコードで参加 → エラー表示して入力画面に戻る（Task 4、PeerJS `peer-unavailable` / `unavailable-id`）。
3. 壁際・角でダッシュ → 壁を貫通しない（Task 1 テスト `dash does not pass through walls`）。
4. タブが裏に回ってから戻る → 大きな dt で弾がワープしない（Task 1 テスト `step clamps large dt`）。
5. ラウンド終了直後に撃った弾 → 次ラウンドに持ち越されない（Task 1 テスト `new round clears bullets`）。

---

### Task 1: シミュレーション（純粋ロジック）

**Files:**
- Create: `src/sim.js`, `tests/sim.test.js`, `package.json` (`{"type":"module","scripts":{"test":"node --test tests/"}}`)

**Interfaces:**
- Produces:
  - `CONFIG` 定数: `W=960,H=600,PLAYER_R=16,SPEED=240,BULLET_SPEED=640,BULLET_R=5,FIRE_COOLDOWN=0.25,DASH_DIST=140,DASH_COOLDOWN=1.5,HP=3,WIN_ROUNDS=3,ROUND_PAUSE=1.5`
  - `WALLS: {x,y,w,h}[]`（外周＋中央付近の遮蔽物 4〜6 個、左右対称）
  - `createState() -> State`  State = `{players:[P,P], bullets:[], score:[0,0], phase:'playing'|'roundEnd'|'matchEnd', timer, winner:null|0|1, tick}`、P = `{x,y,hp,aim,fireCd,dashCd}`
  - `emptyInput() -> {up,down,left,right,fire,dash,aim}`（bool×6, aim は rad）
  - `step(state, inputs:[Input,Input], dt) -> void`（state をその場で更新、dt は最大 0.05 にクランプ）
  - `resetMatch(state) -> void`

- [ ] **Step 1: 失敗するテストを書く** — `tests/sim.test.js`:
  - `createState places players on opposite sides`: players[0].x < W/2 < players[1].x、hp === 3
  - `movement moves player and is blocked by walls`: right 入力で 1 秒進めると x が増える。外周壁の内側を超えない
  - `fire spawns bullet with cooldown`: fire を 2 フレーム連続 → bullets.length === 1
  - `bullet hit reduces hp and is removed`
  - `bullet removed on wall hit`
  - `dash does not pass through walls`: 壁に接して壁方向へダッシュ → プレイヤー円が壁と重ならない
  - `step clamps large dt`: dt=5 で 1 回 step → 弾の移動量 ≤ BULLET_SPEED*0.05
  - `hp 0 gives round to other player and enters roundEnd`
  - `new round clears bullets and resets hp/positions` (ROUND_PAUSE 経過後)
  - `third round win sets matchEnd and winner`
  - `resetMatch restores score 0-0 and playing`
- [ ] **Step 2: `npm test` で失敗を確認**（モジュールが無いエラー）
- [ ] **Step 3: `src/sim.js` を実装**。壁衝突は円 vs AABB の押し戻し。ダッシュは 8 分割で少しずつ動かし、各段で押し戻す。ダッシュ方向は移動入力、入力が無ければ照準方向。
- [ ] **Step 4: `npm test` 全パス**
- [ ] **Step 5: Commit** `feat: game simulation`

### Task 2: 描画と入力（ローカル確認用）

**Files:**
- Create: `index.html`, `style.css`, `src/render.js`, `src/input.js`, `src/main.js`

**Interfaces:**
- Consumes: Task 1 の `CONFIG, WALLS, createState, step, emptyInput`
- Produces:
  - `render(ctx, state, myIndex:0|1) -> void`（壁、プレイヤー（自分は青、相手は赤）、照準線、弾、HP、スコア、ダッシュCDゲージ、roundEnd/matchEnd のメッセージ）
  - `createInput(canvas) -> { read(player:P) -> Input }`（キャンバスの表示倍率を考慮してマウス座標を変換、aim = プレイヤーからマウスへの角度）
  - `main.js` は `?local=1` のとき 1P＝キーボード、2P＝静止したダミーで動くループを持つ（開発確認用）

- [ ] **Step 1:** `index.html` に `<canvas width=960 height=600>`、タイトル画面 / ロビー画面の DOM（Task 4 で使用）、PeerJS の script タグ、`<script type="module" src="src/main.js">`。キャンバスはアスペクト比を保って画面に収める。
- [ ] **Step 2:** render.js / input.js / main.js のローカルループを実装（requestAnimationFrame、step に実 dt を渡す）。
- [ ] **Step 3: 確認** `npx serve .` などで `http://localhost:xxxx/?local=1` を開き、移動・射撃・ダッシュ・ダミーへの命中・ラウンド遷移が見えること。
- [ ] **Step 4: Commit** `feat: rendering and local play`

### Task 3: 通信層

**Files:**
- Create: `src/net.js`, `tests/net.test.js`

**Interfaces:**
- Produces:
  - `makeCode(rand=Math.random) -> string`（4 文字、`ABCDEFGHJKLMNPQRSTUVWXYZ23456789` から）
  - `peerId(code) -> 'arena-duel-' + code`
  - `normalizeCode(str) -> string|null`（前後空白除去・大文字化、4 文字で文字集合内なら返す）
  - `host(code, handlers) -> Promise<Conn>` / `join(code, handlers) -> Promise<Conn>`、handlers = `{onData(msg), onClose(), onError(kind:'unavailable-id'|'peer-unavailable'|'network'|'other')}`、`Conn = {send(msg), close()}`
  - メッセージ: ゲスト→ホスト `{t:'input', i:Input}`、`{t:'rematch'}`。ホスト→ゲスト `{t:'snap', s:State}`、`{t:'start'}`

- [ ] **Step 1:** テスト `makeCode length and charset`、`normalizeCode accepts ' abcd ' -> 'ABCD'`、`normalizeCode rejects 'AB0O' and 'ABC'`、`peerId format`
- [ ] **Step 2:** `npm test` 失敗確認
- [ ] **Step 3:** 実装。PeerJS はグローバル `Peer` を使う（テストでは純粋関数のみ import するので `Peer` 参照は関数内に限定）。
- [ ] **Step 4:** `npm test` 全パス
- [ ] **Step 5: Commit** `feat: peer networking`

### Task 4: オンライン対戦フロー

**Files:**
- Modify: `src/main.js`, `index.html`, `style.css`

**Interfaces:**
- Consumes: Task 1〜3 すべて

- [ ] **Step 1:** 画面遷移: タイトル（「部屋を作る」「コードで参加」入力欄）→ ホスト待機（コード大表示＋「招待URLをコピー」）→ 対戦 → 試合終了（「リマッチ」）。`?room=CODE` で開いたら自動で参加。
- [ ] **Step 2:** ホスト: 60Hz 固定ステップで `step(state,[myInput, lastGuestInput])`、30Hz で snap 送信。ゲスト: 入力を毎フレーム送信、受信スナップショット 2 つの間を線形補間して描画（myIndex=1）。
- [ ] **Step 3:** 切断・エラー: onClose →「相手が切断しました」＋タイトルへボタン。`peer-unavailable` →「部屋が見つかりません」、`unavailable-id` → 別コードで自動再試行。リマッチは双方が押したら `resetMatch`。
- [ ] **Step 4: 確認** ブラウザで 2 タブ（片方ホスト、片方 `?room=CODE`）を開いて一戦完了・リマッチ・片方を閉じた時の表示を確認。
- [ ] **Step 5: Commit** `feat: online match flow`

### Task 5: 公開

**Files:**
- Create: `README.md`（遊び方・操作・URL）、`.gitignore`

- [ ] **Step 1:** `gh repo create arena-duel --public --source . --push`
- [ ] **Step 2:** `gh api -X POST repos/{owner}/arena-duel/pages -f "source[branch]=main" -f "source[path]=/"`
- [ ] **Step 3: 確認** `https://<owner>.github.io/arena-duel/` が 200 を返し、2 タブで対戦できる。
- [ ] **Step 4: Commit/Push** README
