import { type Terminal } from '@xterm/xterm';
import { type MessageKey, t } from '../shared/i18n';

type ModifierName = 'ctrl' | 'alt';
type ModifierState = 'off' | 'active' | 'locked';
type ToolbarPage = 'keys' | 'text';

interface PopupKeyDef {
  readonly id: string;
  readonly label: string;
  readonly ariaKey?: MessageKey;
}

interface ExtraKeyDef {
  readonly id: string;
  readonly label: string;
  readonly ariaKey?: MessageKey;
  readonly modifier?: ModifierName;
  readonly popup?: PopupKeyDef;
  readonly repeatable: boolean;
}

export interface ExtraKeysOptions {
  readonly root: HTMLElement | null;
  readonly terminalContainer: HTMLElement;
  readonly term: Terminal;
  readonly sendRawInput: (data: string) => void;
  readonly pasteFromClipboard: () => Promise<void>;
  readonly safeFit: () => void;
}

export interface ExtraKeysController {
  readonly hasActiveModifier: () => boolean;
  readonly applyModifiersToKeyEvent: (event: KeyboardEvent) => string | null;
  readonly applyModifiersToText: (text: string) => string | null;
}

const LONG_PRESS_MS = 400;
const REPEAT_INTERVAL_MS = 80;
const SWIPE_UP_PX = 24;
const SWIPE_HORIZ_PX = 40;
const HIT_SLOP_PX = 16;
const POPUP_HORIZONTAL_SLOP_PX = 24;
const TAP_MAX_MOVE_PX = 10;
const TAP_MAX_DURATION_MS = 350;
const KEYBOARD_HEIGHT_THRESHOLD_PX = 100;

const EXTRA_KEY_DEFS: readonly ExtraKeyDef[] = [
  { id: 'Escape', label: 'ESC', popup: { id: '~', label: '~' }, repeatable: false },
  { id: '/', label: '/', popup: { id: '\\', label: '\\' }, repeatable: true },
  { id: '-', label: '-', popup: { id: '|', label: '|' }, repeatable: true },
  { id: 'Home', label: 'HOME', repeatable: false },
  { id: 'ArrowUp', label: '↑', ariaKey: 'mobileKeys.up', repeatable: true },
  { id: 'End', label: 'END', repeatable: false },
  {
    id: 'PageUp',
    label: 'PGUP',
    popup: { id: 'PASTE', label: 'PASTE', ariaKey: 'menu.paste' },
    repeatable: true,
  },
  { id: 'Tab', label: 'TAB', repeatable: false },
  { id: 'CTRL', label: 'CTRL', modifier: 'ctrl', repeatable: false },
  { id: 'ALT', label: 'ALT', modifier: 'alt', repeatable: false },
  { id: 'ArrowLeft', label: '←', ariaKey: 'mobileKeys.left', repeatable: true },
  { id: 'ArrowDown', label: '↓', ariaKey: 'mobileKeys.down', repeatable: true },
  {
    id: 'ArrowRight',
    label: '→',
    ariaKey: 'mobileKeys.right',
    repeatable: true,
  },
  {
    id: 'PageDown',
    label: 'PGDN',
    popup: { id: 'KEYBOARD', label: 'KB', ariaKey: 'mobileKeys.keyboard' },
    repeatable: true,
  },
];

const CTRL_CHAR_MAP = new Map<string, string>([
  ['@', '\x00'],
  [' ', '\x00'],
  ['2', '\x00'],
  ['[', '\x1b'],
  ['3', '\x1b'],
  ['\\', '\x1c'],
  ['4', '\x1c'],
  [']', '\x1d'],
  ['5', '\x1d'],
  ['^', '\x1e'],
  ['6', '\x1e'],
  ['_', '\x1f'],
  ['/', '\x1f'],
  ['7', '\x1f'],
  ['?', '\x7f'],
  ['8', '\x7f'],
]);

const CURSOR_KEY_MAP: Record<string, string> = {
  ArrowUp: 'A',
  ArrowDown: 'B',
  ArrowRight: 'C',
  ArrowLeft: 'D',
  Home: 'H',
  End: 'F',
};

const TILDE_KEY_MAP: Record<string, string> = {
  Delete: '3',
  PageUp: '5',
  PageDown: '6',
};

