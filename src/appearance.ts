import { useSyncExternalStore } from 'react';

type Theme = 'light' | 'dark';
type Appearance = 'system' | Theme;

const storageKey = 'sd-sketchbook:appearance';
const preferenceQuery = '(prefers-color-scheme: dark)';
const changeEvent = 'sketchbook:appearance';

function getAppearance(): Appearance {
  const value = document.documentElement.dataset.themePreference;
  return value === 'light' || value === 'dark' ? value : 'system';
}

function getTheme(): Theme {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

function applyAppearance(appearance: Appearance) {
  const theme = appearance === 'system' ? (matchMedia(preferenceQuery).matches ? 'dark' : 'light') : appearance;
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.themePreference = appearance;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#1b1d18' : '#f9f6ef');
  window.dispatchEvent(new Event(changeEvent));
}

export function startAppearance() {
  const media = matchMedia(preferenceQuery);
  const onSystemChange = () => { if (getAppearance() === 'system') applyAppearance('system'); };
  const onStorage = (event: StorageEvent) => {
    if (event.key === storageKey || event.key === null) {
      applyAppearance(event.newValue === 'light' || event.newValue === 'dark' ? event.newValue : 'system');
    }
  };
  media.addEventListener('change', onSystemChange);
  window.addEventListener('storage', onStorage);
  applyAppearance(getAppearance());
  return () => {
    media.removeEventListener('change', onSystemChange);
    window.removeEventListener('storage', onStorage);
  };
}

export function toggleTheme() {
  const theme = getTheme() === 'dark' ? 'light' : 'dark';
  applyAppearance(theme);
  try { localStorage.setItem(storageKey, theme); } catch { /* The in-page choice still works. */ }
}

function subscribe(callback: () => void) {
  window.addEventListener(changeEvent, callback);
  return () => window.removeEventListener(changeEvent, callback);
}

export function useTheme() {
  return useSyncExternalStore(subscribe, getTheme, (): Theme => 'light');
}
