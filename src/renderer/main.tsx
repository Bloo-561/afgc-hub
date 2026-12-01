// src/renderer/main.tsx
import React from 'react';
import ReactDOM from 'react-dom/client';
import { MantineProvider } from '@mantine/core';
import { Notifications } from '@mantine/notifications';
import '@mantine/core/styles.css';
import '@mantine/notifications/styles.css';
import './styles/app.css';
import { theme, cssVariablesResolver } from './theme';
import App from './App';
import { api } from './lib/api';
import { installLegacyApi, migrateLegacyTokens } from './lib/legacy';

installLegacyApi();
void migrateLegacyTokens((t) => api.settings.adoptLegacyTokens(t));

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <MantineProvider theme={theme} forceColorScheme="dark" cssVariablesResolver={cssVariablesResolver}>
      <Notifications position="bottom-right" limit={4} />
      <App />
    </MantineProvider>
  </React.StrictMode>
);