const SEQ_TO_NAMED_KEY: Record<string, string> = {
  '\x1b[A': 'ArrowUp',
  '\x1bOA': 'ArrowUp',
  '\x1b[B': 'ArrowDown',
  '\x1bOB': 'ArrowDown',
  '\x1b[C': 'ArrowRight',
  '\x1bOC': 'ArrowRight',
  '\x1b[D': 'ArrowLeft',
  '\x1bOD': 'ArrowLeft',
  '\x1b[H': 'Home',
  '\x1bOH': 'Home',
  '\x1b[F': 'End',
  '\x1bOF': 'End',
  '\x1b[5~': 'PageUp',
  '\x1b[6~': 'PageDown',
  '\x1b[3~': 'Delete',
};

const IGNORED_KEYS = new Set([
  'Control',
  'Alt',
  'Shift',
  'Meta',
  'CapsLock',
  'NumLock',
  'ScrollLock',
  'Dead',
  'Process',
  'Unidentified',
]);

function applyCtrlChar(ch: string): string {
  const upper = ch.toUpperCase();
  const code = upper.charCodeAt(0);
  if (code >= 65 && code <= 90) {
    return String.fromCharCode(code & 31);
  }
  return CTRL_CHAR_MAP.get(ch) ?? ch;
}

function encodeChar(ch: string, ctrl: boolean, alt: boolean): string {
  const value = ctrl ? applyCtrlChar(ch) : ch;
  return alt ? `\x1b${value}` : value;
}

function encodeSpecialKey(key: string, ctrl: boolean, alt: boolean): string | null {
  if (key === 'Escape') return alt ? '\x1b\x1b' : '\x1b';
  if (key === 'Tab') return alt ? '\x1b\t' : '\t';
  if (key === 'Enter') return alt ? '\x1b\r' : '\r';
  if (key === 'Backspace') {
    if (ctrl) return '\x08';
    return alt ? '\x1b\x7f' : '\x7f';
  }
  return key.length === 1 ? encodeChar(key, ctrl, alt) : null;
}

function encodeNamedKey(
  key: string,
  ctrl: boolean,
  alt: boolean,
  appCursor: boolean,
): string | null {
  const modParam = 1 + (alt ? 2 : 0) + (ctrl ? 4 : 0);
  const cursorCode = CURSOR_KEY_MAP[key];
  if (cursorCode) {
    if (modParam > 1) return `\x1b[1;${String(modParam)}${cursorCode}`;
    return appCursor ? `\x1bO${cursorCode}` : `\x1b[${cursorCode}`;
  }
  const tildeCode = TILDE_KEY_MAP[key];
  if (tildeCode) {
    return modParam > 1
      ? `\x1b[${tildeCode};${String(modParam)}~`
      : `\x1b[${tildeCode}~`;
  }
  return encodeSpecialKey(key, ctrl, alt);
}

function isWithinSlopRect(
  rect: DOMRect,
  clientX: number,
  clientY: number,
  slop: number,
): boolean {
  return (
    clientX >= rect.left - slop &&
    clientX <= rect.right + slop &&
    clientY >= rect.top - slop &&
    clientY <= rect.bottom + slop
  );
}

function vibrateLight(): void {
  if (typeof navigator.vibrate === 'function') {
    navigator.vibrate(10);
  }
}

function createKeyButtonElement(def: ExtraKeyDef): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.tabIndex = -1;
  if (def.ariaKey) {
    button.dataset.i18nAriaLabel = def.ariaKey;
    button.setAttribute('aria-label', t(def.ariaKey));
  }
  if (def.modifier) {
    button.dataset.modifier = def.modifier;
    button.dataset.state = 'off';
    button.setAttribute('aria-pressed', 'false');
  }
  const labelSpan = document.createElement('span');
  labelSpan.className = 'mobile-key-label';
  labelSpan.textContent = def.label;
  button.appendChild(labelSpan);
  if (def.popup) {
    const hintSpan = document.createElement('span');
    hintSpan.className = 'mobile-key-hint';
    hintSpan.setAttribute('aria-hidden', 'true');
    hintSpan.textContent = def.popup.label;
    button.appendChild(hintSpan);
  }
  return button;
}

function isSoftKeyboardLikelyOpen(
  term: Terminal,
  textInput: HTMLInputElement | null,
): boolean {
  const vv = window.visualViewport;
  if (vv && window.innerHeight - vv.height > KEYBOARD_HEIGHT_THRESHOLD_PX) {
    return true;
  }
  const active: Element | null = document.activeElement;
  const termTextarea: Element | undefined = term.textarea;
  return (
    (termTextarea !== undefined && active === termTextarea) ||
    (textInput !== null && active === textInput)
  );
}

function queryElement<T extends Element>(
  root: HTMLElement | null,
  selector: string,
  ctor: abstract new (...args: never[]) => T,
): T | null {
  const el = root?.querySelector(selector) ?? null;
  return el instanceof ctor ? el : null;
}

