# Arch / Browser

在瀏覽器本機執行 Arch Linux x86-64 的專案。前端部署到 GitHub Pages；Linux 執行與磁碟儲存不依賴伺服器。選用的後端僅轉送網路封包。

**驗證狀態：開發中，尚未通過完整 Linux 開機與套件管理驗收，不應視為正式完成。** 發布工作流會檢查完整 runtime 產物與 SHA-256；沒有引擎或 Arch 映像時不會部署。

## 技術選擇

- [QEMU Wasm](https://github.com/ktock/qemu-wasm)，固定於 `0ef7b4e2814b231705d8371dd7997f5b72e70baf`。完整 x86-64 系統模擬，Wasm TCG/JIT 與原生 Linux 核心；上游仍為實驗性軟體。
- Arch 官方容器根檔案系統、官方 `linux` 核心、mkinitcpio、ext4。套件使用 pacman 的簽章驗證。Arch 是滾動發行版，重建時會更新至當時的官方套件；固定引擎不等於完全可重現套件版本。
- 自訂 QEMU OPFS 區塊協定驅動，於 QEMU 主 pthread 使用 `FileSystemSyncAccessHandle`。讀寫不經過伺服器，不把整顆磁碟複製到 Wasm 記憶體。
- xterm.js、xterm-pty、原生 Web Locks、串流解壓縮、SHA-256 校驗。不同分頁不能同時寫入同一顆磁碟。
- 同一個 Service Worker 提供 GitHub Pages 上的跨來源隔離與離線 shell／runtime 快取。更新在既有分頁關閉後啟用，避免中斷正在執行的環境。
- gVisor 使用者空間網路堆疊可作為 WebSocket 網路代理。HTTPS TLS 仍在 guest 內終結；代理不安裝攔截用 CA。

v86 目前缺少所需的 x86-64 支援；CheerpX 的 32 位元執行模式也不符合此專案核心需求，因此沒有使用這些引擎替代 Arch x86-64。

## 本機開發與完整建置

需求：Linux x86-64、Node.js 22 以上、Docker（含 Buildx）、Git、至少 25 GiB 建置空間，建議 16 GiB 記憶體。首次編譯時間取決於主機與網路。Docker 僅用來產製公開的引擎與映像，不執行使用者的瀏覽器工作階段。

```sh
npm ci
scripts/build-engine.sh
npm run check
npm run release
npx playwright install chromium
npx playwright test
npm run dev
```

`npm run build` 可單獨建置介面供開發；`npm run release` 要求所有真實 runtime 產物存在並通過校驗。請用後者產製正式部署，不要只發布介面。

runtime 產物位於 `artifacts/runtime/`，包括 QEMU 載入器、Wasm、pthread worker、開機核心／initramfs／BIOS 資料包、壓縮 Arch 磁碟與 SHA-256 manifest。建置輸出不進 Git，發布時由 GitHub Actions 產製及快取。

## 使用

1. 開啟 HTTPS 網站並建立磁碟。預設根檔案系統為 4 GiB；瀏覽器儲存配額需足夠。
2. 需要網路時，填入你部署的 WSS 代理網址；留空表示明確使用無網路裝置的設定。
3. 啟動後自動登入 `arch`。`sudo` 免密碼，root 密碼登入停用。這是單一使用者的本機環境，不提供公開 SSH 服務。
4. 官方套件：`sudo pacman -Syu`、`sudo pacman -S 套件名稱`。
5. AUR：`git clone https://aur.archlinux.org/套件名稱.git`，檢查 PKGBUILD，再進入套件目錄執行 `makepkg -si`。使用原生 makepkg 與 base-devel，不模擬套件管理器。
6. 使用 `sudo systemctl poweroff` 正常關機。引擎結束後才可匯出、刪除或擴充磁碟。突然關閉分頁可能需要 guest 的 ext4 復原。

所有磁碟位於該來源的 OPFS。清除網站資料、移除瀏覽器設定檔或更換網域不會自動遷移磁碟；請匯出備份。要求持久儲存是否被授予由瀏覽器決定。Safari、iOS 與低記憶體裝置的完整系統模擬可行性仍需實機驗證；不會靜默改用遠端運算或 32 位元系統。

匯入接受未分割 ext4 raw／gzip 映像，不接受 qcow2、ISO 或具有分割表的整顆磁碟。匯入者需確保根目錄是相容 Arch x86-64，並具有對應核心模組與序列主控台設定。外來映像不會自動改寫。

## GitHub Actions / Pages

部署方式對齊 `matcha.jeremysu0818.github.io`：

- `main` push 與手動 `workflow_dispatch` 觸發。
- Node 22、`npm ci`、建置 `dist/`。
- `contents: read`、`pages: write`、`id-token: write`。
- `pages` concurrency，`cancel-in-progress: false`。
- `configure-pages@v5`、`upload-pages-artifact@v3`、`deploy-pages@v4`，部署至 `github-pages` environment。
- 本專案額外產製 Wasm 與 Arch 映像、校驗完整產物，再進行瀏覽器測試。

儲存庫：<https://github.com/JeremySu0818/arch.jeremysu0818.github.io>

正式網域：<https://arch.jeremytw.qzz.io/>。Pages 的自訂網域已設定；DNS 由擁有者自行管理。DNS 生效且 GitHub 簽發憑證後，啟用 Pages 的 Enforce HTTPS。沒有憑證前，瀏覽器不會提供本專案所需的安全 API。

GitHub Pages 是靜態託管，不執行網路代理。網路代理必須另行部署；不要將代理秘密寫進公開的工作流或前端檔案。

## 授權

本專案原始碼採 GPL-2.0-or-later；QEMU 與其相依元件各依原授權。散布編譯引擎時須同時提供其對應原始碼、此專案的 OPFS 驅動、建置腳本與各相依元件授權。Arch 套件依各自授權，映像中保留其授權資料；重分發前應依實際產物檢查來源提供義務。

## 部署可選的網路代理

代理使用一個獨立的 `c2w-net` 程序處理每條 WebSocket 連線，斷線後回收。它只轉送 QEMU 網路封包，不執行 guest 指令，也不接受磁碟上傳。驗證 token 與 Origin，並限制同時連線數。使用 HTTPS 網站時必須部署 WSS。

```sh
export RELAY_DOMAIN=你的代理網域
export PROXY_TOKEN=$(openssl rand -hex 32)
docker compose -f deploy/compose.yaml up -d --build
```

將 `wss://你的代理網域/?token=你產生的token` 填入介面。token 留在使用者瀏覽器的 localStorage，不包含在網站原始碼。Caddy 的 volume 只儲存 TLS 憑證與設定，不儲存 guest 資料。請在專用主機或具有適當對外網路權限的容器環境執行代理；代理的外部網路權限等同該主機的網路權限。

`proxy/` 的 Go 測試可用 `cd proxy && go test ./...` 執行。代理映像建置時也會執行測試。
