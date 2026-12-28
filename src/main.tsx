import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/index.css';
import App from './App';
import './lib/install'; // catches the early install prompt

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// App-shell service worker (production only). Photos are never cached by it.
// A new build activates at once (skipWaiting + clientsClaim); the page then reloads onto it, but
// never while a shot's note is open: that waits until the note is saved or closed.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  // a shot's note is open, or someone is typing (a comment, a group name): reloading would lose it
  const noteOpen = () => {
    if (document.querySelector('main[aria-label="Camera"] .note-stage')) return true;
    const a = document.activeElement as HTMLElement | null;
    return !!a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable) && !(a as HTMLInputElement).disabled;
  };
  let waiting: number | undefined;
  const reloadWhenSafe = () => {
    if (waiting !== undefined) return;
    const tryNow = () => {
      if (noteOpen()) return;
      clearInterval(waiting);
      location.reload();
    };
    waiting = window.setInterval(tryNow, 1000);
    tryNow();
  };
  import('virtual:pwa-register')
    .then(({ registerSW }) =>
      registerSW({
        immediate: true,
        onNeedReload: reloadWhenSafe,
        onRegisteredSW(_url, reg) {
          if (!reg) return;
          // look for a new build whenever the app comes back to the front (and hourly while open)
          const check = () => void reg.update().catch(() => undefined);
          document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && check());
          setInterval(check, 60 * 60 * 1000);
        },
      }),
    )
    .catch(() => undefined);
}
