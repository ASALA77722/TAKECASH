import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';

import { LocalAssistantProvider } from '../components/LocalAssistant';
import { DashboardPage } from './DashboardPage';

function renderPage() {
  return renderToStaticMarkup(
    <MemoryRouter>
      <LocalAssistantProvider>
        <DashboardPage />
      </LocalAssistantProvider>
    </MemoryRouter>,
  );
}

afterEach(() => vi.unstubAllEnvs());

describe('accueil membre TAKECASH', () => {
  it('remplace le parcours guidé et la progression collective par un accueil bref orienté catalogue', () => {
    vi.stubEnv('VITE_SYNTHETIC_PREVIEW', 'false');
    const markup = renderPage();

    expect(markup).toContain('Ce qui compte est confirmé.');
    expect(markup).toContain('href="/app/gagner"');
    expect(markup).toContain('Voir l’état du catalogue');
    expect(markup).toContain('Catalogue vidéo');
    expect(markup).toContain('Disponibilité non communiquée');
    expect(markup).toContain('Lecture indisponible');
    expect(markup).not.toContain('home-command-next');
    expect(markup).not.toContain('home-journey-panel');
    expect(markup).not.toContain('PROGRESSION COLLECTIVE');
    expect(markup).not.toContain('PARCOURS FACULTATIF');
    expect(markup).not.toContain('Aucune publicité, progression ni récompense n’est simulée.');
  });

  it('ne révèle aucune statistique personnelle avant la réponse authentifiée du serveur', () => {
    vi.stubEnv('VITE_SYNTHETIC_PREVIEW', 'false');
    const markup = renderPage();

    expect(markup).toContain('Lecture des données personnelles côté serveur');
    expect(markup).not.toContain('class="home-personal-stats"');
    expect(markup).not.toContain('247');
    expect(markup).not.toContain('#128');
    expect(markup).not.toContain('3,45 €');
    expect(markup).not.toContain('Membre de démonstration');
  });

  it('signale que les données personnelles sont masquées dans l’aperçu synthétique', () => {
    vi.stubEnv('VITE_SYNTHETIC_PREVIEW', 'true');
    const markup = renderPage();

    expect(markup).toContain('DÉMO SYNTHÉTIQUE');
    expect(markup).toContain('Les données personnelles sont masquées dans cet aperçu synthétique.');
    expect(markup).not.toContain('class="home-personal-stats"');
    expect(markup).not.toContain('247');
    expect(markup).not.toContain('#128');
  });

  it('montre le WebGL réel et conserve une scène de repli si le navigateur ne le prend pas en charge', () => {
    vi.stubEnv('VITE_SYNTHETIC_PREVIEW', 'false');
    const markup = renderPage();

    expect(markup).toContain('data-scene-state="loading"');
    expect(markup).toContain('data-scene-engine="pending"');
    expect(markup).toContain('class="orbital-scene__canvas"');
    expect(markup).toContain('orbital-scene__fallback-orbits');
    expect(markup).toContain('Symbole Play tridimensionnel entouré de trois orbites animées');
  });
});
