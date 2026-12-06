import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import { installDesktopHost } from './ui/desktopHost';
import { startDesktopIntegration } from './ui/desktopIntegration';

// In the desktop app, route file dialogs and confirms to native ones before the first render, and
// hook up the OS document lifecycle (file opens, close prompt).
if (installDesktopHost() && window.savigDesktop) startDesktopIntegration(window.savigDesktop);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
