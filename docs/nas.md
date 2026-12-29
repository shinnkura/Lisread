# NAS の本を Lisread に配信する

NAS の EPUB フォルダを、Tailscale の中だけで HTTPS 配信する。Lisread の「NAS」画面がここから一覧とファイルを取る。

## 仕組み

```
Lisread（ブラウザ） ──HTTPS──> Tailscale Serve :8443 /books ──> nginx 127.0.0.1:8789 ──> epub フォルダ（読み取り専用）
```

- tailnet に入っている端末からしか届かない。
- nginx は `https://shinnkura.github.io` と `http://localhost:5173` からの取得だけを CORS で許可する。

## 設置

1. `deploy/nas/` の 2 ファイルを NAS の `/volume1/docker/lisread-books/` に置く。
   `docker-compose.yml` の `user:` と `tmpfs:` の `uid` / `gid` は、epub フォルダの持ち主の値（NAS で `id -u` と `id -g`）に合わせる。NAS の ACL のため、nginx の既定ユーザーではフォルダを読めず、一覧が 403 になる。
2. 起動する。

   ```bash
   cd /volume1/docker/lisread-books && docker compose up -d
   curl -s http://127.0.0.1:8789/ | head -c 300   # JSON の一覧が出る
   ```

3. Tailscale Serve に経路を足す（Tailscale がコンテナで動いている場合）。

   ```bash
   docker exec tailscale tailscale serve --bg --https=8443 --set-path /books http://127.0.0.1:8789
   docker exec tailscale tailscale serve status
   ```

4. Lisread の本棚 →「NAS」で `https://＜NAS のホスト名＞:8443/books/` を入力して保存する。ホスト名は `tailscale serve status` に出る。

## 本を足す

epub フォルダに `.epub` を置くだけ。Lisread の NAS 画面を開き直すと出る。フォルダ直下の `.epub` だけが対象。

## うまくいかないとき

- 「NAS に接続できません」: 端末の Tailscale がオンか確かめる。ブラウザで上の URL を直接開いて JSON が出るか見る。
- PC の Chrome で、ローカルネットワークへのアクセス許可を聞かれたら許可する。
- 配信元の URL（GitHub Pages のアドレスや開発用ポート）を変えたら、`nginx.conf` の `map` を直して `docker compose restart` する。

## やめる

```bash
docker exec tailscale tailscale serve --https=8443 --set-path /books off
cd /volume1/docker/lisread-books && docker compose down
```