function setupViewportSync(safeFit: () => void): void {
  const vv = window.visualViewport;
  if (!vv) return;
  const mobileMedia = window.matchMedia('(pointer: coarse), (max-width: 640px)');
  const sync = (): void => {
    if (mobileMedia.matches) {
      document.documentElement.style.setProperty(
        '--viewport-height',
        `${String(Math.round(vv.height))}px`,
      );
    } else {
      document.documentElement.style.removeProperty('--viewport-height');
    }
    safeFit();
  };
  vv.addEventListener('resize', sync);
  vv.addEventListener('scroll', sync);
  mobileMedia.addEventListener('change', sync);
  sync();
}

function setupTerminalTapFocus(
  terminalContainer: HTMLElement,
  openKeyboard: () => void,
  hasSelection: () => boolean,
): void {
  let downX = 0;
  let downY = 0;
  let downTime = 0;
  let tracking = false;

  terminalContainer.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'touch' && event.isPrimary) {
      downX = event.clientX;
      downY = event.clientY;
      downTime = performance.now();
      tracking = true;
    } else {
      tracking = false;
    }
  });

  terminalContainer.addEventListener('pointerup', (event) => {
    if (!tracking || event.pointerType !== 'touch' || !event.isPrimary) {
      return;
    }
    tracking = false;
    const dx = Math.abs(event.clientX - downX);
    const dy = Math.abs(event.clientY - downY);
    const elapsed = performance.now() - downTime;
    if (
      dx < TAP_MAX_MOVE_PX &&
      dy < TAP_MAX_MOVE_PX &&
      elapsed < TAP_MAX_DURATION_MS &&
      !hasSelection()
    ) {
      openKeyboard();
    }
  });

  terminalContainer.addEventListener('pointercancel', () => {
    tracking = false;
  });
}

function setupTextBar(
  textBar: HTMLElement | null,
  textInput: HTMLInputElement | null,
  backButton: HTMLButtonElement | null,
  sendRawInput: (data: string) => void,
  setPage: (page: ToolbarPage) => void,
): void {
  if (!textBar || !textInput) return;

  let swipeStartX = 0;
  let swipeStartY = 0;
  let trackingSwipe = false;

  textBar.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary) return;
    swipeStartX = event.clientX;
    swipeStartY = event.clientY;
    trackingSwipe = true;
  });

  textBar.addEventListener('pointermove', (event) => {
    if (!trackingSwipe || !event.isPrimary) return;
    const dx = event.clientX - swipeStartX;
    const dy = event.clientY - swipeStartY;
    if (
      Math.abs(dx) >= SWIPE_HORIZ_PX &&
      Math.abs(dx) > Math.abs(dy) * 1.4 &&
      (event.target !== textInput || textInput.value === '')
    ) {
      trackingSwipe = false;
      setPage('keys');
    }
  });

  const stopSwipe = (): void => {
    trackingSwipe = false;
  };
  textBar.addEventListener('pointerup', stopSwipe);
  textBar.addEventListener('pointercancel', stopSwipe);

  if (backButton) {
    backButton.addEventListener('pointerdown', (event) => {
      event.preventDefault();
    });
    backButton.addEventListener('click', () => {
      setPage('keys');
    });
  }

  textInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      const text = textInput.value;
      if (text) {
        sendRawInput(text);
        textInput.value = '';
      } else {
        sendRawInput('\r');
      }
    } else if (event.key === 'Backspace' && textInput.value === '') {
      event.preventDefault();
      sendRawInput('\x7f');
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setPage('keys');
    }
  });
}

