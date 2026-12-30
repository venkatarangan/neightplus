type Option = string | [string, string];
export type Field = {
  name: string;
  label: string;
  value: string | number | boolean;
  type?: 'checkbox' | 'color' | 'number' | 'url' | 'text';
  min?: number;
  max?: number;
  step?: number;
  options?: Option[];
  searchLabel?: string;
  help?: string;
};

export function options(title: string, fields: Field[], description = '', extras: [string, string][] = []) {
  const dialog = document.getElementById('options') as HTMLDialogElement;
  dialog.querySelector('h1')!.textContent = title;
  const detail = dialog.querySelector('p')!;
  detail.textContent = description;
  detail.hidden = !description;
  const form = dialog.querySelector('form')!;
  const rows = dialog.querySelector('.option-fields')!;
  rows.replaceChildren();
  for (const field of fields) {
    const label = document.createElement('label');
    label.textContent = field.label;
    label.title = field.help ?? '';
    let control: HTMLInputElement | HTMLSelectElement;
    if (field.options) {
      const select = document.createElement('select');
      const choices = field.options.map(item => typeof item === 'string' ? [item, item] : item);
      if (field.searchLabel) {
        select.size = 9;
        select.required = true;
        label.classList.add('option-list');
        const searchRow = document.createElement('label');
        searchRow.textContent = field.searchLabel;
        const search = document.createElement('input');
        search.type = 'search';
        search.autocomplete = 'off';
        search.autofocus = true;
        searchRow.append(search);
        rows.append(searchRow);

        let chosen = String(field.value);
        const populate = () => {
          const query = search.value.trim().toLocaleLowerCase();
          const matches = choices.filter(([, name]) => name.toLocaleLowerCase().includes(query));
          select.replaceChildren(...matches.map(([value, name]) => new Option(name, value)));
          if (!matches.length) {
            const empty = new Option('No matching fonts', '');
            empty.disabled = true;
            select.add(empty);
          }
          select.value = chosen;
        };
        populate();
        select.addEventListener('change', () => { chosen = select.value; });
        search.addEventListener('input', populate);
        search.addEventListener('keydown', event => {
          if (event.key !== 'ArrowDown' && event.key !== 'Enter') return;
          if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
          event.preventDefault();
          if (select.options[0] && !select.options[0].disabled) {
            if (select.selectedIndex < 0) select.selectedIndex = 0;
            chosen = select.value;
            select.focus();
          }
        });
      } else {
        select.append(...choices.map(([value, name]) => new Option(name, value)));
      }
      control = select;
    } else {
      const input = document.createElement('input');
      input.type = field.type ?? 'text';
      if (field.min !== undefined) input.min = String(field.min);
      if (field.max !== undefined) input.max = String(field.max);
      if (field.step !== undefined) input.step = String(field.step);
      control = input;
    }
    control.name = field.name;
    if (control instanceof HTMLInputElement && control.type === 'checkbox') control.checked = Boolean(field.value);
    else control.value = String(field.value);
    label.append(control);
    rows.append(label);
  }
  const controls = dialog.querySelector('.choices')!;
  controls.replaceChildren(...[['cancel', 'Cancel'], ...extras, ['apply', 'OK']].map(([value, name]) => {
    const button = document.createElement('button');
    button.value = value;
    button.textContent = name;
    button.formNoValidate = value !== 'apply';
    return button;
  }));
  dialog.returnValue = 'cancel';
  return new Promise<{ choice: string; values: Record<string, string | boolean> }>(resolve => {
    dialog.addEventListener('close', () => {
      const values = Object.fromEntries(fields.map(field => {
        const input = form.elements.namedItem(field.name) as HTMLInputElement;
        return [field.name, input.type === 'checkbox' ? input.checked : input.value];
      }));
      resolve({ choice: dialog.returnValue, values });
    }, { once: true });
    dialog.showModal();
  });
}

let dismissMenu: (() => void) | undefined;

export function popover(id: string, x: number, y: number, entries: (string | [string, () => void])[], trigger?: HTMLElement) {
  const menu = document.getElementById(id)!;
  const wasOpen = !menu.hidden;
  dismissMenu?.();
  if (wasOpen && trigger) return;
  const previous = trigger ?? document.activeElement;
  const listeners = new AbortController();
  const hide = () => {
    listeners.abort();
    dismissMenu = undefined;
    menu.hidden = true;
    trigger?.setAttribute('aria-expanded', 'false');
    if (menu.contains(document.activeElement) && previous instanceof HTMLElement) previous.focus({ preventScroll: true });
  };
  dismissMenu = hide;
  const buttons: HTMLButtonElement[] = [];
  const elements = entries.map(entry => {
    if (typeof entry === 'string') {
      const heading = document.createElement('div');
      heading.className = 'popover-heading';
      heading.setAttribute('role', 'presentation');
      heading.textContent = entry;
      return heading;
    }
    const [label, run] = entry;
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('role', 'menuitem');
    button.textContent = label;
    button.addEventListener('click', () => { hide(); run(); });
    buttons.push(button);
    return button;
  });
  menu.replaceChildren(...elements);
  menu.hidden = false;
  trigger?.setAttribute('aria-expanded', 'true');
  menu.style.left = '0px';
  menu.style.top = '0px';
  menu.style.left = `${Math.max(4, Math.min(x, innerWidth - menu.offsetWidth - 4))}px`;
  menu.style.top = `${Math.max(4, Math.min(y, innerHeight - menu.offsetHeight - 4))}px`;
  buttons[0]?.focus({ preventScroll: true });
  const options = { capture: true, signal: listeners.signal };
  document.addEventListener('pointerdown', event => {
    if (!menu.contains(event.target as Node) && !trigger?.contains(event.target as Node)) hide();
  }, options);
  window.addEventListener('blur', hide, { signal: listeners.signal });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); hide(); return; }
    if (event.key === 'Tab' || event.ctrlKey || event.metaKey) { hide(); return; }
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      buttons[(index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length].focus();
    }
  }, options);
}
