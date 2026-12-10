import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import App from './App';
import { ThemeProvider } from './components/ThemeProvider';

function renderRoute(path: string) {
  return renderToStaticMarkup(
    <ThemeProvider>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </ThemeProvider>,
  );
}

const appRoutes = [
  '/app',
  '/app/gagner',
  '/app/classement',
  '/app/recompenses',
  '/app/historique',
  '/app/profil',
  '/app/assistance',
  '/app/portefeuille',
  '/app/parrainage',
  '/app/parametres',
];

describe('routes de la plateforme', () => {
  it.each(appRoutes)('%s se résout dans le shell membre et indique le lien actif', (path) => {
    const markup = renderRoute(path);
    expect(markup).not.toContain('404 · PAGE INTROUVABLE');
    expect(markup).toContain(`href="${path}"`);
    expect(markup).toContain('aria-current="page"');
    expect(markup).toContain('aria-controls="mobile-menu-dialog"');
    expect(markup).toContain('id="mobile-menu-dialog"');
  });

  it.each([
    ['/admin', 'CONSOLE OPÉRATEUR'],
    ['/admin/securise', 'Console authentifiée'],
  ])('%s se résout sans afficher la page introuvable', (path, expectedLabel) => {
    const markup = renderRoute(path);
    expect(markup).not.toContain('404 · PAGE INTROUVABLE');
    expect(markup).toContain(expectedLabel);
  });
});
