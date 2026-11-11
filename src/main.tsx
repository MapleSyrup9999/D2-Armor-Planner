import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import { StoreProvider } from './store/store';
import { RunProvider } from './ui/runContext';
import './ui/styles.css';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <StoreProvider>
      <RunProvider>
        <App />
      </RunProvider>
    </StoreProvider>
  </React.StrictMode>,
);
