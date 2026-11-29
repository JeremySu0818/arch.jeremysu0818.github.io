import {
  createDisk,
  type DiskEntry,
  disks,
  exportDisk,
  importDisk,
  type ImportProgress,
  removeDisk,
  resizeDisk,
} from './services/diskStorage';
import { ensureIsolatedEnvironment } from './services/isolation';
import { cacheRuntime, loadManifest } from './services/runtimeCache';
import {
  runVmSession,
  validateProxyUrl,
  type VmSessionHandle,
} from './services/vmSession';
import { STORAGE_KEYS } from './shared/constants';
import { type RuntimeManifest } from './shared/manifest';
import './style.css';
import { tuiConfirm, tuiPrompt } from './ui/dialog';
import { createTerminal } from './ui/terminal';

function requireEl<T extends HTMLElement>(
  id: string,
  ctor: abstract new (...args: never[]) => T,
): T {
  const el = document.getElementById(id);
  if (!(el instanceof ctor)) {
    throw new Error(`找不到介面元素 #${id}`);
  }
  return el;
}

const diskSelect = requireEl('disk', HTMLSelectElement);
const cpusSelect = requireEl('cpus', HTMLSelectElement);
const memorySelect = requireEl('memory', HTMLSelectElement);
const proxyInput = requireEl('proxy', HTMLInputElement);
const fileInput = requireEl('file', HTMLInputElement);
const bootBtn = requireEl('boot', HTMLButtonElement);
const powerBtn = requireEl('power', HTMLButtonElement);
const createBtn = requireEl('create', HTMLButtonElement);
const importBtn = requireEl('import', HTMLButtonElement);
const exportBtn = requireEl('export', HTMLButtonElement);
const resizeBtn = requireEl('resize', HTMLButtonElement);
const deleteBtn = requireEl('delete', HTMLButtonElement);
const persistBtn = requireEl('persist', HTMLButtonElement);
const helpBtn = requireEl('help', HTMLButtonElement);
const fullscreenBtn = requireEl('fullscreen', HTMLButtonElement);
const installBtn = requireEl('install', HTMLButtonElement);
const helpDialog = requireEl('help-dialog', HTMLDialogElement);
const statusSpan = requireEl('status', HTMLElement);
const settingsStatus = requireEl('settings-status', HTMLElement);
const elapsedSpan = requireEl('elapsed', HTMLElement);
const usageOutput = requireEl('usage', HTMLElement);
const quotaMeter = requireEl('quota', HTMLMeterElement);
const connectionSpan = requireEl('connection', HTMLElement);

let list: DiskEntry[] = [];
let manifest: RuntimeManifest | undefined;
let startError: Error | null = null;
let running = false;
let busy = false;
let vmSession: VmSessionHandle | null = null;
let started = 0;

