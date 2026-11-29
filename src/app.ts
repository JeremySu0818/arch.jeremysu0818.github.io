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
import { isQuotaExceededError } from './shared/errors';
import {
  getBrowserLanguage,
  isSupportedLanguage,
  type MessageKey,
  setLocale,
  type SupportedLanguage,
  t,
} from './shared/i18n';
import { type RuntimeManifest } from './shared/manifest';
import { type RuntimeAssetHandles } from './shared/protocol';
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
let initializing = true;
let running = false;
let busy = false;
let hasStopped = false;
let lastTerminalTitle = '';
let vmSession: VmSessionHandle | null = null;
let started = 0;

type StatusTone = 'normal' | 'busy' | 'error';
let statusTone: StatusTone = 'busy';
let renderStatusText: () => string = () => t('status.checking');

function applyStatusDisplay(): void {
  const message = renderStatusText();
  statusSpan.textContent = message;
  settingsStatus.textContent = message;
  if (statusTone === 'normal') {
    delete statusSpan.dataset.tone;
    delete settingsStatus.dataset.tone;
  } else {
    statusSpan.dataset.tone = statusTone;
    settingsStatus.dataset.tone = statusTone;
  }
}

function setStatusKey(
  key: MessageKey,
  params?: Record<string, string>,
  tone: StatusTone = 'normal',
): void {
  statusTone = tone;
  renderStatusText = () => t(key, params);
  applyStatusDisplay();
}

function setStatusText(message: string, tone: StatusTone = 'normal'): void {
  statusTone = tone;
  renderStatusText = () => message;
  applyStatusDisplay();
}

function status(message: string): void {
  setStatusText(message, 'normal');
}

function setBusyStatus(
  key: MessageKey,
  params?: Record<string, string>,
): void {
  setStatusKey(key, params, 'busy');
}

function setBusyStatusText(message: string): void {
  setStatusText(message, 'busy');
}

