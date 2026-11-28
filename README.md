# Arch Linux 瀏覽器終端機

在本機瀏覽器的 Worker 中啟動 Wasm Linux 核心，透過全視窗終端機操作 Arch 官方 x86-64 使用者空間。第一次在「設定」建立磁碟，按「啟動」。登入的 shell 以 root 執行，輸入 `exit` 會同步資料並關機。

## 執行架構

- 核心採用 unkernel v0.2.0-261127-3b71fa5 的 Wasm Linux。核心的使用者 ABI 是 AArch64。guest init 透過 Linux binfmt_misc 註冊靜態 AArch64 qemu-x86_64，進入 Arch chroot，動態連結器與套件來自 Arch 官方 bootstrap。QEMU user-mode 的 TCG 將 x86-64 程式碼轉為 AArch64，再由 unkernel 的 JIT 轉為 Wasm。開機路徑不需要 PC、BIOS 或 x86 核心。[unkernel 的 x86 技術說明](https://github.com/pithings/unkernel/blob/3b71fa5/.agents/x64.md)
- GEX 提供直接的 x86-64 至 Wasm 轉譯及獨立實作的 Linux ABI。本專案選擇前述雙層 JIT 以使用 Linux 核心。雙層轉譯有執行成本，沒有離線 AOT 編譯器。相容性受 qemu-user、使用者 ABI 與核心設定限制，特別是架構相依的 ioctl、ptrace 和核心模組。[GEX](https://github.com/HeyPuter/gex) · [QEMU user-mode](https://www.qemu.org/docs/master/user/main.html)
- 映像採唯讀 EROFS，下載串流通過 SHA-256 驗證後寫入 OPFS。可寫 overlay 位於獨立的 kwdata ext4 磁碟。Worker 以同步檔案 handle 執行區塊 I/O，每個執行中的磁碟持有跨分頁獨占鎖。終端機、核心與下載完成的映像支援離線重啟。
- 設定中的 Wisp 代理提供對外 TCP/UDP。留空即停用網路。HTTPS 憑證由 guest 的 TLS 用戶端驗證。GitHub Pages 僅提供靜態檔案。

## 建置與驗收

Linux x86-64、Node.js 24、GNU tar、curl、fakeroot、zstd、dpkg-deb、gpg、e2fsprogs（mke2fs、e2fsck）、支援 zstd 的 mkfs.erofs（若系統缺少會從固定原始碼自動建置）和 Python 3。使用支援 WebAssembly JSPI、OPFS、Web Locks 與 Service Worker 的瀏覽器，以 HTTPS 或 localhost 開啟。

```sh
npm ci
npm ci --prefix proxy
scripts/build-engine.sh
npm run check
npm run release
npx playwright install chromium
node scripts/test-browser.mjs
npm run dev
```

建置腳本會檢查固定核心、Arch bootstrap、靜態轉譯器和 BusyBox 的 SHA-256。完整發布目錄為 `dist/`。瀏覽器驗收會啟動本機 Wisp 代理並實際連線至 Arch 網站與套件鏡像，需要外部網路。

## 網路與資料

```sh
export RELAY_DOMAIN=你的代理網域
export PROXY_TOKEN=$(openssl rand -hex 32)
docker compose -f deploy/compose.yaml up -d --build
```

在設定輸入 `wss://你的代理網域/wisp/?token=你的憑證`。代理檢查 Origin、token 和同時連線數。自訂部署來源時更新 compose 的 SITE_ORIGIN。需要更新整個 Arch 系統時使用 `pacman -Syu`。

清除網站資料會刪除 OPFS 磁碟。可以在關機後匯出 kwdata 資料磁碟，還原時搭配相同的根映像。舊版完整 PC 的 raw 根磁碟與此 overlay 格式不同。

## 授權

本專案採 GPL-2.0-or-later。核心、SDK、轉譯器、BusyBox 和發行版套件各依上游授權。固定來源、版本和摘要見建置腳本與 npm lockfile。