function status(message: string): void {
  statusSpan.textContent = message;
  settingsStatus.textContent = message;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function sanitizeTerminalText(text: string): string {
  return Array.from(text, (ch) => {
    const code = ch.charCodeAt(0);
    return code < 32 || code === 127 ? ' ' : ch;
  }).join('');
}

function fail(error: unknown): void {
  console.error(error);
  const message = errorMessage(error);
  status(message);
  term.writeln(`\r\n\x1b[91m${sanitizeTerminalText(message)}\x1b[0m`);
}

const term = createTerminal({
  container: requireEl('terminal', HTMLElement),
  menu: document.getElementById('term-menu'),
  searchBar: document.getElementById('term-search'),
  ctrlButton: document.getElementById('ctrl'),
  focusButton: document.getElementById('focus'),
  keyButtons: document.querySelectorAll<HTMLButtonElement>('[data-key]'),
  onStatus: status,
  onTitle: (title) => {
    document.title = title ? `${title} — GNU/Arch Linux` : 'GNU/Arch Linux 終端機';
  },
});

term.onData((text) => {
  vmSession?.sendInput(text);
});
term.onBinary((value) => {
  vmSession?.sendInput(Uint8Array.from(value, (ch) => ch.charCodeAt(0)));
});
term.onResize(({ cols, rows }) => {
  vmSession?.resize(cols, rows);
});

function update(): void {
  const locked = busy || running;
  for (const control of [
    createBtn,
    importBtn,
    exportBtn,
    resizeBtn,
    deleteBtn,
    diskSelect,
    cpusSelect,
    memorySelect,
    proxyInput,
  ]) {
    control.disabled = locked;
  }
  if (!list.length) {
    exportBtn.disabled = true;
    resizeBtn.disabled = true;
    deleteBtn.disabled = true;
  }
  bootBtn.disabled =
    locked || !manifest || !list.length || !crossOriginIsolated;
  powerBtn.disabled = !running;
}

async function refresh(): Promise<void> {
  const previousId = diskSelect.value;
  list = await disks();
  diskSelect.replaceChildren();
  if (!list.length) {
    diskSelect.add(new Option('尚未建立磁碟', ''));
  }
  for (const disk of list) {
    const gib = (disk.bytes / 1024 ** 3).toFixed(1);
    diskSelect.add(new Option(`${disk.name} · ${gib} GiB`, disk.id));
  }
  if (list.some((disk) => disk.id === previousId)) {
    diskSelect.value = previousId;
  }

  const estimate = await navigator.storage.estimate();
  const usage = estimate.usage ?? 0;
  const quota = estimate.quota ?? 1;
  usageOutput.textContent = `${(usage / 1024 ** 3).toFixed(2)} / ${(quota / 1024 ** 3).toFixed(1)} GiB`;
  quotaMeter.value = quota > 0 ? usage / quota : 0;
  update();
}

function selectedDisk(): DiskEntry {
  const found = list.find((disk) => disk.id === diskSelect.value);
  if (!found) throw new Error('尚未選擇本機磁碟。');
  return found;
}

function registerAction(
  button: HTMLButtonElement,
  callback: () => Promise<void>,
): void {
  button.addEventListener('click', () => {
    void (async () => {
      if (busy) return;
      busy = true;
      update();
      try {
        await callback();
      } catch (error) {
        if (!(error instanceof DOMException && error.name === 'AbortError')) {
          fail(error);
        }
      } finally {
        busy = false;
        await refresh().catch(fail);
        update();
      }
    })();
  });
}

function reportImportProgress({ received, written }: ImportProgress): void {
  const mib = (received / 1024 ** 2).toFixed(0);
  const gib = (written / 1024 ** 3).toFixed(2);
  status(`寫入本機磁碟: ${mib} MiB 讀入 / ${gib} GiB 寫入`);
}

registerAction(createBtn, async () => {
  if (startError) throw startError;
  manifest ??= await loadManifest();
  const name = await tuiPrompt('建立磁碟', '為本機環境命名', 'Arch Linux');
  if (!name?.trim()) return;
  const { quota = 0, usage = 0 } = await navigator.storage.estimate();
  if (quota - usage < manifest.diskBytes) {
    throw new Error('可用配額不足以建立資料磁碟。');
  }
  await navigator.storage.persist();
  const assets = await cacheRuntime(manifest, status);
  const disk = await createDisk(
    await assets['data.kwsparse.gz'].getFile(),
    name.trim(),
    manifest.diskBytes,
  );
  await refresh();
  diskSelect.value = disk.id;
  status('本機磁碟已建立，開機檔案已完成離線快取。');
});

importBtn.onclick = () => {
  fileInput.click();
};

fileInput.onchange = () => {
  void (async () => {
    const file = fileInput.files?.[0];
    if (!file || running || busy) return;
    busy = true;
    update();
    try {
      const disk = await importDisk(file.stream(), {
        name: file.name.replace(/\.(raw|img)(\.gz)?$/i, ''),
        gzip: /\.gz$/i.test(file.name),
        progress: reportImportProgress,
      });
      await refresh();
      diskSelect.value = disk.id;
      status('磁碟匯入完成。');
    } catch (error) {
      fail(error);
    } finally {
      busy = false;
      fileInput.value = '';
      await refresh();
    }
  })();
};

registerAction(exportBtn, async () => {
  await exportDisk(selectedDisk());
  status('已啟動本機磁碟匯出。');
});

registerAction(deleteBtn, async () => {
  const disk = selectedDisk();
  if (
    await tuiConfirm('刪除磁碟', `永久刪除「${disk.name}」？此操作無法復原。`)
  ) {
    await removeDisk(disk);
    status('本機磁碟已刪除。');
  }
});

registerAction(resizeBtn, async () => {
  const disk = selectedDisk();
  const input = await tuiPrompt(
    '擴充容量',
    '新磁碟容量（GiB，只能擴充；下次開機會擴充 ext4 檔案系統）',
    String(Math.ceil(disk.bytes / 1024 ** 3) + 2),
  );
  if (input === null) return;
  const size = Number(input) * 1024 ** 3;
  const { usage = 0, quota = 0 } = await navigator.storage.estimate();
  if (size - disk.bytes > quota - usage) {
    throw new Error('可用儲存配額不足。');
  }
  await resizeDisk(disk, size);
  status('磁碟已擴充。');
});

registerAction(persistBtn, async () => {
  const granted = await navigator.storage.persist();
  status(
    granted
      ? '瀏覽器已允許保留網站資料。請仍定期匯出備份。'
      : '瀏覽器未授予持久儲存權限，請定期匯出備份。',
  );
});

function resolveCpus(setting: string): number {
  if (setting === 'auto') {
    const hardware = navigator.hardwareConcurrency || 2;
    return Math.min(4, Math.max(2, hardware));
  }
  const parsed = Number(setting);
  if (!Number.isFinite(parsed) || parsed < 1) return 1;
  return Math.min(4, Math.floor(parsed));
}

proxyInput.value = localStorage.getItem(STORAGE_KEYS.wisp) ?? '';
const storedCpus = localStorage.getItem(STORAGE_KEYS.cpus) ?? 'auto';
cpusSelect.value = Array.from(cpusSelect.options).some(
  (opt) => opt.value === storedCpus,
)
  ? storedCpus
  : 'auto';
const storedMemory = localStorage.getItem(STORAGE_KEYS.memory) ?? '1024';
memorySelect.value = Array.from(memorySelect.options).some(
  (opt) => opt.value === storedMemory,
)
  ? storedMemory
  : '1024';

registerAction(bootBtn, async () => {
  const diskEntry = selectedDisk();
  const activeManifest = manifest ?? (await loadManifest());
  manifest = activeManifest;
  const proxy = validateProxyUrl(proxyInput.value);
  localStorage.setItem(STORAGE_KEYS.wisp, proxy);
  localStorage.setItem(STORAGE_KEYS.cpus, cpusSelect.value);
  localStorage.setItem(STORAGE_KEYS.memory, memorySelect.value);
  const assets = await cacheRuntime(activeManifest, status);

  started = performance.now();
  running = true;
  update();
  term.reset();
  status(`正在啟動 ${diskEntry.name}`);

  try {
    await runVmSession({
      diskEntry,
      assets,
      memoryMiB: Number(memorySelect.value),
      cpus: resolveCpus(cpusSelect.value),
      proxy,
      cols: term.cols,
      rows: term.rows,
      onReady: (handle) => {
        vmSession = handle;
      },
      onStarted: () => {
        status(`${diskEntry.name} [執行中]`);
        term.focus();
      },
      onOutput: (bytes) => {
        term.write(bytes);
      },
      onExitClean: () => {
        status('環境已結束，現在可管理磁碟。');
      },
    });
  } finally {
    vmSession = null;
    running = false;
    elapsedSpan.textContent = '已停止';
    update();
  }
});

powerBtn.onclick = () => {
  void (async () => {
    if (
      running &&
      (await tuiConfirm(
        '關機',
        '儲存工作並回到登入 shell 後，按確定以 exit 正常關機。',
      ))
    ) {
      term.input('\x03exit\r', true);
    }
  })();
};

fullscreenBtn.onclick = () => {
  void (async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        const workspace = document.querySelector('.workspace');
        if (workspace instanceof HTMLElement) {
          await workspace.requestFullscreen();
        }
      }
    } catch (error) {
      fail(error);
    }
  })();
};

