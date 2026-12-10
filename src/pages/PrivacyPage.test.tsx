import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import App from '../App';
import { ThemeProvider } from '../components/ThemeProvider';

function renderRoute(path: string) {
  return renderToStaticMarkup(
    <ThemeProvider>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </ThemeProvider>,
  );
}

describe('page publique de confidentialité', () => {
  it('résout /confidentialite et affiche les informations à compléter sans inventer de contact', () => {
    const markup = renderRoute('/confidentialite');
    expect(markup).toContain('Vie privée et données personnelles');
    expect(markup).toContain('Ce que le code peut traiter');
    expect(markup).toContain('Demandes disponibles dans l’aperçu');
    expect(markup).toContain('Aucune dénomination juridique');
    expect(markup).toContain('ne revendique pas la conformité au RGPD');
    expect(markup).toContain('href="/app/parametres"');
    expect(markup).not.toContain('privacy@');
  });

  it('publie un lien interne depuis l’accueil, le compte et les paramètres applicatifs', () => {
    expect(renderRoute('/')).toContain('href="/confidentialite"');
    expect(renderRoute('/compte?mode=login')).toContain('href="/confidentialite"');
    expect(renderRoute('/app/profil')).toContain('href="/confidentialite"');
  });
});
