import { ClipboardAddon } from '@xterm/addon-clipboard';
import { FitAddon } from '@xterm/addon-fit';
import { ImageAddon } from '@xterm/addon-image';
import { SearchAddon, type ISearchOptions } from '@xterm/addon-search';
import { Unicode11Addon } from '@xterm/addon-unicode11';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { WebglAddon } from '@xterm/addon-webgl';
import { Terminal } from '@xterm/xterm';
import { STORAGE_KEYS } from '../shared/constants';
import { t } from '../shared/i18n';
import { createExtraKeys, type ExtraKeysController } from './extraKeys';

export interface CreateTerminalOptions {
  readonly container: HTMLElement;
  readonly menu: HTMLElement | null;
  readonly searchBar: HTMLElement | null;
  readonly extraKeysRoot: HTMLElement | null;
  readonly onInput?: (data: string) => void;
  readonly onStatus?: (message: string) => void;
  readonly onTitle?: (title: string) => void;
}

const DEFAULT_FONT_SIZE = 14;
const MIN_FONT_SIZE = 10;
const MAX_FONT_SIZE = 28;

const GNU_VGA_THEME = {
  background: '#000000',
  foreground: '#aaaaaa',
  cursor: '#ffffff',
  cursorAccent: '#000000',
  selectionBackground: '#aaaaaa',
  selectionForeground: '#000000',
  selectionInactiveBackground: '#555555',
  black: '#000000',
  red: '#aa0000',
  green: '#00aa00',
  yellow: '#aa5500',
  blue: '#0000aa',
  magenta: '#aa00aa',
  cyan: '#00aaaa',
  white: '#aaaaaa',
  brightBlack: '#555555',
  brightRed: '#ff5555',
  brightGreen: '#55ff55',
  brightYellow: '#ffff55',
  brightBlue: '#5555ff',
  brightMagenta: '#ff55ff',
  brightCyan: '#55ffff',
  brightWhite: '#ffffff',
};

const SEARCH_OPTIONS: ISearchOptions = {
  incremental: true,
  decorations: {
    matchBackground: '#555555',
    matchBorder: '#aaaaaa',
    matchOverviewRuler: '#555555',
    activeMatchBackground: '#aaaaaa',
    activeMatchBorder: '#ffffff',
    activeMatchColorOverviewRuler: '#ffffff',
  },
};

function savedFontSize(): number {
  const value = Number(localStorage.getItem(STORAGE_KEYS.fontSize));
  return Number.isInteger(value) &&
    value >= MIN_FONT_SIZE &&
    value <= MAX_FONT_SIZE
    ? value
    : DEFAULT_FONT_SIZE;
}

async function writeClipboardText(
  term: Terminal,
  text: string,
): Promise<boolean> {
  if (!text) return false;
  if (typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      void 0;
    }
  }
  const helper = document.createElement('textarea');
  helper.value = text;
  helper.setAttribute('readonly', '');
  helper.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
  document.body.appendChild(helper);
  helper.select();
  let copied = false;
  try {
    copied = document.execCommand('copy');
  } catch {
    copied = false;
  }
  helper.remove();
  term.focus();
  return copied;
}

function setupAddons(
  term: Terminal,
  container: HTMLElement,
): { safeFit: () => void; search: SearchAddon } {
  const fit = new FitAddon();
  const unicode11 = new Unicode11Addon();
  const clipboard = new ClipboardAddon();
  const search = new SearchAddon();
  const image = new ImageAddon({
    enableSizeReports: true,
    sixelSupport: true,
    sixelScrolling: true,
    iipSupport: true,
    pixelLimit: 16777216,
    storageLimit: 64,
    showPlaceholder: true,
  });
  const webLinks = new WebLinksAddon((event, uri) => {
    if ((event.ctrlKey || event.metaKey) && /^https?:\/\//i.test(uri)) {
      window.open(uri, '_blank', 'noopener,noreferrer');
    }
  });

  term.loadAddon(fit);
  term.loadAddon(unicode11);
  term.loadAddon(clipboard);
  term.loadAddon(search);
  term.loadAddon(image);
  term.loadAddon(webLinks);
  term.unicode.activeVersion = '11';
  term.open(container);

  try {
    const webgl = new WebglAddon();
    webgl.onContextLoss(() => {
      webgl.dispose();
    });
    term.loadAddon(webgl);
  } catch {
    void 0;
  }

  const safeFit = (): void => {
    try {
      fit.fit();
    } catch {
      void 0;
    }
  };
  new ResizeObserver(safeFit).observe(container);
  return { safeFit, search };
}

interface SearchController {
  open(): void;
}

