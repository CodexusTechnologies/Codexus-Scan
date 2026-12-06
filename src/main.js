import '@fontsource/manrope/400.css';
import '@fontsource/manrope/600.css';
import '@fontsource/manrope/700.css';
import '@fontsource/manrope/800.css';
import './styles/app.css';
import { registerRoutes, render } from './router.js';
import { loadSettings, applyTheme } from './lib/services.js';
import home from './views/home.js';
import camera from './views/camera.js';
import crop from './views/crop.js';
import documentView from './views/document.js';
import editor from './views/editor.js';
import sign from './views/sign.js';
import { isNative } from './lib/platform.js';

async function boot() {
  await loadSettings();
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
  registerRoutes({ home, camera, crop, doc: documentView, editor, sign }, document.getElementById('app'));
  if (!location.hash || location.hash.startsWith('#/crop') || location.hash.startsWith('#/camera')) history.replaceState(null, '', '#/home');
  render();
  if (isNative()) {
    const { SplashScreen } = await import('@capacitor/splash-screen');
    SplashScreen.hide().catch(() => {});
  }
  document.documentElement.classList.add('ready');
}

boot();
