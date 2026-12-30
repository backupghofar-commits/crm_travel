import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import {ErrorBoundary} from './components/error-boundary.tsx';
import {installAuthenticatedApiFetch} from './lib/api-auth.ts';
import './index.css';

installAuthenticatedApiFetch();

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  if (import.meta.env.PROD) {
    registerSW({
      immediate: true,
      onOfflineReady() {},
      onNeedRefresh() {},
    });
  } else {
    const hadController = Boolean(navigator.serviceWorker.controller);
    (async () => {
      try {
        if ('caches' in window) {
          const keys = await caches.keys();
          await Promise.all(keys.map((key) => caches.delete(key)));
        }
        const registrations = await navigator.serviceWorker.getRegistrations();
        const unregistered = await Promise.all(registrations.map((reg) => reg.unregister()));
        if (
          (hadController || unregistered.some(Boolean)) &&
          window.sessionStorage.getItem('tamima_dev_sw_reset') !== '1'
        ) {
          window.sessionStorage.setItem('tamima_dev_sw_reset', '1');
          window.location.reload();
        }
      } catch {
        // Ignore cleanup errors
      }
    })();
  }
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary fallbackTitle="TAMIMA Workspace mengalami kendala">
    <App />
  </ErrorBoundary>
);
