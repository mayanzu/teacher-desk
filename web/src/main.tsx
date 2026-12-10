import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ConfirmProvider } from './components/ConfirmDialog';
import { ErrorBoundary } from './components/ErrorBoundary';
import './styles/comic.css';
import './styles/app.css';
import './styles/entry.css';
import './styles/internship.css';
import './styles/polish.css';

const container = document.getElementById('root');

if (!container) throw new Error('未找到 #root 挂载点');

createRoot(container).render(
  <StrictMode>
    <ErrorBoundary scope="应用">
      <ConfirmProvider>
        <App />
      </ConfirmProvider>
    </ErrorBoundary>
  </StrictMode>,
);
