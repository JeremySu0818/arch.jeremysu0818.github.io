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
import { DEFAULT_WISP_PROXY, STORAGE_KEYS } from './shared/constants';
import {
  getBrowserLanguage,
  isSupportedLanguage,
  setLocale,
  type SupportedLanguage,
  t,
} from './shared/i18n';
import { type RuntimeManifest } from './shared/manifest';
import './style.css';
import { tuiConfirm, tuiPrompt } from './ui/dialog';
import { applyTranslations } from './ui/i18nDom';
import { createTerminal } from './ui/terminal';

function requireEl<T extends HTMLElement>(
  id: string,
  ctor: abstract new (...args: never[]) => T,
): T {
  const el = document.getElementById(id);
  if (!(el instanceof ctor)) {
    throw new Error(t('error.missingElement', { id }));
  }
  return el;
}

const languageSelect = requireEl('language', HTMLSelectElement);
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
let hasStopped = false;
let lastTerminalTitle = '';
let vmSession: VmSessionHandle | null = null;
let started = 0;

function applyLanguage(lang: SupportedLanguage): void {
  languageSelect.value = lang;
  setLocale(lang);
  applyTranslations();
  document.title = lastTerminalTitle
    ? t('app.titleWithHost', { title: lastTerminalTitle })
    : t('app.title');
}

const browserLanguages = navigator.languages.length
  ? navigator.languages
  : [navigator.language];
applyLanguage(
  getBrowserLanguage(
    localStorage.getItem(STORAGE_KEYS.language),
    browserLanguages,
  ),
);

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
    lastTerminalTitle = title;
    document.title = title
      ? t('app.titleWithHost', { title })
      : t('app.title');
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
    diskSelect.add(new Option(t('disk.noneOption'), ''));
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
  if (!found) throw new Error(t('error.noDiskSelected'));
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
  status(t('status.importProgress', { gib, mib }));
}

registerAction(createBtn, async () => {
  if (startError) throw startError;
  manifest ??= await loadManifest();
  const name = await tuiPrompt(
    t('dialog.createDiskTitle'),
    t('dialog.createDiskMessage'),
    'Arch Linux',
  );
  if (!name?.trim()) return;
  const { quota = 0, usage = 0 } = await navigator.storage.estimate();
  if (quota - usage < manifest.diskBytes) {
    throw new Error(t('error.insufficientQuotaCreate'));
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
  status(t('status.diskCreated'));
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
      status(t('status.diskImported'));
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
  status(t('status.diskExportStarted'));
});

registerAction(deleteBtn, async () => {
  const disk = selectedDisk();
  if (
    await tuiConfirm(
      t('dialog.deleteDiskTitle'),
      t('dialog.deleteDiskMessage', { name: disk.name }),
    )
  ) {
    await removeDisk(disk);
    status(t('status.diskDeleted'));
  }
});

registerAction(resizeBtn, async () => {
  const disk = selectedDisk();
  const input = await tuiPrompt(
    t('dialog.resizeDiskTitle'),
    t('dialog.resizeDiskMessage'),
    String(Math.ceil(disk.bytes / 1024 ** 3) + 2),
  );
  if (input === null) return;
  const size = Number(input) * 1024 ** 3;
  const { usage = 0, quota = 0 } = await navigator.storage.estimate();
  if (size - disk.bytes > quota - usage) {
    throw new Error(t('error.insufficientQuota'));
  }
  await resizeDisk(disk, size);
  status(t('status.diskResized'));
});

registerAction(persistBtn, async () => {
  const granted = await navigator.storage.persist();
  status(granted ? t('status.persistGranted') : t('status.persistDenied'));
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

const storedProxy = localStorage.getItem(STORAGE_KEYS.wisp) ?? '';
proxyInput.value = storedProxy === DEFAULT_WISP_PROXY ? '' : storedProxy;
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
  const customProxy = validateProxyUrl(proxyInput.value);
  const proxy = customProxy || DEFAULT_WISP_PROXY;
  if (customProxy) {
    localStorage.setItem(STORAGE_KEYS.wisp, customProxy);
  } else {
    localStorage.removeItem(STORAGE_KEYS.wisp);
  }
  localStorage.setItem(STORAGE_KEYS.cpus, cpusSelect.value);
  localStorage.setItem(STORAGE_KEYS.memory, memorySelect.value);
  const assets = await cacheRuntime(activeManifest, status);

  started = performance.now();
  running = true;
  update();
  term.reset();
  status(t('status.booting', { name: diskEntry.name }));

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
        status(t('status.running', { name: diskEntry.name }));
        term.focus();
      },
      onOutput: (bytes) => {
        term.write(bytes);
      },
      onExitClean: () => {
        status(t('status.exitedClean'));
      },
    });
  } finally {
    vmSession = null;
    running = false;
    hasStopped = true;
    elapsedSpan.textContent = t('elapsed.stopped');
    update();
  }
});

powerBtn.onclick = () => {
  void (async () => {
    if (
      running &&
      (await tuiConfirm(t('dialog.powerTitle'), t('dialog.powerMessage')))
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
    status(t('status.engineError'));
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
  connectionSpan.textContent = navigator.onLine
    ? t('connection.online')
    : t('connection.offline');
}
window.addEventListener('online', updateConnectionStatus);
window.addEventListener('offline', updateConnectionStatus);
updateConnectionStatus();

languageSelect.addEventListener('change', () => {
  if (!isSupportedLanguage(languageSelect.value)) return;
  localStorage.setItem(STORAGE_KEYS.language, languageSelect.value);
  applyLanguage(languageSelect.value);
  updateConnectionStatus();
  if (!running) {
    elapsedSpan.textContent = hasStopped
      ? t('elapsed.stopped')
      : t('elapsed.notStarted');
  }
  if (!running && !busy && manifest) {
    status(t('status.ready'));
  }
  void refresh().catch(fail);
});

setInterval(() => {
  if (running) {
    const seconds = Math.floor((performance.now() - started) / 1000);
    elapsedSpan.textContent = t('elapsed.running', {
      minutes: String(Math.floor(seconds / 60)),
      seconds: String(seconds % 60).padStart(2, '0'),
    });
  }
}, 1000);

async function start(): Promise<void> {
  const ready = await ensureIsolatedEnvironment(status);
  if (!ready) return;
  await refresh();
  manifest = await loadManifest();
  status(t('status.ready'));
  if (!list.length) {
    term.writeln(t('terminal.createDiskHint'));
  }
}

start()
  .catch((error: unknown) => {
    startError = error instanceof Error ? error : new Error(String(error));
    fail(error);
  })
  .finally(update);
