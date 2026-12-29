import { invoke } from '@tauri-apps/api/core';

const root = document.body;
const toolbar = document.querySelector<HTMLElement>('.toolbar')!;
const footer = document.querySelector<HTMLElement>('footer')!;

let active = false;
let topVisible = false;
let bottomVisible = false;
let changing = false;
let generation = 0;
let topTimer: ReturnType<typeof setTimeout> | undefined;
let bottomTimer: ReturnType<typeof setTimeout> | undefined;
let resizeTimer: ReturnType<typeof setTimeout> | undefined;
let menuWork = Promise.resolve();

function setMenu(visible: boolean) {
  menuWork = menuWork.then(() => invoke<void>('fullscreen', { menu: visible })).catch(console.error);
}

function setVisible(edge: 'top' | 'bottom', visible: boolean) {
  if (edge === 'top') {
    if (topVisible === visible) return;
    topVisible = visible;
    root.toggleAttribute('data-fullscreen-top', visible);
    setMenu(visible);
  } else {
    if (bottomVisible === visible) return;
    bottomVisible = visible;
    root.toggleAttribute('data-fullscreen-bottom', visible);
  }
}

function hideLater(edge: 'top' | 'bottom') {
  const bar = edge === 'top' ? toolbar : footer;
  if (edge === 'top') clearTimeout(topTimer);
  else clearTimeout(bottomTimer);
  const timer = setTimeout(() => {
    if (!active) return;
    if (bar.contains(document.activeElement) || document.querySelector('.popover:not([hidden])')) {
      hideLater(edge);
      return;
    }
    setVisible(edge, false);
  }, 3000);
  if (edge === 'top') topTimer = timer;
  else bottomTimer = timer;
}

function displayFullscreen(enabled: boolean) {
  const entering = enabled && !active;
  active = enabled;
  root.toggleAttribute('data-fullscreen', enabled);
  if (entering) document.dispatchEvent(new Event('neightplus-fullscreen-enter'));
  if (!enabled) {
    clearTimeout(topTimer);
    clearTimeout(bottomTimer);
    topVisible = false;
    bottomVisible = false;
    root.removeAttribute('data-fullscreen-top');
    root.removeAttribute('data-fullscreen-bottom');
  }
}

async function syncFullscreen() {
  if (changing) return;
  const current = generation;
  try {
    const enabled = await invoke<boolean>('fullscreen', { menu: topVisible });
    if (current === generation && !changing) displayFullscreen(Boolean(enabled));
  } catch (error) {
    console.error(error);
  }
}

export async function toggleFullscreen() {
  if (changing) return;
  changing = true;
  generation++;
  const requested = !active;
  try {
    await menuWork;
    await invoke<boolean>('fullscreen', { enabled: requested });
    if (requested && toolbar.contains(document.activeElement)) {
      document.querySelector<HTMLTextAreaElement>('#editor')?.focus({ preventScroll: true });
    }
    displayFullscreen(requested);
  } finally {
    changing = false;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(syncFullscreen, 700);
  }
}

window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(syncFullscreen, 300);
});

document.addEventListener('pointermove', event => {
  if (!active || event.pointerType === 'touch') return;
  if (event.clientY <= 8 || (topVisible && toolbar.contains(event.target as Node))) {
    setVisible('top', true);
    hideLater('top');
  }
  if (event.clientY >= window.innerHeight - 8 || (bottomVisible && footer.contains(event.target as Node))) {
    setVisible('bottom', true);
    hideLater('bottom');
  }
});

void syncFullscreen();
