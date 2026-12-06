import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

const isTauriDesktop =
  window.location.protocol === 'tauri:' ||
  window.location.hostname === 'tauri.localhost';

async function bootstrap() {
  if (isTauriDesktop) {
    const { invoke } = await import('@tauri-apps/api/core');
    const token = await invoke<string>('get_core_api_token');
    const nativeFetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const inputUrl = input instanceof Request
        ? input.url
        : input instanceof URL
          ? input.href
          : input;

      if (typeof inputUrl === 'string' && /^\/api(?:\/|$)/.test(inputUrl)) {
        const apiUrl = `http://127.0.0.1:3000${inputUrl}`;
        const original = input instanceof Request
          ? new Request(apiUrl, input)
          : new Request(apiUrl, init);
        const headers = new Headers(original.headers);
        if (token) headers.set('X-Zero-Core-Token', token);
        return nativeFetch(new Request(original, {
          headers,
          signal: init?.signal ?? (input instanceof Request ? input.signal : AbortSignal.timeout(120_000))
        }));
      }

      return nativeFetch(input, init);
    };
  }

  createRoot(document.getElementById('root')!).render(<App />);
}

void bootstrap().catch((error: unknown) => {
  console.error('ZERO Desktop initialization failed:', error);
  const root = document.getElementById('root');
  if (root) root.textContent = `ZERO gagal memulai: ${error instanceof Error ? error.message : String(error)}`;
});
