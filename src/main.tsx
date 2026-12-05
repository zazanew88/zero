import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

const isTauriDesktop =
  window.location.protocol === 'tauri:' ||
  window.location.hostname === 'tauri.localhost';

if (isTauriDesktop) {
  const nativeFetch = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const inputUrl = input instanceof Request
      ? input.url
      : input instanceof URL
        ? input.href
        : input;

    if (typeof inputUrl === 'string' && /^\/api(?:\/|$)/.test(inputUrl)) {
      const apiUrl = `http://127.0.0.1:3000${inputUrl}`;
      const requestInit = {
        ...init,
        signal: init?.signal ?? (input instanceof Request ? input.signal : AbortSignal.timeout(120_000))
      };
      return input instanceof Request
        ? nativeFetch(new Request(apiUrl, input), requestInit)
        : nativeFetch(apiUrl, requestInit);
    }

    return nativeFetch(input, init);
  };
}

createRoot(document.getElementById('root')!).render(<App />);
