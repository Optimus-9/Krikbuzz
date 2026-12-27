import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './index.css';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>
);

// Only register a built production shell, never Vite's hot-reload dev assets.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  const register = () => navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => console.warn('Offline app shell could not be installed.'));
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}
