import { invoke, isTauri } from '@tauri-apps/api/core';

const maxShareBytes = 50_000;

export async function shareDocument(text: string) {
  if (!text) throw new Error('There is no document text to share.');
  if (text.length > maxShareBytes || new TextEncoder().encode(text).length > maxShareBytes) {
    throw new Error('Sharing supports up to 50 KB of text. Copy the text or send the file for longer documents.');
  }
  if (isTauri() && /^(Win|Mac)/.test(navigator.platform)) {
    await invoke('share_text', { text });
    return;
  }

  const data = { text };
  if (!navigator.share || navigator.canShare?.(data) === false) {
    throw new Error('System sharing is unavailable. You can copy the text from the editor.');
  }
  try {
    await navigator.share(data);
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'AbortError')) {
      throw new Error('System sharing could not open. You can copy the text from the editor.');
    }
    // User cancellation and an empty list of system share targets both report AbortError.
  }
}
