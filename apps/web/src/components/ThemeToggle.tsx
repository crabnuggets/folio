import { useSyncExternalStore } from 'react';
import { Moon, Sun } from './icons';

export const themeColors = { light: '#F1F2F8', dark: '#14121D' } as const;

function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => observer.disconnect();
}

export function ThemeToggle({ showLabel = false, onChoose }: { showLabel?: boolean; onChoose?: () => void }) {
  const dark = useSyncExternalStore(subscribe, () => document.documentElement.dataset.theme === 'dark');
  const label = dark ? 'Switch to light mode' : 'Switch to dark mode';
  return <button type="button" className={showLabel ? 'menu-item' : 'icon-button quiet'} aria-label={showLabel ? undefined : label} title={showLabel ? undefined : label} onClick={() => {
    const theme = dark ? 'light' : 'dark';
    document.documentElement.dataset.theme = theme;
    const color = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (color) color.content = themeColors[theme];
    try { localStorage.setItem('folio-theme', theme); } catch { /* Keep the choice for this page when storage is unavailable. */ }
    onChoose?.();
  }}>{dark ? <Sun /> : <Moon />}{showLabel && label}</button>;
}
