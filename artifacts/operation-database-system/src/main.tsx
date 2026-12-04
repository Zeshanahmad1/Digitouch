try {
  const savedUiTheme = typeof window !== "undefined" ? localStorage.getItem("ops-ui-theme") : null;
  if (savedUiTheme === "dark") { document.documentElement.classList.add("dark"); document.documentElement.dataset.uiTheme = "dark"; }
} catch { /* storage unavailable */ }

import { createRoot } from 'react-dom/client';

import App from './App';
import { ErrorBoundary } from '@/components/error-boundary';
import { ConfirmDeleteProvider } from '@/components/confirm-delete';

import './index.css';
import { applyUiPrefs, readUiPrefs } from '@/lib/ui-prefs';
import { applySiteBackground } from '@/lib/brand-backdrop';

applyUiPrefs(readUiPrefs());
applySiteBackground();

createRoot(document.getElementById('root')!, {
  // Keeps caught errors off reportError(), which would raise the dev overlay.
  onCaughtError: (error, errorInfo) => {
    console.error(error, errorInfo.componentStack);
  },
}).render(
  <ErrorBoundary>
    <ConfirmDeleteProvider>
      <App />
    </ConfirmDeleteProvider>
  </ErrorBoundary>,
);
