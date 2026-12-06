import { useEffect, useState, type AnchorHTMLAttributes, type MouseEvent } from 'react';

/**
 * A tiny path router. Routes are real paths (pre-rendered at build time) under the Vite base.
 * Legacy hash routes (#/questions/<slug>) are rewritten to paths on boot, see main.tsx.
 */
const base = (import.meta.env?.BASE_URL ?? '/').replace(/\/$/, '');

/** Build an app URL from an app path like "/questions/url-shortener". */
export const href = (path: string) => `${base}${path === '/' ? '/' : path}`;

export function currentPath() {
  if (typeof window === 'undefined') return '/';
  const path = window.location.pathname.slice(base.length) || '/';
  return path.length > 1 ? path.replace(/\/+$/, '').replace(/\/index\.html$/, '') || '/' : '/';
}

const listeners = new Set<() => void>();
export function navigate(to: string, { replace = false } = {}) {
  const url = to.startsWith(base + '/') || to === base ? to : href(to);
  if (replace) history.replaceState(null, '', url); else history.pushState(null, '', url);
  listeners.forEach((fn) => fn());
}

export function useLocation(initial?: { path: string; search: string }) {
  const read = () => ({ path: currentPath(), search: typeof window === 'undefined' ? '' : window.location.search });
  const [loc, setLoc] = useState(() => initial ?? read());
  useEffect(() => {
    const update = () => setLoc(read());
    listeners.add(update);
    addEventListener('popstate', update);
    return () => { listeners.delete(update); removeEventListener('popstate', update); };
  }, []);
  return loc;
}

type LinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & { to: string };

/** Internal link. Works without JavaScript (real href) and navigates client-side when it can. */
export function Link({ to, onClick, ...rest }: LinkProps) {
  const target = href(to);
  return <a {...rest} href={target} onClick={(event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || rest.target) return;
    event.preventDefault();
    navigate(target);
  }} />;
}
