import React from 'react';
import ReactDOM from 'react-dom/client';
import 'katex/dist/katex.min.css';
import './styles/global.css';
import { App } from './App';

const rootEl = document.getElementById('root');

if (rootEl) {
  ReactDOM.createRoot(rootEl).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}

// Service Worker yalnızca web/PWA ortamında kaydedilir; Android APK kendi yerel asset sunucusunu kullanır
if (
  typeof window !== 'undefined' &&
  !window.AndroidBridge &&
  'serviceWorker' in navigator
) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js', { scope: './', updateViaCache: 'none' })
      .then((reg) => {
        reg.update().catch(() => {
          // Çevrimdışı veya kısıtlı ortamlarda güncelleme hatasını yoksay
        });
      })
      .catch(() => {
        // Geliştirme veya kısıtlı ortamlarda SW kayıt hatasını sessizce yoksay
      });
  });
}
