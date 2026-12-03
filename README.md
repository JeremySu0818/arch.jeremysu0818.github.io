# Arch Linux 瀏覽器終端機

在本機瀏覽器的 Worker 中啟動原生 arm64 + x86-64 雙前端 Wasm Linux 核心，透過全視窗終端機直接操作位於 `/` 的 Arch 官方 x86-64 使用者空間。第一次在「設定」建立磁碟，按「啟動」。登入的 shell 以 root 執行，輸入 `exit` 會同步資料並關機。

## 執行架構

- 核心由 [JeremySu0818/unkernel](https://github.com/JeremySu0818/unkernel/tree/5a40faec77e2d5b257aa137135bf781d276212d1)（`x86-exp-perf` 分支，`5a40fae`）建置統一的 arm64 + x86-64 Wasm Linux 核心（`CONFIG_WASM_X86`），在 `exec` 時依 ELF `e_machine` 原生選擇 arm64 或 x86-64 `kwemu` 前端，並以單層 x86-64 → Wasm SIMD JIT（x86-64-v3、AES-NI、SHA-NI、PCLMULQDQ、F16C、80-bit x87）執行。Arch bootstrap 直接解壓於根目錄 `/`，無須 QEMU、Box64、binfmt_misc 或 chroot。
- 支援 SMP 多核心（預設自動 2–4 核，可於設定切換），動態連結器與套件來自 Arch 官方 bootstrap。瀏覽器須啟用 WebAssembly JSPI、SIMD、SharedArrayBuffer 與 OPFS。
- 映像採唯讀 EROFS（`-zlzma,level=109,dictsize=4194304 -C1048576 -Eall-fragments`），預設完整預裝 34 個開發與系統套件（`base`、`base-devel`、`gcc`、`cmake`、`ninja`、`gdb`、`strace`、`python`、`python-pip`、`uv`、`nodejs`、`npm`、`git`、`openssh`、`curl`、`wget`、`tmux`、`ripgrep`、`fd`、`shellcheck` 等）。下載串流通過 SHA-256 驗證後寫入 OPFS。Worker 優先以 `createSyncAccessHandle({ mode: 'read-only' })` 讀取根映像、以 `SyncAccessHandle` 存取 `kwdata` ext4 可寫 overlay，並以微批次 Transferable `ArrayBuffer` 傳遞終端機輸出。終端機、核心與下載完成的映像支援離線重啟。
- 設定中的 Wisp 代理提供對外 TCP/UDP。留空即停用網路。HTTPS 憑證由 guest 的 TLS 用戶端驗證。GitHub Pages 僅提供靜態檔案。

## 建置與驗收

Linux x86-64、Node.js 24、clang（>= 21，含 WebAssembly 目標）、lld、llvm、cmake、ninja、gcc、make、flex、bison、bc、m4、patch、perl、git、Zig 0.16（若系統缺少會由 `scripts/build-engine.sh` 自動下載）、GNU tar、curl、fakeroot、zstd、gpg、e2fsprogs（mke2fs、e2fsck）、支援 zstd 的 mkfs.erofs（若系統缺少會從固定原始碼自動建置）和 Python 3。使用支援 WebAssembly JSPI、OPFS、Web Locks 與 Service Worker 的瀏覽器，以 HTTPS 或 localhost 開啟。

```sh
npm ci
scripts/build-engine.sh
npm run quality
npm run dev
```

建置腳本會檢查固定核心與 Arch bootstrap 的 SHA-256。完整發布目錄為 `dist/`。

## 網路與資料

可自行部署外部 Wisp 代理服務，並透過反向代理（Caddy / Nginx）將 `你的代理網域` 轉發至代理服務位址（需支援 WebSocket），接著在「設定」輸入 `wss://你的代理網域/`。需要更新整個 Arch 系統時使用 `pacman -Syu`。

清除網站資料會刪除 OPFS 磁碟。可以在關機後匯出 kwdata 資料磁碟，還原時搭配相同的根映像。舊版完整 PC 的 raw 根磁碟與此 overlay 格式不同。

## 授權

本專案採 GPL-2.0-or-later。核心、SDK、BusyBox 和發行版套件各依上游授權。固定來源、版本和摘要見建置腳本與 npm lockfile。
