# NAS の本棚から取り込む — 設計

日付: 2026-12-29

## 目的

自宅の NAS に置いてある EPUB を、Lisread の中で一覧し、タップで端末に取り込めるようにする。取り込んだ後は今までどおり IndexedDB から読むので、オフラインでも読める。

## 前提

- Lisread は GitHub Pages（`https://shinnkura.github.io/Lisread/`）で配信する静的 PWA。HTTPS のページからは HTTPS の相手にしか `fetch` できない。
- NAS（UGREEN DXP4800、Debian 12、Docker）は Tailscale に参加していて、Tailscale Serve が 8443 番で動いている（tailnet 限定、正規の証明書付き）。すでに `/x` を別のサービスに使っている。
- 読む端末（iPhone、Mac）も同じ tailnet にいる。
- EPUB は NAS の `/volume1/@home/shinnkura/books/epub/` にある。
- リポジトリは公開。NAS のホスト名はコードに書かない。

## 対象外

- NAS 上の本をストリーミングで読むこと（必ず端末に取り込む）。
- EPUB 以外の形式（`.mobi`、PDF など）。
- NAS へのアップロード、削除、読書位置の同期。
- サブフォルダの中の本（epub フォルダ直下だけを見る）。
- Tailscale の外からのアクセス。

## NAS 側

`/volume1/docker/lisread-books/` に次の 2 ファイルを置く。同じ内容をリポジトリの `deploy/nas/` にも置き、手順を `docs/nas.md` に書く。

### docker-compose.yml

- イメージ: `nginx:1.27-alpine`（NAS の既存サービスと同じ）
- ポート: `127.0.0.1:8789:80`（外には直接出さない）
- マウント: `/volume1/@home/shinnkura/books/epub` → `/srv/books`（読み取り専用）、`nginx.conf`（読み取り専用）
- `restart: unless-stopped`

### nginx.conf

- `GET /` … `autoindex on; autoindex_format json;` でファイル一覧を返す。要素は `{ "name", "type", "mtime", "size" }`。
- `GET /<ファイル名>` … ファイル本体を返す。
- CORS: `Origin` が `https://shinnkura.github.io` または `http://localhost:5173` のときだけ、その値を `Access-Control-Allow-Origin` に返す（`map` で判定し、`Vary: Origin` を付ける）。`*` にはしない。tailnet につないだ状態で開いた他のサイトから一覧を読まれないようにするため。
- `GET` と `HEAD` 以外は 405。
- 一覧は `Cache-Control: no-store`（本を足したらすぐ見えるように）。

### Tailscale Serve

既存の 8443 番に経路を 1 つ足す。`/x` は変えない。

```
tailscale serve --bg --https=8443 --set-path /books http://127.0.0.1:8789
```

アプリから見た URL は `https://<NAS のホスト名>:8443/books/` になる。Serve は `/books` を取り除いて nginx に渡す。

## アプリ側

### データ

`Book` に `sourceName?: string` を足す。NAS から取り込んだ本に、NAS 上のファイル名を入れる。索引にしないので Dexie のバージョンは上げない。`BookRepositoryPort.addBook` は第 3 引数で `{ sourceName }` を受け取る。

### `src/services/nas/NasLibrary.ts`

`fetch` だけに依存する。

```ts
export interface NasFile { name: string; size: number; mtime: string }
export class NasError extends Error {}
export interface NasLibraryPort {
  list(baseUrl: string): Promise<NasFile[]>;
  download(baseUrl: string, name: string): Promise<ArrayBuffer>;
}
```

- `list` … `baseUrl`（末尾の `/` を補う）を取得し、`type === 'file'` で名前が `.epub` で終わるもの（大文字小文字を区別しない）だけを、名前順で返す。
- `download` … `baseUrl + encodeURIComponent(name)` を取得する。
- 通信の失敗、200 以外、JSON でない応答は `NasError` にする。

### `src/services/nas/settings.ts`

`localStorage` のキー `lisread.nasUrl` を読み書きする。保存時に前後の空白を除き、末尾に `/` を補う。`https://` で始まらない値は保存しない。

### `src/viewmodels/useNasLibrary.ts`

状態: `url`、`files`、`loading`、`importingName`、`importedNames`（本棚の `sourceName` の集合）、`error`。

- `url` があれば開いたときに `list` を呼ぶ。
- `saveUrl(value)` … 保存して一覧を取り直す。
- `importFile(name)` … `download` → `epub.parse` → `books.addBook(parsed, undefined, { sourceName: name })`。終わったら `importedNames` に足す。
- エラー文言:
  - `NasError` → 「NAS に接続できません。Tailscale がオンか確認してください」
  - `EpubParseError` → そのメッセージ
  - `QuotaExceededError` → 「空き容量が足りません。不要な本を削除してください」

エラー文言の組み立ては `useLibrary` と同じなので、共通の関数 `importErrorMessage(e)` に出して両方から使う。

### `src/views/nas/NasView.tsx`

- ヘッダー: 戻るボタン、「NAS の本」。
- URL が未設定: 入力欄（`https://…:8443/books/` の例を出す）と「保存」。
- URL が設定済み: 一覧。1 行にファイル名（拡張子を除く）とサイズ（MB）。タップで取り込み。取り込み中の行は「取り込み中…」、済んだ行は「取り込み済み」と出してタップできなくする。
- 下に「接続先を変更」。
- エラーは既存の `Toast`。

### 既存ファイルの変更

- `router.ts` … `{ name: 'nas' }` と `#/nas` を足す。
- `services.ts` … `nas: new NasLibrary()` を足す。
- `App.tsx` … `nas` ルートで `NasView` を出す。
- `LibraryView.tsx` … 「取り込み」の隣に「NAS」ボタン。

Service Worker は事前キャッシュだけなので、NAS への通信には関わらない。変更しない。

## テスト

- `test/nas/NasLibrary.test.ts` … `fetch` を差し替えて、EPUB 以外とフォルダの除外、名前順、ファイル名の URL エンコード、通信失敗と 404 が `NasError` になること。
- `test/nas/settings.test.ts` … 末尾の `/` の補完、`https://` 以外の拒否。
- `test/viewmodels/useNasLibrary.test.tsx` … 一覧の表示、取り込みで `addBook` に `sourceName` が渡ること、取り込み済みの判定、3 種類のエラー文言。
- `test/views/NasView.test.tsx` … URL 未設定時の入力欄、取り込み済みの行が押せないこと。
- `test/app/router.test.ts` … `#/nas` の往復。
- `test/storage/BookRepository.test.ts` … `sourceName` が保存されること。

最後に実物で確認する: NAS にコンテナと Serve を設定し、`npm run dev` の画面から一覧が出ること、1 冊取り込んで読めること。

## 既知の制約

- Tailscale がオフだと一覧は出ない（取り込み済みの本は読める）。
- NAS でファイル名を変えると、取り込み済みの印は付かなくなる。
- 本番（GitHub Pages）からの確認は、`main` に入れてデプロイした後になる。
