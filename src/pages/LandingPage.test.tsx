import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MemoryRouter } from 'react-router-dom';

import { LocalAssistantProvider } from '../components/LocalAssistant';
import { ThemeProvider } from '../components/ThemeProvider';
import { LandingPage } from './LandingPage';

function renderPage() {
  return renderToStaticMarkup(
    <ThemeProvider>
      <MemoryRouter>
        <LocalAssistantProvider>
          <LandingPage />
        </LocalAssistantProvider>
      </MemoryRouter>
    </ThemeProvider>,
  );
}

describe('accueil public TAKECASH', () => {
  it('explique le lien publicité-validation avant de placer le catalogue juste après', () => {
    const markup = renderPage();

    expect(markup).toContain('REGARDE.');
    expect(markup).toContain('GAGNE.');
    expect(markup).toContain('PROFITE.');
    expect(markup).toContain('« Gagne » n’est pas une garantie');
    expect(markup).toContain('Une pub,');
    expect(markup).toContain('si disponible.');
    expect(markup).toContain('Une validation.');
    expect(markup).toContain('Offre à confirmer');
    expect(markup).not.toContain('Offre réelle');
    expect(markup).not.toContain('Une pub réelle.');
    expect(markup).toContain('confirmation du fournisseur, puis le contrôle du serveur');
    expect(markup).toContain('href="#catalogue"');
    expect(markup).toContain('href="/app/gagner"');
    expect(markup.indexOf('Disponibilité non communiquée')).toBeLessThan(markup.indexOf('Consulter les vidéos'));
    expect(markup.indexOf('class="audit-hero premium-hero"')).toBeLessThan(markup.indexOf('id="catalogue"'));
    expect(markup).toContain('Catalogue publicitaire');
    expect(markup).toContain('Disponibilité non communiquée');
    expect(markup).toContain('Aucun fournisseur public connecté.');
    expect(markup).toContain('Nombre d’annonces non communiqué; aucun contenu n’est simulé.');
    expect(markup).toContain('Lecture indisponible');
    expect(markup).toContain('Aucun lecteur réel n’est branché dans cet aperçu.');
    expect(markup).not.toContain('REGARDER LES PUBLICITÉS');
    expect(markup).not.toContain('0 publicités disponibles');
    expect(markup).not.toContain('Paiement envoyé');
  });

  it('monte une scène Three.js WebGL interactive, avec un fallback accessible', () => {
    const markup = renderPage();

    expect(markup).toContain('aria-label="Composition décorative tridimensionnelle de coffrets cadeaux et pièces dorées. Aucun objet représenté n’a de valeur de paiement."');
    expect(markup).toContain('data-scene-state="loading"');
    expect(markup).toContain('data-scene-engine="pending"');
    expect(markup).toContain('data-scene-composition="rewards"');
    expect(markup).toContain('class="orbital-scene__canvas"');
    expect(markup).toContain('premium-scene__fallback-coin');
    expect(markup).toContain('premium-scene__fallback-gift');
    expect(markup).toContain('orbital-scene__fallback-orbits');
    expect(markup).toContain('INITIALISATION 3D');
  });

  it('garde les récompenses clairement conditionnelles et ne rend aucune statistique synthétique', () => {
    const markup = renderPage();

    expect(markup).toContain('indicatif, non financé, non dû et non retirable');
    expect(markup).not.toContain('SYNTHÉTIQUE ·');
    expect(markup).not.toContain('Solde réel');
    expect(markup).not.toContain('RANG PERSONNEL RÉEL');
    expect(markup).not.toContain('3,45 €');
    expect(markup).not.toContain('Membre de démonstration');
  });

  it('propose quatre destinations mobiles, le menu Plus et des étapes de validation lisibles', () => {
    const markup = renderPage();
    const quickNavigation = markup.match(/<nav\b(?=[^>]*aria-label="Navigation rapide")[^>]*>[\s\S]*?<\/nav>/)?.[0] ?? '';
    const primaryDestinations = quickNavigation.split('class="audit-home-more__panel"')[0] ?? '';

    expect(primaryDestinations.match(/<a\b/g)).toHaveLength(3);
    expect(quickNavigation).toContain('Accueil');
    expect(quickNavigation).toContain('Vidéos');
    expect(quickNavigation).toContain('Classement');
    expect(quickNavigation).toContain('Plus');
    expect(quickNavigation).toContain('class="audit-home-more premium-home-more"');
    expect(markup).toContain('Trois étapes. Une seule validation.');
    expect(markup).toContain('Validation serveur');
    expect(markup).not.toContain('Explorer TAKECASH étape par étape');
  });
});
