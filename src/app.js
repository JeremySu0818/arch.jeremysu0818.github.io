import {
  diskDirectory,
  createDisk,
  disks,
  importDisk,
  exportDisk,
  removeDisk,
  resizeDisk,
  exclusive,
} from './storage.js';
import { loadManifest, cacheRuntime } from './runtime.js';
import { createTerminal } from './terminal.js';
import './style.css';

const $ = (id) => document.getElementById(id);

let list = [];
let manifest;
let startError = null;
let running = false;
let busy = false;
let worker;
let started;

const status = (message) => {
  $('status').textContent = message;
  $('settings-status').textContent = message;
};

const term = createTerminal({
  container: $('terminal'),
  menu: $('term-menu'),
  searchBar: $('term-search'),
  ctrlButton: $('ctrl'),
  focusButton: $('focus'),
  keyButtons: document.querySelectorAll('[data-key]'),
  onStatus: status,
  onTitle: (title) => {
    document.title = title
      ? `${title} — GNU/Arch Linux`
      : 'GNU/Arch Linux 終端機';
  },
});

term.onData((text) => worker?.postMessage({ type: 'input', text }));
term.onBinary((value) =>
  worker?.postMessage({
    type: 'input',
    text: Uint8Array.from(value, (ch) => ch.charCodeAt(0)),
  }),
);
term.onResize(({ cols, rows }) =>
  worker?.postMessage({ type: 'resize', cols, rows }),
);

const fail = (error) => {
  console.error(error);
  status(error.message || String(error));
  term.writeln(
    `\r\n\x1b[91m${String(error.message || error).replace(/[\x00-\x1f\x7f]/g, ' ')}\x1b[0m`,
  );
};

function openTuiDialog({ title, message, mode, defaultValue = '' }) {
  return new Promise((resolve) => {
    const dialog = $('tui-dialog');
    const form = $('tui-dialog-form');
    const input = $('tui-dialog-input');
    const ok = $('tui-dialog-ok');
    const cancel = $('tui-dialog-cancel');
    const close = $('tui-dialog-close');

    $('tui-dialog-title').textContent = title;
    $('tui-dialog-message').textContent = message;
    const isPrompt = mode === 'prompt';
    input.hidden = !isPrompt;
    input.value = isPrompt ? defaultValue : '';

    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      form.removeEventListener('submit', onSubmit);
      cancel.removeEventListener('click', onCancel);
      close.removeEventListener('click', onCancel);
      dialog.removeEventListener('cancel', onCancel);
      dialog.removeEventListener('keydown', onKeyDown);
      if (dialog.open) dialog.close();
      resolve(result);
    };

    const onSubmit = (event) => {
      event.preventDefault();
      finish(isPrompt ? input.value : true);
    };
    const onCancel = (event) => {
      event?.preventDefault();
      finish(isPrompt ? null : false);
    };
    const onKeyDown = (event) => {
      if (
        (event.key === 'ArrowLeft' || event.key === 'ArrowRight') &&
        (document.activeElement === ok || document.activeElement === cancel)
      ) {
        event.preventDefault();
        (document.activeElement === ok ? cancel : ok).focus();
      }
    };

    form.addEventListener('submit', onSubmit);
    cancel.addEventListener('click', onCancel);
    close.addEventListener('click', onCancel);
    dialog.addEventListener('cancel', onCancel);
    dialog.addEventListener('keydown', onKeyDown);

    dialog.showModal();
    if (isPrompt) {
      input.focus();
      input.select();
    } else {
      ok.focus();
    }
  });
}

const tuiConfirm = (title, message) =>
  openTuiDialog({ title, message, mode: 'confirm' });
const tuiPrompt = (title, message, defaultValue = '') =>
  openTuiDialog({ title, message, mode: 'prompt', defaultValue });

function update() {
  for (const id of [
    'create',
    'import',
    'export',
    'resize',
    'delete',
    'disk',
    'memory',
    'proxy',
  ]) {
    $(id).disabled = busy || running;
  }
  for (const id of ['export', 'resize', 'delete']) {
    $(id).disabled ||= !list.length;
  }
  $('boot').disabled =
    busy || running || !manifest || !list.length || !crossOriginIsolated;
  $('power').disabled = !running;
}

async function refresh() {
  const old = $('disk').value;
  list = await disks();
  $('disk').replaceChildren();
  if (!list.length) $('disk').add(new Option('尚未建立磁碟', ''));
  for (const d of list) {
    $('disk').add(
      new Option(`${d.name} · ${(d.bytes / 1024 ** 3).toFixed(1)} GiB`, d.id),
    );
  }
  if (list.some((d) => d.id === old)) $('disk').value = old;

  const estimate = await navigator.storage.estimate();
  $('usage').textContent =
    `${(estimate.usage / 1024 ** 3).toFixed(2)} / ${(estimate.quota / 1024 ** 3).toFixed(1)} GiB`;
  $('quota').value = estimate.usage / estimate.quota;
  update();
}

