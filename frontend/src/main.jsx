import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import App from './App';

// The worker caches the frontend shell. Account content is cached separately
// only when the signed-in person opts in from Settings.
if (import.meta.env.PROD && window.isSecureContext && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/workspace-worker.js").catch((error) => {
      console.warn("Workspace shell could not be registered:", error.message);
    });
  }, { once: true });
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
