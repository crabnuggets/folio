import { useSyncExternalStore } from 'react';
import { prefersMotion } from '../lib/motion';
import { Moon, Sun } from './icons';

export const themeColors = { light: '#F1F2F8', dark: '#14121D' } as const;

function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => observer.disconnect();
}

let fadeTimer: ReturnType<typeof setTimeout> | undefined;

export function ThemeToggle({ showLabel = false }: { showLabel?: boolean }) {
  const dark = useSyncExternalStore(subscribe, () => document.documentElement.dataset.theme === 'dark');
  const label = dark ? 'Switch to light mode' : 'Switch to dark mode';
  return <button type="button" className={showLabel ? 'menu-item' : 'icon-button quiet'} aria-label={showLabel ? undefined : label} title={showLabel ? undefined : label} onClick={() => {
    const theme = dark ? 'light' : 'dark';
    // Colours cross-fade for the switch only, so other transitions keep their own timing.
    const root = document.documentElement;
    if (prefersMotion()) {
      root.classList.add('theme-fade');
      clearTimeout(fadeTimer); fadeTimer = setTimeout(() => root.classList.remove('theme-fade'), 400);
    }
    document.documentElement.dataset.theme = theme;
    const color = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (color) color.content = themeColors[theme];
    try { localStorage.setItem('folio-theme', theme); } catch { /* Keep the choice for this page when storage is unavailable. */ }
  }}>{dark ? <Sun /> : <Moon />}{showLabel && label}</button>;
}
