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
  it('met le visionnage publicitaire et ses conditions réelles au premier plan sur l’accueil', () => {
    const markup = renderRoute('/');

    expect(markup).toContain('REGARDE');
    expect(markup).toContain('GAGNE');
    expect(markup).toContain('RECOMMENCE');
    expect(markup).toContain('REGARDER LES PUBLICITÉS');
    expect(markup).toContain('href="/app/gagner"');
    expect(markup).toContain('Disponibilité non communiquée');
    expect(markup).toContain('Aucun fournisseur public connecté.');
    expect(markup).not.toContain('0 publicités disponibles');
    expect(markup).toContain('Lecture…');
    expect(markup).toContain('aria-label="Navigation rapide"');
    expect(markup).toContain('Explorer TAKECASH étape par étape');
    expect(markup).toContain('Découvrir les vidéos');
    expect(markup).toContain('Passer la découverte');
    expect(markup).toContain('aria-label="Étapes de découverte"');
  });

  it('expose un assistant local contextuel sans prétendre être une IA externe', () => {
    const markup = renderRoute('/app/gagner');

    expect(markup).toContain('Assistant TAKECASH');
    expect(markup).toContain('Réponses locales · aucune IA externe');
    expect(markup).toContain('CONTEXTE · VIDÉOS');
    expect(markup).toContain('Pourquoi la disponibilité des vidéos n’est-elle pas communiquée ?');
    expect(markup).toContain('d’appel réseau');
  });

  it('ne déduit pas une quantité nulle d’inventaire de l’absence de fournisseur connecté', () => {
    const markup = renderRoute('/app/gagner');

    expect(markup).toContain('0 fournisseurs connectés');
    expect(markup).toContain('Disponibilité non communiquée');
    expect(markup).toContain('Disponibilité non communiquée');
    expect(markup).toContain('Nombre d’annonces non communiqué');
    expect(markup).toContain('Quantité non communiquée');
    expect(markup).not.toContain('Aucune vidéo disponible pour le moment.');
    expect(markup).not.toContain('0 contenu disponible');
    expect(markup).toContain('Lecture indisponible');
    expect(markup).toContain('Aucun lecteur réel n’est branché dans cet aperçu.');
    expect(markup).toContain('ne peut créditer un visionnage');
  });

  it('garde cinq destinations prioritaires dans la barre mobile et conserve le reste dans le menu', () => {
    const markup = renderRoute('/app/gagner');
    const quickNavigation = markup.match(/<nav\b(?=[^>]*aria-label="Navigation rapide")[^>]*>[\s\S]*?<\/nav>/)?.[0] ?? '';
    const primaryNavigation = markup.match(/<nav\b(?=[^>]*aria-label="Navigation principale")[^>]*>[\s\S]*?<\/nav>/)?.[0] ?? '';

    expect(quickNavigation.match(/<a\b/g)).toHaveLength(5);
    expect(quickNavigation).toContain('href="/app"');
    expect(quickNavigation).toContain('href="/app/gagner"');
    expect(quickNavigation).toContain('href="/app/classement"');
    expect(quickNavigation).toContain('href="/app/recompenses"');
    expect(quickNavigation).toContain('href="/app/profil"');
    expect(quickNavigation).not.toContain('href="/app/historique"');
    expect(quickNavigation).toContain('mobile-bottom-nav__item--featured');
    expect(quickNavigation).not.toContain('Ouvrir toutes les rubriques');
    expect(primaryNavigation).toContain('href="/app/recompenses"');
    expect(primaryNavigation).toContain('href="/app/historique"');
    expect(markup).toContain('class="assistant-shortcut"');
    expect(markup).not.toContain('class="assistant-launcher"');
    expect(markup).not.toContain('topbar-video-link');
    expect(markup).toContain('mobile-profile-button');
    expect(markup).toContain('id="mobile-menu-dialog"');
  });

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
