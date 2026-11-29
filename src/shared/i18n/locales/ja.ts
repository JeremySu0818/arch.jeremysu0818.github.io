import type { Messages } from '../types';

export const jaCopy: Messages = {
  'app.title': 'GNU/Arch Linux ターミナル',
  'app.titleWithHost': '{title} — GNU/Arch Linux',
  'common.cancel': 'キャンセル',
  'common.close': '閉じる',
  'common.ok': 'OK',
  'connection.offline': 'オフライン',
  'connection.online': 'オンライン',
  'dialog.confirmTitle': '確認',
  'dialog.createDiskMessage': 'ローカル環境の名前を入力',
  'dialog.createDiskTitle': 'ディスク作成',
  'dialog.deleteDiskMessage':
    '「{name}」を完全に削除しますか？この操作は取り消せません。',
  'dialog.deleteDiskTitle': 'ディスク削除',
  'dialog.powerMessage':
    '作業を保存してログインシェルに戻った後、OK を押して exit で正常終了します。',
  'dialog.powerTitle': 'シャットダウン',
  'dialog.resizeDiskMessage':
    '新しいディスク容量（GiB、拡張のみ。次回起動時に ext4 ファイルシステムが拡張されます）',
  'dialog.resizeDiskTitle': '容量拡張',
  'disk.downloadIncomplete': 'イメージのダウンロードが不完全です。',
  'disk.imageExceedsDeclaredSize': 'イメージが宣言されたサイズを超えています。',
  'disk.inUse':
    'このディスクは別のタブで使用中です。先にそのセッションを閉じてください。',
  'disk.newSizeMustBeLarger':
    '新しいサイズは現在のサイズより大きくする必要があります。',
  'disk.noneOption': 'ディスクが作成されていません',
  'disk.sha256Failed':
    'イメージの SHA-256 検証に失敗したため、ダウンロードを破棄しました。',
  'disk.templateSizeMismatch':
    'ディスクテンプレートのサイズがマニフェストと一致しません。',
  'elapsed.notStarted': '未起動',
  'elapsed.running': '{minutes}:{seconds} 実行中',
  'elapsed.stopped': '停止済み',
  'error.insufficientQuota': '利用可能なストレージ容量が不足しています。',
  'error.insufficientQuotaCreate':
    'データディスクを作成するための空き容量が不足しています。',
  'error.missingElement': 'UI 要素 #{id} が見つかりません',
  'error.noDiskSelected': 'ローカルディスクが選択されていません。',
  'ext4.labelRequired': 'ラベルが kwdata の ext4 データディスクが必要です。',
  'ext4.sectorAligned':
    'ext4 イメージサイズはセクタ単位に揃える必要があります。',
  'ext4.tooSmall': 'ディスクイメージが小さすぎます。',
  'ext4.unpartitionedRequired':
    'パーティション分割されていない raw ext4 ファイルシステムイメージをインポートしてください。',
  'isolation.enabling': 'ローカル分離環境を有効化中…',
  'isolation.noJspi':
    'このブラウザは WebAssembly JSPI に対応していないため、カーネルを起動できません。',
  'isolation.noServiceWorker':
    'ブラウザが Service Worker を提供していないため、オフラインおよび分離環境を構築できません。',
  'isolation.notIsolated':
    'クロスオリジン分離が有効になっていないため、SharedArrayBuffer を割り当てられません。同じオリジンの古いタブを閉じて開き直してください。',
  'isolation.unsupportedEnv':
    'この環境には HTTPS、WebAssembly、Web Locks、OPFS のサポートが必要です。',
  'manifest.invalidField': 'マニフェストに有効な {name} がありません。',
  'manifest.unsupported': 'サポートされていないランタイムマニフェストです。',
  'menu.ariaLabel': 'ターミナル操作',
  'menu.clear': '画面をクリア',
  'menu.copy': 'コピー',
  'menu.paste': '貼り付け',
  'menu.search': '検索',
  'menu.selectAll': 'すべて選択',
  'mobileKeys.ariaLabel': 'ターミナル特殊キー',
  'mobileKeys.down': '下',
  'mobileKeys.keyboard': 'キーボード',
  'mobileKeys.left': '左',
  'mobileKeys.right': '右',
  'mobileKeys.up': '上',
  'nav.boot': '起動',
  'nav.bootTitle': '起動 (Ctrl+Shift+B)',
  'nav.fullscreen': '全画面',
  'nav.fullscreenTitle': '全画面切り替え',
  'nav.power': 'シャットダウン',
  'nav.powerTitle': 'シャットダウン',
  'nav.session': 'セッション',
  'nav.settings': '設定',
  'nav.settingsTitle': '設定 (Ctrl+Shift+S)',
  'runtime.downloadFailed':
    '{name} のダウンロードに失敗しました（HTTP {status}）。',
  'runtime.exceedsManifestSize':
    '{name} がマニフェストのサイズを超えています。',
  'runtime.integrityFailed': '{name} の整合性チェックに失敗しました。',
  'runtime.manifestLoadFailed':
    'ランタイムマニフェストの読み込みに失敗しました（HTTP {status}）。',
  'runtime.noResponseStream':
    '{name} のダウンロードに失敗しました（レスポンスストリームなし）。',
  'search.ariaLabel': 'ターミナル出力を検索',
  'search.closeAria': '検索を閉じる',
  'search.label': '検索',
  'search.next': '次へ',
  'search.placeholder': 'キーワード…',
  'search.prev': '前へ',
  'settings.closeAria': '設定を閉じる',
  'settings.cpus': 'CPU コア',
  'settings.cpus1': '1 コア',
  'settings.cpus2': '2 コア',
  'settings.cpus4': '4 コア',
  'settings.cpusAuto': '自動（2–4 コア）',
  'settings.createDisk': 'ディスク作成',
  'settings.deleteDisk': 'ディスク削除',
  'settings.disk': 'ローカルディスク',
  'settings.diskLegend': 'ディスク管理',
  'settings.exportDisk': 'ディスクエクスポート',
  'settings.importDisk': 'ディスクインポート',
  'settings.install': 'アプリをインストール',
  'settings.language': '言語',
  'settings.languageAuto': '自動',
  'settings.memory': 'メモリ',
  'settings.networkHint':
    '。接続するには WSS URL を入力し、空欄のままにするとオフラインで起動します。',
  'settings.persist': 'ローカルデータの永続化を要求',
  'settings.proxy': 'Wisp プロキシ',
  'settings.resizeDisk': '容量拡張',
  'settings.runtimeLegend': '実行環境',
  'settings.storage': 'ストレージ',
  'settings.title': 'ターミナル設定',
  'status.booting': '{name} を起動中',
  'status.checking': '実行環境を確認中…',
  'status.diskCreated':
    'ローカルディスクを作成し、起動ファイルをオフラインキャッシュしました。',
  'status.diskDeleted': 'ローカルディスクを削除しました。',
  'status.diskExportStarted': 'ローカルディスクのエクスポートを開始しました。',
  'status.diskImported': 'ディスクのインポートが完了しました。',
  'status.diskResized': 'ディスク容量を拡張しました。',
  'status.engineError':
    'エンジンエラーが発生しました。ページを再読み込みしてディスクを解放し、環境を確認してください。',
  'status.exitedClean': '環境が終了しました。ディスク管理が可能です。',
  'status.importProgress':
    'ローカルディスク書き込み中: {mib} MiB 読込 / {gib} GiB 書込',
  'status.persistDenied':
    'ブラウザが永続ストレージを許可しませんでした。定期的にバックアップをエクスポートしてください。',
  'status.persistGranted':
    'ブラウザが永続ストレージを許可しました。定期的なバックアップのエクスポートも推奨します。',
  'status.ready': '準備完了。ローカルディスクを選択または作成してください。',
  'status.running': '{name} [実行中]',
  'terminal.ariaLabel': 'Linux ターミナル',
  'terminal.clipboardReadFailed':
    'クリップボードを読み取れません。クリップボードの権限を許可して再試行してください。',
  'terminal.clipboardReadUnsupported':
    'ブラウザがクリップボードの直接読み取りに対応していません。右クリックまたはブラウザの貼り付けを使用してください。',
  'terminal.clipboardWriteFailed':
    'クリップボードに書き込めません。ブラウザの権限を確認してください。',
  'terminal.createDiskHint':
    'Arch Linux を起動する前に「設定」でデータディスクを作成してください。',
  'vm.insecureProxy': '安全な wss:// プロキシを使用してください。',
  'vm.kernelStopped': 'カーネルが停止しました（{code}）{reason}',
  'vm.proxyCredentialsForbidden':
    'プロキシ URL に認証情報を含めることはできません。',
  'vm.workerAborted': 'カーネルワーカーが異常終了しました。',
  'vm.workerMessageUnreadable':
    'カーネルワーカーのメッセージを解析できませんでした。',
  'worker.dataOutOfBounds': 'データディスクへのアクセスが範囲外です。',
  'worker.opfsFailed': 'OPFS ブロックアクセスに失敗しました。',
  'worker.rootOutOfBounds': 'ルートイメージの読み込みが範囲外です。',
  'worker.rootReadFailed': 'ルートイメージの読み込みに失敗しました。',
  'worker.rootReadOnly': 'ルートイメージは読み取り専用です。',
  'worker.rootUnreadable': 'ルートイメージを読み取れません。',
};
