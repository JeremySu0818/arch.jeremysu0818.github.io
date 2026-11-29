import { REQUIRED_RUNTIME_FILES, type RuntimeAssetName } from './constants';
import { t } from './i18n';

export interface RuntimeManifestFile {
  readonly name: RuntimeAssetName;
  readonly bytes: number;
  readonly sha256: string;
}

export interface RuntimeManifest {
  readonly schema: 2;
  readonly arch: 'x86_64';
  readonly diskBytes: number;
  readonly files: readonly RuntimeManifestFile[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function validateManifestEntry(
  files: readonly unknown[],
  name: RuntimeAssetName,
): RuntimeManifestFile {
  const entry = files.find((item) => isRecord(item) && item.name === name);
  if (
    !isRecord(entry) ||
    typeof entry.sha256 !== 'string' ||
    !/^[a-f0-9]{64}$/.test(entry.sha256) ||
    typeof entry.bytes !== 'number' ||
    !Number.isSafeInteger(entry.bytes) ||
    entry.bytes <= 0
  ) {
    throw new Error(t('manifest.invalidField', { name }));
  }
  return {
    name,
    bytes: entry.bytes,
    sha256: entry.sha256,
  };
}

export function parseRuntimeManifest(raw: unknown): RuntimeManifest {
  if (
    !isRecord(raw) ||
    raw.schema !== 2 ||
    raw.arch !== 'x86_64' ||
    typeof raw.diskBytes !== 'number' ||
    !Number.isSafeInteger(raw.diskBytes) ||
    raw.diskBytes < 2048 ||
    !Array.isArray(raw.files) ||
    raw.files.length !== REQUIRED_RUNTIME_FILES.length
  ) {
    throw new Error(t('manifest.unsupported'));
  }

  const files = REQUIRED_RUNTIME_FILES.map((name) =>
    validateManifestEntry(raw.files as readonly unknown[], name),
  );

  return {
    schema: 2,
    arch: 'x86_64',
    diskBytes: raw.diskBytes,
    files,
  };
}
