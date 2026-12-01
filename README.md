# FloatNote

macOS 用の常駐フローティングメモ。常に最前面に置けるプレーンテキストのメモ帳。Tauri v2 製。

## 機能

- **ウィンドウ位置を切替**：常に最前面 / 通常
  - ノート上部の「⬆ 最前面 / ↕ 通常」、メニューバーアイコンの右クリックメニュー、設定画面のいずれからでも変更可
  - **切替キー**：ノートにフォーカスがあるときだけ効くキーで 最前面 ⇔ 通常 を切替。初期状態は未設定で、設定画面で登録する（グローバルホットキーと同じキーは不可）
- **グローバルホットキー**：押すとノートを最前面に戻して表示・フォーカス
  - 初期状態は未設定。設定画面の「キーを設定」で実際にキーを押して登録する（⌘ / ⌃ / ⌥ のいずれか必須）
- **プレーンテキスト編集**：自動整形なし。Tab で2スペース挿入、Shift+Tab で戻す（複数行選択時は選択行をまとめてインデント・アンインデント）
- **優先タスクの抽出（今やるリスト）**：タスク行の先頭に `!` を付けると、上部のカードにプロジェクト名（直前の `#` 見出し）付きで優先度順に並ぶ
  - `- ! タスク` / `- !! タスク` / `- !!! タスク`。`!` の数が多いほど上に来る。同数なら本文の出現順
  - 本文中でも `!` 行は色が変わる（黄 / オレンジ / 赤）。カードの行をクリックすると本文のその行にジャンプ
- **URL のリンク表示**：本文中の http(s) URL に下線と色を付け、⌘+クリックで既定ブラウザで開く。テキスト自体は書き換えない
- **検索**：⌘F で検索バーを開く。大文字小文字を無視した文字列一致でヒット箇所を色付けし、Enter / ⌘G で次、⇧Enter / ⇧⌘G で前、Esc で閉じる（現在のヒットが選択された状態で本文に戻る）
- **自動保存**：入力停止後 0.5 秒でファイルに保存。ウィンドウが非アクティブになったときも保存
- **常駐**：ウィンドウを閉じても終了しない。メニューバーアイコン左クリック、Dock アイコン、ホットキーのいずれでも復帰（通常にしていても最前面に戻る）
- **ログイン時に自動起動**：設定画面のチェックボックスで切替（ビルドした .app でのみ有効）
- **ウィンドウのサイズ・位置を記憶**

## 保存先

`~/Library/Application Support/com.pocari.floatnote/`

| ファイル | 内容 |
|---|---|
| `note.md` | メモ本文 |
| `note.bak.md` | 起動時に取られる前回分のバックアップ（1世代） |
| `settings.json` | ホットキー、切替キー、ウィンドウ位置モード |
| `.window-state.json` | ウィンドウのサイズ・位置 |

## インストール

`pnpm dist` で作った `FloatNote_<version>_<arch>.dmg` を開き、`FloatNote.app` を Applications へ。
署名は ad hoc（Developer ID なし）のため、ダウンロードした .app は macOS に「壊れているため開けません」と表示されて起動できません。ファイルは壊れていないので、Applications にコピーした後にターミナルで quarantine 属性を外してください。

```sh
xattr -cr /Applications/FloatNote.app
```

## 開発

必要なもの：Node.js、Rust（cargo）、Xcode Command Line Tools。

```sh
pnpm install
pnpm tauri dev      # ホットリロード付きで起動
```

## ビルド

```sh
pnpm dist               # release ビルド → src-tauri/target/release/bundle/{macos,dmg}/
```

Tauri 標準の dmg 生成は Finder の AppleScript 操作を要するため、`make-dmg.sh` で `hdiutil` を使って作っている。

## 構成

```
index.html / src/main.ts / src/styles.css        ノートウィンドウ（textarea・位置切替メニュー）
settings.html / src/settings.ts / src/settings.css 設定ウィンドウ（ホットキー登録・位置・自動起動）
src-tauri/src/lib.rs                              ウィンドウ制御、ホットキー、トレイ、保存、設定ウィンドウ生成
src-tauri/tauri.conf.json                         ウィンドウ初期設定、バンドル設定
src-tauri/capabilities/default.json               フロントに許可する API
src-tauri/icons/                                  アプリアイコン（app-icon.png から `tauri icon` で生成）、tray*.png はメニューバー用
make-dmg.sh                                       .app ビルド + .dmg 作成
```

## ライセンス

MIT