function setupSearchBar(
  term: Terminal,
  search: SearchAddon,
  searchBar: HTMLElement | null,
  safeFit: () => void,
): SearchController {
  const searchInput = searchBar?.querySelector('#term-search-input');
  const searchPrev = searchBar?.querySelector('#term-search-prev');
  const searchNext = searchBar?.querySelector('#term-search-next');
  const searchClose = searchBar?.querySelector('#term-search-close');

  const closeSearchBar = (refocus = true): void => {
    if (!searchBar || searchBar.hidden) return;
    searchBar.hidden = true;
    search.clearDecorations();
    safeFit();
    if (refocus) term.focus();
  };

  if (searchBar && searchInput instanceof HTMLInputElement) {
    searchInput.addEventListener('input', () => {
      if (searchInput.value) {
        search.findNext(searchInput.value, SEARCH_OPTIONS);
      } else {
        search.clearDecorations();
      }
    });
    searchInput.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeSearchBar(true);
      } else if (event.key === 'Enter' && searchInput.value) {
        event.preventDefault();
        const opts = { ...SEARCH_OPTIONS, incremental: false };
        if (event.shiftKey) search.findPrevious(searchInput.value, opts);
        else search.findNext(searchInput.value, opts);
      }
    });
    searchPrev?.addEventListener('click', () => {
      if (searchInput.value) {
        search.findPrevious(searchInput.value, {
          ...SEARCH_OPTIONS,
          incremental: false,
        });
      }
    });
    searchNext?.addEventListener('click', () => {
      if (searchInput.value) {
        search.findNext(searchInput.value, {
          ...SEARCH_OPTIONS,
          incremental: false,
        });
      }
    });
    searchClose?.addEventListener('click', () => {
      closeSearchBar(true);
    });
  }

  return {
    open(): void {
      if (!searchBar || !(searchInput instanceof HTMLInputElement)) return;
      const selected = term.getSelection();
      if (selected && !selected.includes('\n')) searchInput.value = selected;
      searchBar.hidden = false;
      safeFit();
      searchInput.focus();
      searchInput.select();
      if (searchInput.value) search.findNext(searchInput.value, SEARCH_OPTIONS);
    },
  };
}

interface ContextMenuActions {
  readonly copySelection: () => Promise<boolean>;
  readonly pasteFromClipboard: () => Promise<void>;
  readonly openSearchBar: () => void;
}

function setupContextMenu(
  term: Terminal,
  menu: HTMLElement | null,
  actions: ContextMenuActions,
): {
  open: (clientX: number, clientY: number) => void;
  close: (refocus?: boolean) => void;
} {
  const close = (refocus = false): void => {
    if (!menu || menu.hidden) return;
    menu.hidden = true;
    if (refocus) term.focus();
  };

  const open = (clientX: number, clientY: number): void => {
    if (!menu) return;
    const copyBtn = menu.querySelector('[data-action="copy"]');
    if (copyBtn instanceof HTMLButtonElement) {
      copyBtn.disabled = !term.hasSelection();
    }
    menu.hidden = false;
    menu.style.left = '0px';
    menu.style.top = '0px';
    const rect = menu.getBoundingClientRect();
    const x = Math.max(
      4,
      Math.min(clientX, window.innerWidth - rect.width - 4),
    );
    const y = Math.max(
      4,
      Math.min(clientY, window.innerHeight - rect.height - 4),
    );
    menu.style.left = `${String(x)}px`;
    menu.style.top = `${String(y)}px`;
    const firstEnabled = menu.querySelector('button:not(:disabled)');
    if (firstEnabled instanceof HTMLElement) firstEnabled.focus();
  };

  if (menu) {
    menu.addEventListener('click', (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const item = target.closest('button[data-action]');
      if (!(item instanceof HTMLButtonElement) || item.disabled) return;
      const actionName = item.dataset.action;
      close(actionName !== 'search');
      if (actionName === 'copy') void actions.copySelection();
      else if (actionName === 'paste') void actions.pasteFromClipboard();
      else if (actionName === 'select-all') term.selectAll();
      else if (actionName === 'search') actions.openSearchBar();
      else if (actionName === 'clear') term.clear();
    });

    menu.addEventListener('keydown', (event) => {
      const items = [...menu.querySelectorAll('button:not(:disabled)')].filter(
        (el): el is HTMLElement => el instanceof HTMLElement,
      );
      if (!items.length) return;
      const index =
        document.activeElement instanceof HTMLElement
          ? items.indexOf(document.activeElement)
          : -1;
      if (event.key === 'Escape') {
        event.preventDefault();
        close(true);
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        items[(index + 1) % items.length].focus();
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        items[(index - 1 + items.length) % items.length].focus();
      }
    });

    document.addEventListener('pointerdown', (event) => {
      if (
        !menu.hidden &&
        event.target instanceof Node &&
        !menu.contains(event.target)
      ) {
        close();
      }
    });
    window.addEventListener('blur', () => {
      close();
    });
  }

  return { open, close };
}

