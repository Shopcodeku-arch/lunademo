import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { applyMotionPref } from './utils/motion';
import { applyTheme } from './utils/theme';

applyTheme(); // terapkan tema gelap/terang Lumi sebelum tampilan pertama digambar
applyMotionPref(); // preferensi "Animasi penuh" berlaku sebelum tampilan pertama digambar

// Sinkronkan tinggi aplikasi (--app-h) dengan area terlihat agar keyboard HP & bilah alamat tidak memotong tampilan.
function syncViewportHeight() {
  const height = window.visualViewport?.height ?? window.innerHeight;
  if (height > 0) {
    document.documentElement.style.setProperty('--app-h', `${Math.round(height)}px`);
  }
}

syncViewportHeight();
window.addEventListener('resize', syncViewportHeight, { passive: true });
window.addEventListener('orientationchange', syncViewportHeight, { passive: true });
window.visualViewport?.addEventListener('resize', syncViewportHeight, { passive: true });
window.visualViewport?.addEventListener('scroll', syncViewportHeight, { passive: true });

createRoot(document.getElementById('root')!).render(<App />);
