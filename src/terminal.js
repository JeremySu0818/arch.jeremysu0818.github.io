import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebglAddon } from '@xterm/addon-webgl';
import { ImageAddon } from '@xterm/addon-image';
import { Unicode11Addon } from '@xterm/addon-unicode11';
import { ClipboardAddon } from '@xterm/addon-clipboard';
import { SearchAddon } from '@xterm/addon-search';
import { WebLinksAddon } from '@xterm/addon-web-links';

const FONT_SIZE_KEY = 'arch-font-size';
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

const SPECIAL_KEYS = {
  Escape: '\x1b',
  Tab: '\t',
  ArrowUp: '\x1b[A',
  ArrowDown: '\x1b[B',
  ArrowLeft: '\x1b[D',
  ArrowRight: '\x1b[C',
  PageUp: '\x1b[5~',
  PageDown: '\x1b[6~',
};

function savedFontSize() {
  const value = Number(localStorage.getItem(FONT_SIZE_KEY));
  return Number.isInteger(value) &&
    value >= MIN_FONT_SIZE &&
    value <= MAX_FONT_SIZE
    ? value
    : DEFAULT_FONT_SIZE;
}

export function createTerminal({
  container,
  menu,
  searchBar,
  ctrlButton,
  focusButton,
  keyButtons,
  onStatus,
  onTitle,
}) {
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
    webgl.onContextLoss(() => webgl.dispose());
    term.loadAddon(webgl);
  } catch {
    /* Fall back to default Canvas/DOM renderer when WebGL is unavailable. */
  }

  if (onTitle) {
    term.onTitleChange((title) => onTitle(title));
  }
  term.parser.registerOscHandler(9, (data) => {
    if (data && !data.startsWith('4;')) onStatus?.(data.slice(0, 120));
    return true;
  });
  term.parser.registerOscHandler(777, (data) => {
    if (data.startsWith('notify;'))
      onStatus?.(data.slice(7).replace(/;/g, ': ').slice(0, 120));
    return true;
  });

  const safeFit = () => {
    try {
      fit.fit();
    } catch {
      /* Terminal has no dimensions while hidden. */
    }
  };
  new ResizeObserver(safeFit).observe(container);

  let primarySelection = '';
  let stickyCtrl = false;

  term.onSelectionChange(() => {
    const selected = term.getSelection();
    if (selected) primarySelection = selected;
  });

  function setStickyCtrl(enabled) {
    stickyCtrl = enabled;
    ctrlButton?.setAttribute('aria-pressed', String(enabled));
  }

  function setFontSize(nextSize) {
    const clamped = Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, nextSize));
    if (clamped === term.options.fontSize) return;
    term.options.fontSize = clamped;
    localStorage.setItem(FONT_SIZE_KEY, String(clamped));
    safeFit();
  }

  async function copyText(text) {
    if (!text) return false;
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        /* Fallback to execCommand below when Clipboard API rejects. */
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

  async function copySelection() {
    const text = term.getSelection();
    if (!text) return false;
    const copied = await copyText(text);
    if (!copied) onStatus?.('無法寫入剪貼簿，請檢查瀏覽器權限。');
    return copied;
  }

  async function pasteFromClipboard() {
    if (!navigator.clipboard?.readText) {
      onStatus?.('瀏覽器不支援直接讀取剪貼簿，請使用右鍵或瀏覽器貼上。');
      return;
    }
    try {
      const text = await navigator.clipboard.readText();
      if (text) term.paste(text);
    } catch {
      onStatus?.('無法讀取剪貼簿，請允許剪貼簿權限後再試。');
    } finally {
      term.focus();
    }
  }

  async function pastePrimaryOrClipboard() {
    if (primarySelection) {
      term.paste(primarySelection);
      term.focus();
      return;
    }
    await pasteFromClipboard();
  }

  function isMouseTrackingActive() {
    return term.modes.mouseTrackingMode !== 'none';
  }

  function closeContextMenu({ refocus = false } = {}) {
    if (!menu || menu.hidden) return;
    menu.hidden = true;
    if (refocus) term.focus();
  }

  function openContextMenu(clientX, clientY) {
    if (!menu) return;
    const copyBtn = menu.querySelector('[data-action="copy"]');
    if (copyBtn) copyBtn.disabled = !term.hasSelection();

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
    menu.style.left = `${x}px`;
    menu.style.top = `${y}px`;

    const firstEnabled = menu.querySelector('button:not(:disabled)');
    firstEnabled?.focus();
  }

  // Click anywhere inside the terminal frame (including padding) to focus.
  container.addEventListener('mousedown', (event) => {
    if (event.target === container && event.button === 0) {
      event.preventDefault();
      term.focus();
    }
  });

  // Middle-click paste (X11 primary selection or clipboard) when not captured by guest mouse tracking.
  term.element?.addEventListener('mousedown', (event) => {
    closeContextMenu();
    if (event.button === 1 && (!isMouseTrackingActive() || event.shiftKey)) {
      event.preventDefault();
    }
  });

  term.element?.addEventListener('auxclick', (event) => {
    if (event.button === 1 && (!isMouseTrackingActive() || event.shiftKey)) {
      event.preventDefault();
      event.stopPropagation();
      void pastePrimaryOrClipboard();
    }
  });

  // Right-click: pass through to guest TUI apps when mouse tracking is active; otherwise open GNU menu.
  term.element?.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (isMouseTrackingActive() && !event.shiftKey) return;
    openContextMenu(event.clientX, event.clientY);
  });

  const searchInput = searchBar?.querySelector('#term-search-input');
  const searchPrev = searchBar?.querySelector('#term-search-prev');
  const searchNext = searchBar?.querySelector('#term-search-next');
  const searchClose = searchBar?.querySelector('#term-search-close');
  const searchOptions = {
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

  function openSearchBar() {
    if (!searchBar || !searchInput) return;
    const selected = term.getSelection();
    if (selected && !selected.includes('\n')) searchInput.value = selected;
    searchBar.hidden = false;
    safeFit();
    searchInput.focus();
    searchInput.select();
    if (searchInput.value) search.findNext(searchInput.value, searchOptions);
  }

  function closeSearchBar({ refocus = true } = {}) {
    if (!searchBar || searchBar.hidden) return;
    searchBar.hidden = true;
    search.clearDecorations();
    safeFit();
    if (refocus) term.focus();
  }

  if (searchBar && searchInput) {
    searchInput.addEventListener('input', () => {
      if (searchInput.value) search.findNext(searchInput.value, searchOptions);
      else search.clearDecorations();
    });
    searchInput.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeSearchBar({ refocus: true });
      } else if (event.key === 'Enter') {
        event.preventDefault();
        if (!searchInput.value) return;
        if (event.shiftKey)
          search.findPrevious(searchInput.value, {
            ...searchOptions,
            incremental: false,
          });
        else
          search.findNext(searchInput.value, {
            ...searchOptions,
            incremental: false,
          });
      }
    });
    searchPrev?.addEventListener('click', () => {
      if (searchInput.value)
        search.findPrevious(searchInput.value, {
          ...searchOptions,
          incremental: false,
        });
    });
    searchNext?.addEventListener('click', () => {
      if (searchInput.value)
        search.findNext(searchInput.value, {
          ...searchOptions,
          incremental: false,
        });
    });
    searchClose?.addEventListener('click', () =>
      closeSearchBar({ refocus: true }),
    );
  }

  if (menu) {
    menu.addEventListener('click', (event) => {
      const item = event.target.closest('button[data-action]');
      if (!item || item.disabled) return;
      const actionName = item.dataset.action;
      closeContextMenu({ refocus: actionName !== 'search' });
      switch (actionName) {
        case 'copy':
          void copySelection();
          break;
        case 'paste':
          void pasteFromClipboard();
          break;
        case 'select-all':
          term.selectAll();
          break;
        case 'search':
          openSearchBar();
          break;
        case 'clear':
          term.clear();
          break;
      }
    });

    menu.addEventListener('keydown', (event) => {
      const items = [...menu.querySelectorAll('button:not(:disabled)')];
      if (!items.length) return;
      const index = items.indexOf(document.activeElement);
      if (event.key === 'Escape') {
        event.preventDefault();
        closeContextMenu({ refocus: true });
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        items[(index + 1) % items.length].focus();
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        items[(index - 1 + items.length) % items.length].focus();
      }
    });

    document.addEventListener('pointerdown', (event) => {
      if (!menu.hidden && !menu.contains(event.target)) {
        closeContextMenu();
      }
    });
    window.addEventListener('blur', () => closeContextMenu());
  }

  term.attachCustomKeyEventHandler((event) => {
    const keyLower = event.key.toLowerCase();
    const isCtrlShift =
      event.ctrlKey && event.shiftKey && !event.altKey && !event.metaKey;

    if (isCtrlShift) {
      if (event.code === 'KeyC' || keyLower === 'c') {
        event.preventDefault();
        event.stopPropagation();
        if (event.type === 'keydown') void copySelection();
        return false;
      }
      if (event.code === 'KeyV' || keyLower === 'v') {
        event.preventDefault();
        event.stopPropagation();
        if (event.type === 'keydown') void pasteFromClipboard();
        return false;
      }
      if (event.code === 'KeyA' || keyLower === 'a') {
        event.preventDefault();
        event.stopPropagation();
        if (event.type === 'keydown') term.selectAll();
        return false;
      }
      if (event.code === 'KeyF' || keyLower === 'f') {
        event.preventDefault();
        event.stopPropagation();
        if (event.type === 'keydown') openSearchBar();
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
      if (event.code === 'Equal' || event.key === '+' || event.key === '=') {
        event.preventDefault();
        if (event.type === 'keydown')
          setFontSize((term.options.fontSize || DEFAULT_FONT_SIZE) + 1);
        return false;
      }
      if (event.code === 'Minus' || event.key === '-' || event.key === '_') {
        event.preventDefault();
        if (event.type === 'keydown')
          setFontSize((term.options.fontSize || DEFAULT_FONT_SIZE) - 1);
        return false;
      }
      if (event.code === 'Digit0' || event.key === '0' || event.key === ')') {
        event.preventDefault();
        if (event.type === 'keydown') setFontSize(DEFAULT_FONT_SIZE);
        return false;
      }
    }

    if (
      event.ctrlKey &&
      !event.shiftKey &&
      !event.altKey &&
      !event.metaKey &&
      event.key === 'Insert'
    ) {
      event.preventDefault();
      if (event.type === 'keydown') void copySelection();
      return false;
    }

    if (
      !event.ctrlKey &&
      event.shiftKey &&
      !event.altKey &&
      !event.metaKey &&
      event.key === 'Insert'
    ) {
      event.preventDefault();
      if (event.type === 'keydown') void pasteFromClipboard();
      return false;
    }

    if (
      !event.ctrlKey &&
      event.shiftKey &&
      !event.altKey &&
      !event.metaKey &&
      term.buffer.active.type === 'normal'
    ) {
      if (event.key === 'Home') {
        event.preventDefault();
        if (event.type === 'keydown') term.scrollToTop();
        return false;
      }
      if (event.key === 'End') {
        event.preventDefault();
        if (event.type === 'keydown') term.scrollToBottom();
        return false;
      }
    }

    if (stickyCtrl && event.type === 'keydown' && event.key.length === 1) {
      term.input(
        String.fromCharCode(event.key.toUpperCase().charCodeAt(0) & 31),
        true,
      );
      setStickyCtrl(false);
      return false;
    }

    return true;
  });

  if (focusButton) {
    focusButton.onclick = () => term.focus();
  }
  if (ctrlButton) {
    ctrlButton.onclick = () => {
      setStickyCtrl(!stickyCtrl);
      term.focus();
    };
  }
  for (const button of keyButtons || []) {
    button.onpointerdown = (event) => event.preventDefault();
    button.onclick = () => {
      const sequence = SPECIAL_KEYS[button.dataset.key];
      if (sequence) term.input(sequence, true);
      term.focus();
    };
  }

  return term;
}