helpBtn.onclick = () => {
  helpDialog.showModal();
};

const headerNav = document.querySelector('header nav');
headerNav?.addEventListener('keydown', (event) => {
  if (!(event instanceof KeyboardEvent)) return;
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  const items = [...headerNav.querySelectorAll('button:enabled')].filter(
    (el): el is HTMLButtonElement => el instanceof HTMLButtonElement,
  );
  const index =
    document.activeElement instanceof HTMLButtonElement
      ? items.indexOf(document.activeElement)
      : -1;
  if (index === -1 || items.length < 2) return;
  event.preventDefault();
  const next =
    event.key === 'ArrowRight'
      ? (index + 1) % items.length
      : (index - 1 + items.length) % items.length;
  items[next].focus();
});

window.addEventListener('keydown', (event) => {
  if (!event.ctrlKey || !event.shiftKey || event.altKey || event.metaKey) {
    return;
  }
  const key = event.key.toLowerCase();
  if (event.code === 'KeyS' || key === 's') {
    event.preventDefault();
    if (helpDialog.open) helpDialog.close();
    else helpDialog.showModal();
  } else if ((event.code === 'KeyB' || key === 'b') && !bootBtn.disabled) {
    event.preventDefault();
    bootBtn.click();
  }
});

window.addEventListener('error', () => {
  if (running) {
    status('引擎發生錯誤。請重新載入頁面以釋放磁碟，再檢查環境。');
    powerBtn.disabled = true;
  }
});

window.addEventListener('beforeunload', (event) => {
  if (running || busy) {
    event.preventDefault();
  }
});

let installPrompt: BeforeInstallPromptEvent | null = null;
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  installPrompt = event;
  installBtn.hidden = false;
});

installBtn.onclick = () => {
  void (async () => {
    await installPrompt?.prompt();
    installPrompt = null;
    installBtn.hidden = true;
  })();
};

function updateConnectionStatus(): void {
  connectionSpan.textContent = navigator.onLine ? '網路可用' : '裝置離線';
}
window.addEventListener('online', updateConnectionStatus);
window.addEventListener('offline', updateConnectionStatus);
updateConnectionStatus();

setInterval(() => {
  if (running) {
    const seconds = Math.floor((performance.now() - started) / 1000);
    elapsedSpan.textContent = `${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, '0')} 執行中`;
  }
}, 1000);

async function start(): Promise<void> {
  const ready = await ensureIsolatedEnvironment(status);
  if (!ready) return;
  await refresh();
  manifest = await loadManifest();
  status('準備就緒。選擇或建立本機磁碟。');
  if (!list.length) {
    term.writeln('請在「設定」建立資料磁碟，再啟動 Arch Linux。');
  }
}

start()
  .catch((error: unknown) => {
    startError = error instanceof Error ? error : new Error(String(error));
    fail(error);
  })
  .finally(update);