const selected = () => list.find((d) => d.id === $('disk').value);

function action(id, callback) {
  $(id).addEventListener('click', async () => {
    if (busy) return;
    busy = true;
    update();
    try {
      await callback();
    } catch (error) {
      if (error.name !== 'AbortError') fail(error);
    } finally {
      busy = false;
      await refresh().catch(fail);
      update();
    }
  });
}

function progress({ received, written }) {
  status(
    `寫入本機磁碟: ${(received / 1024 ** 2).toFixed(0)} MiB 讀入 / ${(written / 1024 ** 3).toFixed(2)} GiB 寫入`,
  );
}

action('create', async () => {
  if (startError) throw startError;
  if (!manifest) manifest = await loadManifest();
  const name = await tuiPrompt('建立磁碟', '為本機環境命名', 'Arch Linux');
  if (!name?.trim()) return;
  const { quota, usage } = await navigator.storage.estimate();
  if (quota - usage < manifest.diskBytes)
    throw new Error('可用配額不足以建立資料磁碟。');
  await navigator.storage.persist();
  const assets = await cacheRuntime(manifest, status);
  const disk = await createDisk(
    await assets['data.kwsparse.gz'].getFile(),
    name.trim(),
    manifest.diskBytes,
  );
  await refresh();
  $('disk').value = disk.id;
  status('本機磁碟已建立，開機檔案已完成離線快取。');
});

$('import').onclick = () => $('file').click();

$('file').onchange = async () => {
  const file = $('file').files[0];
  if (!file || running || busy) return;
  busy = true;
  update();
  try {
    const d = await importDisk(file.stream(), {
      name: file.name.replace(/\.(raw|img)(\.gz)?$/i, ''),
      gzip: /\.gz$/i.test(file.name),
      progress,
    });
    await refresh();
    $('disk').value = d.id;
    status('磁碟匯入完成。');
  } catch (error) {
    fail(error);
  } finally {
    busy = false;
    $('file').value = '';
    await refresh();
  }
};

action('export', async () => {
  await exportDisk(selected());
  status('已啟動本機磁碟匯出。');
});

action('delete', async () => {
  const d = selected();
  if (await tuiConfirm('刪除磁碟', `永久刪除「${d.name}」？此操作無法復原。`)) {
    await removeDisk(d);
    status('本機磁碟已刪除。');
  }
});

action('resize', async () => {
  const d = selected();
  const input = await tuiPrompt(
    '擴充容量',
    '新磁碟容量（GiB，只能擴充；下次開機會擴充 ext4 檔案系統）',
    String(Math.ceil(d.bytes / 1024 ** 3) + 2),
  );
  if (input === null) return;
  const size = Number(input) * 1024 ** 3;
  const { usage, quota } = await navigator.storage.estimate();
  if (size - d.bytes > quota - usage) throw new Error('可用儲存配額不足。');
  await resizeDisk(d, size);
  status('磁碟已擴充。');
});

action('persist', async () => {
  status(
    (await navigator.storage.persist())
      ? '瀏覽器已允許保留網站資料。請仍定期匯出備份。'
      : '瀏覽器未授予持久儲存權限，請定期匯出備份。',
  );
});

$('proxy').value = localStorage.getItem('arch-wisp') || '';
$('memory').value = localStorage.getItem('arch-memory') || '1024';

action('boot', async () => {
  const d = selected();
  const proxy = $('proxy').value.trim();
  if (proxy) {
    const u = new URL(proxy);
    if (
      u.protocol !== 'wss:' &&
      !(
        ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) &&
        u.protocol === 'ws:'
      )
    ) {
      throw new Error('請使用安全的 wss:// 網路代理。');
    }
    if (u.username || u.password)
      throw new Error('代理網址不可包含使用者密碼。');
  }
  localStorage.setItem('arch-wisp', proxy);
  localStorage.setItem('arch-memory', $('memory').value);
  const assets = await cacheRuntime(manifest, status);

  await exclusive(d.id, async () => {
    const disk = await (await diskDirectory()).getFileHandle(d.file);
    worker = new Worker(new URL('./kernel-worker.js', location.href), {
      type: 'module',
    });
    started = performance.now();
    running = true;
    update();
    term.reset();
    status(`正在啟動 ${d.name}`);
    try {
      await new Promise((resolve, reject) => {
        worker.onmessage = ({ data }) => {
          switch (data.type) {
            case 'output':
              term.write(data.bytes);
              break;
            case 'started':
              status(`${d.name} [執行中]`);
              term.focus();
              break;
            case 'error':
              reject(new Error(data.message));
              break;
            case 'exit':
              if (data.code !== 0)
                reject(new Error(`核心已停止（${data.code}）${data.reason}`));
              else {
                status('環境已結束，現在可管理磁碟。');
                resolve();
              }
              break;
          }
        };
        worker.onerror = (event) =>
          reject(new Error(event.message || '核心 Worker 中止。'));
        worker.onmessageerror = () =>
          reject(new Error('核心 Worker 訊息無法解析。'));
        worker.postMessage({
          type: 'boot',
          assets,
          disk,
          memoryMiB: Number($('memory').value),
          proxy,
          cols: term.cols,
          rows: term.rows,
        });
      });
    } finally {
      worker.terminate();
      worker = null;
      running = false;
      $('elapsed').textContent = '已停止';
      update();
    }
  });
});

