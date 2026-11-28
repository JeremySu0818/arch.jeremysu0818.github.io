export interface SliceableBinary {
  readonly size: number;
  slice(start?: number, end?: number): { arrayBuffer(): Promise<ArrayBuffer> };
}

export async function validateExt4(file: SliceableBinary): Promise<void> {
  if (file.size < 2048) throw new Error('磁碟過小。');
  const view = new DataView(await file.slice(1024, 2048).arrayBuffer());
  if (file.size % 512 !== 0) throw new Error('ext4 映像大小必須對齊磁區。');
  if (view.getUint16(56, true) !== 0xef53) {
    throw new Error('請匯入未分割的 ext4 raw 檔案系統映像。');
  }
  const labelBytes = new Uint8Array(view.buffer, 120, 16);
  const nullIndex = labelBytes.indexOf(0);
  const label = String.fromCharCode(
    ...(nullIndex === -1 ? labelBytes : labelBytes.subarray(0, nullIndex)),
  );
  if (label !== 'kwdata') {
    throw new Error('需要卷標為 kwdata 的 ext4 資料磁碟。');
  }
}
