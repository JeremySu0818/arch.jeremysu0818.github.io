import { type RuntimeAssetName } from './constants';
import { type SupportedLanguage } from './i18n';

export type RuntimeAssetHandles<TFileHandle> = Record<
  RuntimeAssetName,
  TFileHandle
>;

export interface WorkerBootPayload<TDiskHandle, TAssetHandle = TDiskHandle> {
  readonly type: 'boot';
  readonly assets: RuntimeAssetHandles<TAssetHandle>;
  readonly disk: TDiskHandle;
  readonly memoryMiB: number;
  readonly cpus: number;
  readonly proxy: string;
  readonly cols: number;
  readonly rows: number;
  readonly locale: SupportedLanguage;
}

export type WorkerCommand<TDiskHandle, TAssetHandle = TDiskHandle> =
  | WorkerBootPayload<TDiskHandle, TAssetHandle>
  | { readonly type: 'input'; readonly text: Uint8Array | string }
  | { readonly type: 'resize'; readonly cols: number; readonly rows: number }
  | { readonly type: 'poweroff' };

export type WorkerStatusKey = 'worker.preparingFs' | 'worker.loadingWasm';

export type WorkerEvent =
  | { readonly type: 'status'; readonly key: WorkerStatusKey }
  | { readonly type: 'started' }
  | { readonly type: 'output'; readonly bytes: Uint8Array }
  | { readonly type: 'error'; readonly message: string }
  | { readonly type: 'exit'; readonly code: number; readonly reason: string };
