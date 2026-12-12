import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { ThemeProvider } from './components/ThemeProvider';
import './styles.css';
import './leaderboard.css';
import './redesign.css';
import './experience.css';
import './premium-blue.css';
import './home-command.css';
import './reading-comfort.css';
import './landing-page.css';
import './visual-refresh.css';
import './audit-cible.css';
import './premium-home.css';
import '@fontsource-variable/manrope';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </ThemeProvider>
  </React.StrictMode>,
);
