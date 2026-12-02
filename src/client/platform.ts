import {
  canRunAsUser,
  context,
  requestExpandedMode,
  showShareSheet,
  showToast,
} from '@devvit/web/client';

export const MOCK = import.meta.env.VITE_MOCK === '1';

// Tiny in-page toast used in the standalone demo (outside Reddit).
const domToast = (text: string) => {
  const el = document.createElement('div');
  el.className = 'kt-toast';
  el.textContent = text;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2200);
};

export const toast = (text: string) => {
  if (MOCK) return domToast(text);
  try {
    showToast(text);
  } catch {
    domToast(text);
  }
};

export const expand = (e: MouseEvent) => {
  if (MOCK) {
    window.location.href = 'game.html';
    return;
  }
  requestExpandedMode(e, 'game');
};

export const share = async (text: string) => {
  if (MOCK) {
    await navigator.clipboard?.writeText(text).catch(() => undefined);
    return domToast('Copied to clipboard!');
  }
  try {
    await showShareSheet({ title: 'Karma Trail', text });
  } catch {
    await navigator.clipboard?.writeText(text).catch(() => undefined);
    toast('Copied to clipboard!');
  }
};

export const askRunAsUser = async (e: Event): Promise<boolean> => {
  if (MOCK) return true;
  try {
    return await canRunAsUser(e);
  } catch {
    return false;
  }
};

export const contextUsername = (): string | null => {
  if (MOCK) return 'you';
  try {
    return context.username ?? null;
  } catch {
    return null;
  }
};

export const vibrate = (ms: number) => {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* not supported */
  }
};
