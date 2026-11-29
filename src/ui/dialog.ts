import { t } from '../shared/i18n';

interface TuiDialogOptions {
  readonly title: string;
  readonly message: string;
  readonly mode: 'confirm' | 'prompt';
  readonly defaultValue?: string;
}

function getElement<T extends HTMLElement>(
  id: string,
  ctor: abstract new (...args: never[]) => T,
): T {
  const el = document.getElementById(id);
  if (!(el instanceof ctor)) {
    throw new Error(t('error.missingElement', { id }));
  }
  return el;
}

function openTuiDialog(
  options: TuiDialogOptions & { readonly mode: 'confirm' },
): Promise<boolean>;
function openTuiDialog(
  options: TuiDialogOptions & { readonly mode: 'prompt' },
): Promise<string | null>;
function openTuiDialog({
  title,
  message,
  mode,
  defaultValue = '',
}: TuiDialogOptions): Promise<boolean | string | null> {
  return new Promise((resolve) => {
    const dialog = getElement('tui-dialog', HTMLDialogElement);
    const form = getElement('tui-dialog-form', HTMLFormElement);
    const input = getElement('tui-dialog-input', HTMLInputElement);
    const ok = getElement('tui-dialog-ok', HTMLButtonElement);
    const cancel = getElement('tui-dialog-cancel', HTMLButtonElement);
    const close = getElement('tui-dialog-close', HTMLButtonElement);

    getElement('tui-dialog-title', HTMLElement).textContent = title;
    getElement('tui-dialog-message', HTMLElement).textContent = message;

    const isPrompt = mode === 'prompt';
    input.hidden = !isPrompt;
    input.value = isPrompt ? defaultValue : '';

    let settled = false;
    const finish = (result: boolean | string | null): void => {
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

    const onSubmit = (event: SubmitEvent): void => {
      event.preventDefault();
      finish(isPrompt ? input.value : true);
    };
    const onCancel = (event?: Event): void => {
      event?.preventDefault();
      finish(isPrompt ? null : false);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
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

export function tuiConfirm(title: string, message: string): Promise<boolean> {
  return openTuiDialog({ title, message, mode: 'confirm' });
}

export function tuiPrompt(
  title: string,
  message: string,
  defaultValue = '',
): Promise<string | null> {
  return openTuiDialog({ title, message, mode: 'prompt', defaultValue });
}
