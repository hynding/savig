import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import { installDesktopHost } from './ui/desktopHost';

// In the desktop app, route file dialogs and confirms to native ones before the first render.
installDesktopHost();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