$('power').onclick = async () => {
  if (
    running &&
    (await tuiConfirm(
      '關機',
      '儲存工作並回到登入 shell 後，按確定以 exit 正常關機。',
    ))
  ) {
    term.input('\x03exit\r', true);
  }
};

$('fullscreen').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.querySelector('.workspace').requestFullscreen();
  } catch (error) {
    fail(error);
  }
};

$('help').onclick = () => $('help-dialog').showModal();

const headerNav = document.querySelector('header nav');
headerNav?.addEventListener('keydown', (event) => {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  const items = [...headerNav.querySelectorAll('button:enabled')];
  const index = items.indexOf(document.activeElement);
  if (index === -1 || items.length < 2) return;
  event.preventDefault();
  const next =
    event.key === 'ArrowRight'
      ? (index + 1) % items.length
      : (index - 1 + items.length) % items.length;
  items[next].focus();
});

window.addEventListener('keydown', (event) => {
  if (!event.ctrlKey || !event.shiftKey || event.altKey || event.metaKey)
    return;
  const key = event.key.toLowerCase();
  if (event.code === 'KeyS' || key === 's') {
    event.preventDefault();
    const dlg = $('help-dialog');
    if (dlg.open) dlg.close();
    else dlg.showModal();
  } else if ((event.code === 'KeyB' || key === 'b') && !$('boot').disabled) {
    event.preventDefault();
    $('boot').click();
  }
});

window.addEventListener('error', () => {
  if (running) {
    status('引擎發生錯誤。請重新載入頁面以釋放磁碟，再檢查環境。');
    $('power').disabled = true;
  }
});

window.addEventListener('beforeunload', (event) => {
  if (running || busy) {
    event.preventDefault();
    event.returnValue = '';
  }
});

let installPrompt;
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  installPrompt = event;
  $('install').hidden = false;
});
$('install').onclick = async () => {
  await installPrompt?.prompt();
  installPrompt = null;
  $('install').hidden = true;
};

function connection() {
  $('connection').textContent = navigator.onLine ? '網路可用' : '裝置離線';
}
window.addEventListener('online', connection);
window.addEventListener('offline', connection);
connection();

setInterval(() => {
  if (running) {
    const seconds = Math.floor((performance.now() - started) / 1000);
    $('elapsed').textContent =
      `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} 執行中`;
  }
}, 1000);

async function start() {
  if (
    !isSecureContext ||
    !navigator.storage?.getDirectory ||
    !navigator.locks ||
    !window.WebAssembly
  ) {
    throw new Error('此環境需要 HTTPS、WebAssembly、Web Locks 與 OPFS 支援。');
  }
  if (!('serviceWorker' in navigator)) {
    throw new Error('瀏覽器未提供 Service Worker，無法建立離線與隔離環境。');
  }
  const registration = await navigator.serviceWorker.register('./sw.js', {
    scope: './',
  });
  await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) {
    if (registration.active && !sessionStorage.getItem('arch-sw-reloaded')) {
      sessionStorage.setItem('arch-sw-reloaded', '1');
      status('正在啟用本機隔離環境…');
      location.reload();
      return;
    }
    if (!registration.active) {
      status('正在啟用本機隔離環境…');
      await new Promise((resolve) =>
        navigator.serviceWorker.addEventListener('controllerchange', resolve, {
          once: true,
        }),
      );
      location.reload();
      return;
    }
  }
  sessionStorage.removeItem('arch-sw-reloaded');
  if (!crossOriginIsolated) {
    throw new Error(
      '跨來源隔離尚未啟用，無法配置 SharedArrayBuffer。請關閉同網域舊分頁後重新開啟。',
    );
  }
  if (
    typeof WebAssembly.Suspending !== 'function' ||
    typeof WebAssembly.promising !== 'function'
  ) {
    throw new Error('此瀏覽器缺少 WebAssembly JSPI，無法啟動核心。');
  }
  await refresh();
  manifest = await loadManifest();
  status('準備就緒。選擇或建立本機磁碟。');
  if (!list.length)
    term.writeln('請在「設定」建立資料磁碟，再啟動 Arch Linux。');
}

start()
  .catch((error) => {
    startError = error;
    fail(error);
  })
  .finally(update);

export { term as terminal };