function applyLanguage(lang: SupportedLanguage): void {
  languageSelect.value = lang;
  setLocale(lang);
  applyTranslations();
  applyStatusDisplay();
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

function errorMessage(error: unknown): string {
  if (isQuotaExceededError(error)) return t('error.insufficientQuota');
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
  setStatusText(message, 'error');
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
  const locked = initializing || busy || running;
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
  bootBtn.disabled = locked || !manifest || !crossOriginIsolated;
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
        if (error instanceof DOMException && error.name === 'AbortError') {
          if (statusTone === 'busy') {
            setStatusKey('status.ready');
          }
        } else {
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
  setBusyStatus('status.importProgress', { gib, mib });
}

function parseNumberedSuffix(name: string): {
  readonly base: string;
  readonly nextIndex: number;
} {
  if (name.endsWith(')')) {
    const open = name.lastIndexOf(' (');
    if (open > 0) {
      const digits = name.slice(open + 2, -1);
      if (/^\d+$/.test(digits)) {
        const parsed = Number(digits);
        if (Number.isSafeInteger(parsed) && parsed >= 2) {
          return { base: name.slice(0, open), nextIndex: parsed + 1 };
        }
      }
    }
  }
  return { base: name, nextIndex: 2 };
}

function uniqueDiskName(
  desiredName: string,
  existingDisks: readonly DiskEntry[],
): string {
  const existing = new Set(existingDisks.map((disk) => disk.name));
  if (!existing.has(desiredName)) return desiredName;
  const { base, nextIndex } = parseNumberedSuffix(desiredName);
  let index = nextIndex;
  while (existing.has(`${base} (${String(index)})`)) {
    index += 1;
  }
  return `${base} (${String(index)})`;
}

async function provisionDisk(
  diskName: string,
  activeManifest: RuntimeManifest,
): Promise<{
  readonly diskEntry: DiskEntry;
  readonly assets: RuntimeAssetHandles<FileSystemFileHandle>;
}> {
  const finalName = uniqueDiskName(diskName, await disks());
  setBusyStatus('status.preparingStorage');
  const { quota = 0, usage = 0 } = await navigator.storage.estimate();
  if (quota - usage < activeManifest.diskBytes) {
    throw new Error(t('error.insufficientQuotaCreate'));
  }
  await navigator.storage.persist();
  const assets = await cacheRuntime(activeManifest, setBusyStatusText);
  setBusyStatus('status.creatingDisk', { name: finalName });
  const disk = await createDisk(
    await assets['data.kwsparse.gz'].getFile(),
    finalName,
    activeManifest.diskBytes,
    () => {
      setBusyStatus('status.verifyingFs');
    },
  );
  setBusyStatus('status.refreshingDisks');
  await refresh();
  diskSelect.value = disk.id;
  return { diskEntry: selectedDisk(), assets };
}

registerAction(createBtn, async () => {
  if (startError) throw startError;
  const name = await tuiPrompt(
    t('dialog.createDiskTitle'),
    t('dialog.createDiskMessage'),
    uniqueDiskName('Arch Linux', list),
  );
  if (!name?.trim()) return;
  if (!manifest) {
    setBusyStatus('status.loadingManifest');
    manifest = await loadManifest();
  }
  await provisionDisk(name.trim(), manifest);
  setStatusKey('status.diskCreated');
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
    setBusyStatus('status.importingDisk');
    try {
      const importedName = uniqueDiskName(
        file.name.replace(/\.(raw|img)(\.gz)?$/i, ''),
        await disks(),
      );
      const disk = await importDisk(file.stream(), {
        name: importedName,
        gzip: /\.gz$/i.test(file.name),
        progress: reportImportProgress,
        onVerifying: () => {
          setBusyStatus('status.verifyingFs');
        },
      });
      setBusyStatus('status.refreshingDisks');
      await refresh();
      diskSelect.value = disk.id;
      setStatusKey('status.diskImported');
    } catch (error) {
      fail(error);
    } finally {
      busy = false;
      fileInput.value = '';
      await refresh().catch(fail);
      update();
    }
  })();
};

registerAction(exportBtn, async () => {
  const disk = selectedDisk();
  setBusyStatus('status.exportingDisk', { name: disk.name });
  await exportDisk(disk);
  setStatusKey('status.diskExportStarted');
});

registerAction(deleteBtn, async () => {
  const disk = selectedDisk();
  if (
    await tuiConfirm(
      t('dialog.deleteDiskTitle'),
      t('dialog.deleteDiskMessage', { name: disk.name }),
    )
  ) {
    setBusyStatus('status.deletingDisk', { name: disk.name });
    await removeDisk(disk);
    setStatusKey('status.diskDeleted');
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
  setBusyStatus('status.resizingDisk', { name: disk.name });
  await resizeDisk(disk, size);
  setStatusKey('status.diskResized');
});

registerAction(persistBtn, async () => {
  setBusyStatus('status.requestingPersist');
  const granted = await navigator.storage.persist();
  setStatusKey(granted ? 'status.persistGranted' : 'status.persistDenied');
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
  if (startError) throw startError;
  if (!manifest) {
    setBusyStatus('status.loadingManifest');
    manifest = await loadManifest();
  }
  const customProxy = validateProxyUrl(proxyInput.value);
  const proxy = customProxy || DEFAULT_WISP_PROXY;
  if (customProxy) {
    localStorage.setItem(STORAGE_KEYS.wisp, customProxy);
  } else {
    localStorage.removeItem(STORAGE_KEYS.wisp);
  }
  localStorage.setItem(STORAGE_KEYS.cpus, cpusSelect.value);
  localStorage.setItem(STORAGE_KEYS.memory, memorySelect.value);
  const { diskEntry, assets } = list.length
    ? {
        diskEntry: selectedDisk(),
        assets: await cacheRuntime(manifest, setBusyStatusText),
      }
    : await provisionDisk('Arch Linux', manifest);

  started = performance.now();
  running = true;
  update();
  term.reset();
  setBusyStatus('status.booting', { name: diskEntry.name });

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
      onStatus: (key) => {
        setBusyStatus(key);
      },
      onStarted: () => {
        setStatusKey('status.running', { name: diskEntry.name });
        term.focus();
      },
      onOutput: (bytes) => {
        term.write(bytes);
      },
      onExitClean: () => {
        setStatusKey('status.exitedClean');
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

function isRunning(): boolean {
  return running;
}

powerBtn.onclick = () => {
  void (async () => {
    const activeSession = vmSession;
    if (!running || !activeSession) return;
    powerBtn.disabled = true;
    setBusyStatus('status.poweringOff');
    term.input('\x03', true);
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 250);
    });
    if (vmSession !== activeSession || !isRunning()) return;
    term.input('exit\r', true);
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 1500);
    });
    if (vmSession !== activeSession || !isRunning()) return;
    activeSession.powerOff();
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
    setStatusKey('status.engineError', undefined, 'error');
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
  const ready = await ensureIsolatedEnvironment(setBusyStatusText);
  if (!ready) return;
  setBusyStatus('status.loadingDisks');
  await refresh();
  setBusyStatus('status.loadingManifest');
  manifest = await loadManifest();
  initializing = false;
  setStatusKey('status.ready');
  if (!list.length) {
    term.writeln(t('terminal.createDiskHint'));
  }
}

update();
start()
  .catch((error: unknown) => {
    initializing = false;
    startError = error instanceof Error ? error : new Error(String(error));
    fail(error);
  })
  .finally(update);