interface KeyHandlerDeps {
  readonly term: Terminal;
  readonly copySelection: () => Promise<boolean>;
  readonly pasteFromClipboard: () => Promise<void>;
  readonly openSearchBar: () => void;
  readonly setFontSize: (nextSize: number) => void;
  readonly extraKeys: ExtraKeysController;
  readonly sendRawInput: (sequence: string) => void;
}

function handleFontShortcut(event: KeyboardEvent, deps: KeyHandlerDeps): boolean {
  const isKeyDown = event.type === 'keydown';
  if (event.code === 'Equal' || event.key === '+' || event.key === '=') {
    event.preventDefault();
    if (isKeyDown) {
      deps.setFontSize(
        (deps.term.options.fontSize ?? DEFAULT_FONT_SIZE) + 1,
      );
    }
    return false;
  }
  if (event.code === 'Minus' || event.key === '-' || event.key === '_') {
    event.preventDefault();
    if (isKeyDown) {
      deps.setFontSize(
        (deps.term.options.fontSize ?? DEFAULT_FONT_SIZE) - 1,
      );
    }
    return false;
  }
  if (event.code === 'Digit0' || event.key === '0' || event.key === ')') {
    event.preventDefault();
    if (isKeyDown) deps.setFontSize(DEFAULT_FONT_SIZE);
    return false;
  }
  return true;
}

function handleCtrlShiftKey(event: KeyboardEvent, deps: KeyHandlerDeps): boolean {
  const keyLower = event.key.toLowerCase();
  const isKeyDown = event.type === 'keydown';
  if (event.code === 'KeyC' || keyLower === 'c') {
    event.preventDefault();
    event.stopPropagation();
    if (isKeyDown) void deps.copySelection();
    return false;
  }
  if (event.code === 'KeyV' || keyLower === 'v') {
    event.preventDefault();
    event.stopPropagation();
    if (isKeyDown) void deps.pasteFromClipboard();
    return false;
  }
  if (event.code === 'KeyA' || keyLower === 'a') {
    event.preventDefault();
    event.stopPropagation();
    if (isKeyDown) deps.term.selectAll();
    return false;
  }
  if (event.code === 'KeyF' || keyLower === 'f') {
    event.preventDefault();
    event.stopPropagation();
    if (isKeyDown) deps.openSearchBar();
    return false;
  }
  if (
    event.code === 'KeyS' ||
    keyLower === 's' ||
    event.code === 'KeyB' ||
    keyLower === 'b'
  ) {
    return false;
  }
  return handleFontShortcut(event, deps);
}

function handleModifierNavigationKey(
  event: KeyboardEvent,
  deps: KeyHandlerDeps,
): boolean {
  const isCtrlOnly =
    event.ctrlKey && !event.shiftKey && !event.altKey && !event.metaKey;
  if (isCtrlOnly && event.key === 'Insert') {
    event.preventDefault();
    if (event.type === 'keydown') void deps.copySelection();
    return false;
  }

  const isShiftOnly =
    !event.ctrlKey && event.shiftKey && !event.altKey && !event.metaKey;
  if (isShiftOnly && event.key === 'Insert') {
    event.preventDefault();
    if (event.type === 'keydown') void deps.pasteFromClipboard();
    return false;
  }

  if (
    isShiftOnly &&
    deps.term.buffer.active.type === 'normal' &&
    (event.key === 'Home' || event.key === 'End')
  ) {
    event.preventDefault();
    if (event.type === 'keydown') {
      if (event.key === 'Home') deps.term.scrollToTop();
      else deps.term.scrollToBottom();
    }
    return false;
  }
  return true;
}

function attachKeyHandlers(deps: KeyHandlerDeps): void {
  deps.term.attachCustomKeyEventHandler((event) => {
    const isCtrlShift =
      event.ctrlKey && event.shiftKey && !event.altKey && !event.metaKey;
    if (isCtrlShift) return handleCtrlShiftKey(event, deps);

    if (!handleModifierNavigationKey(event, deps)) return false;

    if (deps.extraKeys.hasActiveModifier()) {
      if (event.type === 'keydown') {
        const sequence = deps.extraKeys.applyModifiersToKeyEvent(event);
        if (sequence !== null) {
          event.preventDefault();
          deps.sendRawInput(sequence);
          return false;
        }
      } else if (event.type === 'keypress' && event.key.length === 1) {
        event.preventDefault();
        return false;
      }
    }

    return true;
  });
}

