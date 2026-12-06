import { Moon, Sun } from 'lucide-react';
import { toggleTheme, useTheme } from '../appearance';

export function ThemeToggle() {
  const dark = useTheme() === 'dark';
  const Icon = dark ? Sun : Moon;
  return <button type="button" className="button secondary theme-toggle" aria-label="Dark mode" aria-pressed={dark}
    title={`Switch to ${dark ? 'light' : 'dark'} mode`} onClick={toggleTheme}>
    <Icon size={19} aria-hidden="true" />
  </button>;
}
