declare const WORKER_FILE: string;

import { getLocale, t } from '../shared/i18n';
import {
  type RuntimeAssetHandles,
  type WorkerCommand,
  type WorkerEvent,
  type WorkerStatusKey,
} from '../shared/protocol';
import { diskDirectory, type DiskEntry, exclusive } from './diskStorage';

export interface VmSessionHandle {
  sendInput(text: Uint8Array | string): void;
  resize(cols: number, rows: number): void;
  powerOff(): void;
}

export interface RunVmSessionOptions {
  readonly diskEntry: DiskEntry;
  readonly assets: RuntimeAssetHandles<FileSystemFileHandle>;
  readonly memoryMiB: number;
  readonly cpus: number;
  readonly proxy: string;
  readonly cols: number;
  readonly rows: number;
  readonly onReady: (handle: VmSessionHandle) => void;
  readonly onStatus?: (key: WorkerStatusKey) => void;
  readonly onStarted: () => void;
  readonly onOutput: (bytes: Uint8Array) => void;
  readonly onExitClean: () => void;
}

export function validateProxyUrl(rawProxy: string): string {
  const proxy = rawProxy.trim();
  if (!proxy) return '';
  const url = new URL(proxy);
  const isLocalHost = ['localhost', '127.0.0.1', '[::1]'].includes(
    location.hostname,
  );
  if (url.protocol !== 'wss:' && !(isLocalHost && url.protocol === 'ws:')) {
    throw new Error(t('vm.insecureProxy'));
  }
  if (url.username || url.password) {
    throw new Error(t('vm.proxyCredentialsForbidden'));
  }
  return proxy;
}

function postCommand(
  worker: Worker,
  command: WorkerCommand<FileSystemFileHandle>,
): void {
  worker.postMessage(command);
}

export async function runVmSession({
  diskEntry,
  assets,
  memoryMiB,
  cpus,
  proxy,
  cols,
  rows,
  onReady,
  onStatus,
  onStarted,
  onOutput,
  onExitClean,
}: RunVmSessionOptions): Promise<void> {
  await exclusive(diskEntry.id, async () => {
    const disk = await (await diskDirectory()).getFileHandle(diskEntry.file);
    const worker = new Worker(new URL(WORKER_FILE, location.href), {
      type: 'module',
    });
    onReady({
      sendInput: (text) => {
        postCommand(worker, { type: 'input', text });
      },
      resize: (nextCols, nextRows) => {
        postCommand(worker, { type: 'resize', cols: nextCols, rows: nextRows });
      },
      powerOff: () => {
        postCommand(worker, { type: 'poweroff' });
      },
    });

    try {
      await new Promise<void>((resolve, reject) => {
        worker.onmessage = ({ data }: MessageEvent<WorkerEvent>) => {
          switch (data.type) {
            case 'status':
              onStatus?.(data.key);
              break;
            case 'output':
              onOutput(data.bytes);
              break;
            case 'started':
              onStarted();
              break;
            case 'error':
              reject(new Error(data.message));
              break;
            case 'exit':
              if (data.code !== 0) {
                reject(
                  new Error(
                    t('vm.kernelStopped', {
                      code: String(data.code),
                      reason: data.reason,
                    }),
                  ),
                );
              } else {
                onExitClean();
                resolve();
              }
              break;
          }
        };
        worker.onerror = (event) => {
          reject(new Error(event.message || t('vm.workerAborted')));
        };
        worker.onmessageerror = () => {
          reject(new Error(t('vm.workerMessageUnreadable')));
        };
        postCommand(worker, {
          type: 'boot',
          assets,
          disk,
          memoryMiB,
          cpus,
          proxy,
          cols,
          rows,
          locale: getLocale(),
        });
      });
    } finally {
      worker.terminate();
    }
  });
}