export function createTerminal({
  container,
  menu,
  searchBar,
  extraKeysRoot,
  onInput,
  onStatus,
  onTitle,
}: CreateTerminalOptions): Terminal {
  const term = new Terminal({
    allowProposedApi: true,
    cursorBlink: true,
    cursorStyle: 'block',
    cursorInactiveStyle: 'outline',
    convertEol: false,
    fontSize: savedFontSize(),
    fontFamily:
      '"DejaVu Sans Mono", "Liberation Mono", "Noto Sans Mono CJK TC", "Ubuntu Mono", Consolas, ui-monospace, monospace',
    scrollback: 5000,
    macOptionIsMeta: true,
    macOptionClickForcesSelection: true,
    altClickMovesCursor: true,
    rightClickSelectsWord: false,
    theme: GNU_VGA_THEME,
    vtExtensions: {
      kittyKeyboard: true,
      kittySgrBoldFaintControl: true,
    },
  });

  const { safeFit, search: searchAddon } = setupAddons(term, container);

  if (onTitle) {
    term.onTitleChange((title) => {
      onTitle(title);
    });
  }
  term.parser.registerOscHandler(9, (data) => {
    if (data && !data.startsWith('4;')) onStatus?.(data.slice(0, 120));
    return true;
  });
  term.parser.registerOscHandler(777, (data) => {
    if (data.startsWith('notify;')) {
      onStatus?.(data.slice(7).replaceAll(';', ': ').slice(0, 120));
    }
    return true;
  });

  let primarySelection = '';
  let syntheticInput = false;
  term.onSelectionChange(() => {
    const selected = term.getSelection();
    if (selected) primarySelection = selected;
  });

  const sendRawInput = (sequence: string): void => {
    syntheticInput = true;
    try {
      term.input(sequence, true);
    } finally {
      syntheticInput = false;
    }
  };

  const pasteText = (text: string): void => {
    syntheticInput = true;
    try {
      term.paste(text);
    } finally {
      syntheticInput = false;
    }
  };

  const setFontSize = (nextSize: number): void => {
    const clamped = Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, nextSize));
    if (clamped === term.options.fontSize) return;
    term.options.fontSize = clamped;
    localStorage.setItem(STORAGE_KEYS.fontSize, String(clamped));
    safeFit();
  };

  const copySelection = async (): Promise<boolean> => {
    const text = term.getSelection();
    if (!text) return false;
    const copied = await writeClipboardText(term, text);
    if (!copied) onStatus?.(t('terminal.clipboardWriteFailed'));
    return copied;
  };

  const pasteFromClipboard = async (): Promise<void> => {
    if (typeof navigator.clipboard.readText !== 'function') {
      onStatus?.(t('terminal.clipboardReadUnsupported'));
      return;
    }
    try {
      const text = await navigator.clipboard.readText();
      if (text) pasteText(text);
    } catch {
      onStatus?.(t('terminal.clipboardReadFailed'));
    } finally {
      term.focus();
    }
  };

  const searchController = setupSearchBar(term, searchAddon, searchBar, safeFit);
  const contextMenu = setupContextMenu(term, menu, {
    copySelection,
    pasteFromClipboard,
    openSearchBar: () => {
      searchController.open();
    },
  });

  const isMouseTrackingActive = (): boolean =>
    term.modes.mouseTrackingMode !== 'none';

  container.addEventListener('mousedown', (event) => {
    if (event.target === container && event.button === 0) {
      event.preventDefault();
      term.focus();
    }
  });

  term.element?.addEventListener('mousedown', (event) => {
    contextMenu.close();
    if (event.button === 1 && (!isMouseTrackingActive() || event.shiftKey)) {
      event.preventDefault();
    }
  });

  term.element?.addEventListener('auxclick', (event) => {
    if (event.button === 1 && (!isMouseTrackingActive() || event.shiftKey)) {
      event.preventDefault();
      event.stopPropagation();
      if (primarySelection) {
        pasteText(primarySelection);
        term.focus();
      } else {
        void pasteFromClipboard();
      }
    }
  });

  term.element?.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (isMouseTrackingActive() && !event.shiftKey) return;
    contextMenu.open(event.clientX, event.clientY);
  });

  const extraKeys = createExtraKeys({
    root: extraKeysRoot,
    terminalContainer: container,
    term,
    sendRawInput,
    pasteFromClipboard,
    safeFit,
  });

  term.onData((data) => {
    if (!syntheticInput && extraKeys.hasActiveModifier()) {
      const transformed = extraKeys.applyModifiersToText(data);
      if (transformed !== null) {
        onInput?.(transformed);
        return;
      }
    }
    onInput?.(data);
  });

  attachKeyHandlers({
    term,
    copySelection,
    pasteFromClipboard,
    openSearchBar: () => {
      searchController.open();
    },
    setFontSize,
    extraKeys,
    sendRawInput,
  });

  return term;
}