export function createExtraKeys({
  root,
  terminalContainer,
  term,
  sendRawInput,
  pasteFromClipboard,
  safeFit,
}: ExtraKeysOptions): ExtraKeysController {
  const states: Record<ModifierName, ModifierState> = {
    ctrl: 'off',
    alt: 'off',
  };
  const modifierButtons = new Map<ModifierName, HTMLButtonElement>();
  const grid = queryElement(root, '.mobile-keys-grid', HTMLElement);
  const textBar = queryElement(root, '.mobile-text-bar', HTMLElement);
  const textInputEl = queryElement(root, '#mobile-text-input', HTMLInputElement);
  const backButton = queryElement(root, '#mobile-text-back', HTMLButtonElement);
  const popupEl = queryElement(root, '.mobile-key-popup', HTMLElement);

  const syncModifierButton = (mod: ModifierName): void => {
    const button = modifierButtons.get(mod);
    if (!button) return;
    const state = states[mod];
    button.dataset.state = state;
    button.setAttribute('aria-pressed', String(state !== 'off'));
  };

  const toggleModifier = (mod: ModifierName): void => {
    states[mod] = states[mod] === 'off' ? 'active' : 'off';
    syncModifierButton(mod);
  };

  const lockModifier = (mod: ModifierName): void => {
    states[mod] = 'locked';
    syncModifierButton(mod);
  };

  const consumeTransientModifiers = (): void => {
    for (const mod of ['ctrl', 'alt'] as const) {
      if (states[mod] === 'active') {
        states[mod] = 'off';
        syncModifierButton(mod);
      }
    }
  };

  const openTerminalKeyboard = (): void => {
    const textarea = term.textarea;
    if (
      textarea &&
      document.activeElement === textarea &&
      !isSoftKeyboardLikelyOpen(term, textInputEl)
    ) {
      textarea.blur();
    }
    term.focus();
  };

  const toggleKeyboard = (): void => {
    if (isSoftKeyboardLikelyOpen(term, textInputEl)) {
      const active = document.activeElement;
      if (active instanceof HTMLElement) {
        active.blur();
      }
      return;
    }
    openTerminalKeyboard();
  };

  const dispatchAction = (keyId: string): void => {
    if (keyId === 'PASTE') {
      void pasteFromClipboard();
      return;
    }
    if (keyId === 'KEYBOARD') {
      toggleKeyboard();
      return;
    }
    const seq = encodeNamedKey(
      keyId,
      states.ctrl !== 'off',
      states.alt !== 'off',
      term.modes.applicationCursorKeysMode,
    );
    if (!seq) return;
    consumeTransientModifiers();
    sendRawInput(seq);
  };

  const setPage = (page: ToolbarPage): void => {
    if (!root || !(grid instanceof HTMLElement) || !(textBar instanceof HTMLElement)) {
      return;
    }
    root.dataset.page = page;
    grid.hidden = page !== 'keys';
    textBar.hidden = page !== 'text';
    if (page === 'text' && textInputEl) {
      textInputEl.focus();
    } else if (page === 'keys' && document.activeElement === textInputEl) {
      term.focus();
    }
  };

  const showPopup = (button: HTMLButtonElement, label: string): void => {
    if (!popupEl) return;
    const rect = button.getBoundingClientRect();
    popupEl.textContent = label;
    popupEl.style.left = `${String(rect.left + rect.width / 2)}px`;
    popupEl.style.top = `${String(rect.top - 6)}px`;
    popupEl.hidden = false;
  };

  const hidePopup = (): void => {
    if (!popupEl || popupEl.hidden) return;
    popupEl.hidden = true;
    popupEl.textContent = '';
  };

  const attachButtonGestures = (
    button: HTMLButtonElement,
    def: ExtraKeyDef,
  ): void => {
    let pointerId: number | null = null;
    let startX = 0;
    let startY = 0;
    let longPressTimer: number | undefined;
    let repeatTimer: number | undefined;
    let longPressTriggered = false;
    let repeating = false;
    let popupActive = false;
    let swipedHoriz = false;

    const clearTimers = (): void => {
      if (longPressTimer !== undefined) {
        window.clearTimeout(longPressTimer);
        longPressTimer = undefined;
      }
      if (repeatTimer !== undefined) {
        window.clearInterval(repeatTimer);
        repeatTimer = undefined;
      }
    };

    const resetGesture = (): void => {
      clearTimers();
      delete button.dataset.pressed;
      hidePopup();
      pointerId = null;
      longPressTriggered = false;
      repeating = false;
      popupActive = false;
      swipedHoriz = false;
    };

    button.addEventListener('mousedown', (event) => {
      event.preventDefault();
    });

    button.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      if (pointerId !== null) return;
      event.preventDefault();
      pointerId = event.pointerId;
      startX = event.clientX;
      startY = event.clientY;
      longPressTriggered = false;
      repeating = false;
      popupActive = false;
      swipedHoriz = false;
      button.dataset.pressed = 'true';
      try {
        button.setPointerCapture(event.pointerId);
      } catch {
        void 0;
      }
      if (def.modifier) {
        const mod = def.modifier;
        longPressTimer = window.setTimeout(() => {
          longPressTimer = undefined;
          longPressTriggered = true;
          lockModifier(mod);
          vibrateLight();
        }, LONG_PRESS_MS);
      } else if (def.repeatable) {
        longPressTimer = window.setTimeout(() => {
          longPressTimer = undefined;
          repeating = true;
          dispatchAction(def.id);
          repeatTimer = window.setInterval(() => {
            dispatchAction(def.id);
          }, REPEAT_INTERVAL_MS);
        }, LONG_PRESS_MS);
      }
    });

    button.addEventListener('pointermove', (event) => {
      if (event.pointerId !== pointerId) return;
      const dx = event.clientX - startX;
      const dy = event.clientY - startY;
      if (
        !repeating &&
        !popupActive &&
        Math.abs(dx) >= SWIPE_HORIZ_PX &&
        Math.abs(dx) > Math.abs(dy) * 1.4
      ) {
        clearTimers();
        delete button.dataset.pressed;
        hidePopup();
        swipedHoriz = true;
        setPage('text');
        return;
      }
      if (def.popup && !repeating && !swipedHoriz) {
        const rect = button.getBoundingClientRect();
        const upward = startY - event.clientY;
        const inHorizRange =
          event.clientX >= rect.left - POPUP_HORIZONTAL_SLOP_PX &&
          event.clientX <= rect.right + POPUP_HORIZONTAL_SLOP_PX;
        if (upward >= SWIPE_UP_PX && inHorizRange) {
          clearTimers();
          popupActive = true;
          showPopup(button, def.popup.label);
        } else if (popupActive) {
          popupActive = false;
          hidePopup();
        }
      }
    });

    button.addEventListener('pointerup', (event) => {
      if (event.pointerId !== pointerId) return;
      const wasSwipedHoriz = swipedHoriz;
      const wasLongPress = longPressTriggered;
      const wasRepeating = repeating;
      const wasPopup = popupActive;
      const rect = button.getBoundingClientRect();
      resetGesture();
      if (wasSwipedHoriz) return;
      if (def.modifier) {
        if (!wasLongPress && isWithinSlopRect(rect, event.clientX, event.clientY, HIT_SLOP_PX)) {
          toggleModifier(def.modifier);
        }
        return;
      }
      if (wasPopup && def.popup) {
        dispatchAction(def.popup.id);
        return;
      }
      if (!wasRepeating && isWithinSlopRect(rect, event.clientX, event.clientY, HIT_SLOP_PX)) {
        dispatchAction(def.id);
      }
    });

    button.addEventListener('pointercancel', (event) => {
      if (event.pointerId === pointerId) resetGesture();
    });
    button.addEventListener('lostpointercapture', (event) => {
      if (event.pointerId === pointerId) resetGesture();
    });
  };

  if (grid instanceof HTMLElement) {
    grid.replaceChildren();
    for (const def of EXTRA_KEY_DEFS) {
      const button = createKeyButtonElement(def);
      if (def.modifier) {
        modifierButtons.set(def.modifier, button);
      }
      attachButtonGestures(button, def);
      grid.appendChild(button);
    }
  }

  setupTextBar(
    textBar instanceof HTMLElement ? textBar : null,
    textInputEl,
    backButton,
    sendRawInput,
    setPage,
  );
  setupTerminalTapFocus(terminalContainer, openTerminalKeyboard, () =>
    term.hasSelection(),
  );
  setupViewportSync(safeFit);

  return {
    hasActiveModifier(): boolean {
      return states.ctrl !== 'off' || states.alt !== 'off';
    },
    applyModifiersToKeyEvent(event: KeyboardEvent): string | null {
      if (IGNORED_KEYS.has(event.key)) return null;
      const ctrl = states.ctrl !== 'off' || event.ctrlKey;
      const alt = states.alt !== 'off' || event.altKey;
      const seq = encodeNamedKey(
        event.key,
        ctrl,
        alt,
        term.modes.applicationCursorKeysMode,
      );
      if (seq !== null) {
        consumeTransientModifiers();
      }
      return seq;
    },
    applyModifiersToText(text: string): string | null {
      const ctrl = states.ctrl !== 'off';
      const alt = states.alt !== 'off';
      if (!ctrl && !alt) return null;
      if (text.length === 1) {
        let seq: string;
        if (text === '\x7f') {
          seq = ctrl ? '\x08' : '\x1b\x7f';
        } else if (text === '\r') {
          seq = alt ? '\x1b\r' : '\r';
        } else {
          seq = encodeChar(text, ctrl, alt);
        }
        consumeTransientModifiers();
        return seq;
      }
      const mappedKey = SEQ_TO_NAMED_KEY[text];
      if (mappedKey) {
        const seq = encodeNamedKey(
          mappedKey,
          ctrl,
          alt,
          term.modes.applicationCursorKeysMode,
        );
        if (seq !== null) {
          consumeTransientModifiers();
          return seq;
        }
      }
      return null;
    },
  };
}
