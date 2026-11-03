import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { BrowserRouter } from 'react-router-dom'; // Import BrowserRouter
import './index.css'; // Assuming you have this
import { initAnalytics } from './services/analytics';
import './pwaRegister';

initAnalytics();

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter> {/* Wrap the App component */}
      <App />
    </BrowserRouter>
  </React.StrictMode>
);
