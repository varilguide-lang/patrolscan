import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { Toaster } from 'react-hot-toast'
import App from './App'
import './index.css'
import { registerServiceWorker } from './utils/pwaUpdate'
import PWAInstallPrompt from './components/PWAInstallPrompt'

registerServiceWorker()

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
      <PWAInstallPrompt />
      <Toaster
        position="top-right"
        toastOptions={{
          style: {
            background: 'var(--panel)',
            color: 'var(--text)',
            border: '1px solid var(--border)',
            boxShadow: 'var(--shadow)',
          },
        }}
      />
    </BrowserRouter>
  </React.StrictMode>,
)
