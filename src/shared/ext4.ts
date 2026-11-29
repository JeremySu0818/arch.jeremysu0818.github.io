import { t } from './i18n';

export interface SliceableBinary {
  readonly size: number;
  slice(start?: number, end?: number): { arrayBuffer(): Promise<ArrayBuffer> };
}

export async function validateExt4(file: SliceableBinary): Promise<void> {
  if (file.size < 2048) throw new Error(t('ext4.tooSmall'));
  const view = new DataView(await file.slice(1024, 2048).arrayBuffer());
  if (file.size % 512 !== 0) throw new Error(t('ext4.sectorAligned'));
  if (view.getUint16(56, true) !== 0xef53) {
    throw new Error(t('ext4.unpartitionedRequired'));
  }
  const labelBytes = new Uint8Array(view.buffer, 120, 16);
  const nullIndex = labelBytes.indexOf(0);
  const label = String.fromCharCode(
    ...(nullIndex === -1 ? labelBytes : labelBytes.subarray(0, nullIndex)),
  );
  if (label !== 'kwdata') {
    throw new Error(t('ext4.labelRequired'));
  }
}
