/// <reference types="vite/client" />

// The Electron preload bridge, present only inside the desktop app (apps/desktop).
interface Window {
  savigDesktop?: import('@savig/services').SavigDesktopBridge;
}
