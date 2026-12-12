import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import App from './App';
import { ThemeProvider } from './components/ThemeProvider';

function renderDemoRoute(path: string) {
  return renderToStaticMarkup(
    <ThemeProvider>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </ThemeProvider>,
  );
}

describe('routes de l’aperçu public Cloudflare', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('propose des préférences locales sans créer un compte de démonstration', () => {
    vi.stubEnv('VITE_SYNTHETIC_PREVIEW', 'true');
    const markup = renderDemoRoute('/app/profil');

    expect(markup).toContain('APERÇU PUBLIC · DONNÉES 100 % SYNTHÉTIQUES');
    expect(markup).toContain('Vos préférences d’interface');
    expect(markup).toContain('Pas de profil TAKECASH connecté dans cet aperçu.');
    expect(markup).toContain('stockage local');
    expect(markup).not.toContain('SYNTHÉTIQUE · MEMBRE DÉMO');
    expect(markup).not.toContain('@');
    expect(markup).not.toContain('<form');
  });

  it('ne rend pas les formulaires de connexion ou d’inscription', () => {
    vi.stubEnv('VITE_SYNTHETIC_PREVIEW', 'true');
    const markup = renderDemoRoute('/compte?mode=register');

    expect(markup).toContain('Les comptes TAKECASH ne sont pas activés.');
    expect(markup).toContain('Cet aperçu est accessible publiquement sans connexion.');
    expect(markup).not.toContain('Créer mon compte.');
    expect(markup).not.toContain('<form');
  });

  it('désactive toutes les routes administrateur et n’affiche aucune console', () => {
    vi.stubEnv('VITE_SYNTHETIC_PREVIEW', 'true');
    const markup = renderDemoRoute('/admin/securise');

    expect(markup).toContain('La console d’administration est désactivée.');
    expect(markup).not.toContain('Console authentifiée');
    expect(markup).not.toContain('MFA obligatoire pour l’administration');
  });

  it('garde l’accueil public synthétique honnête, sans offrir de lecture ni exposer de connexion', () => {
    vi.stubEnv('VITE_SYNTHETIC_PREVIEW', 'true');
    const markup = renderDemoRoute('/');

    expect(markup).toContain('APERÇU PUBLIC · DONNÉES 100 % SYNTHÉTIQUES');
    expect(markup).toContain('Une pub,');
    expect(markup).toContain('si disponible.');
    expect(markup).toContain('Offre à confirmer');
    expect(markup).not.toContain('Une pub réelle.');
    expect(markup).not.toContain('Offre réelle');
    expect(markup).toContain('Disponibilité non communiquée');
    expect(markup).toContain('Aucun fournisseur public connecté.');
    expect(markup).toContain('Lecture indisponible');
    expect(markup).not.toContain('REGARDER LES PUBLICITÉS');
    expect(markup).not.toContain('0 publicités disponibles');
    expect(markup).not.toContain('href="/compte?mode=login"');
    expect(markup).not.toContain('href="/admin"');
    expect(markup).not.toContain('SYNTHÉTIQUE · Camille');
    expect(markup).not.toContain('Explorer TAKECASH étape par étape');
  });

  it('explique les données fictives et l’absence de collecte de compte dans la page de confidentialité', () => {
    vi.stubEnv('VITE_SYNTHETIC_PREVIEW', 'true');
    const markup = renderDemoRoute('/confidentialite');

    expect(markup).toContain('Ce que cette démo contient');
    expect(markup).toContain('Aperçu public sans compte TAKECASH.');
    expect(markup).toContain('Le Worker expose seulement quatre réponses GET synthétiques');
    expect(markup).toContain('Aucun formulaire de support ni champ d’adresse e-mail');
    expect(markup).not.toContain('Cloudflare Access');
    expect(markup).not.toContain('Ce que le code peut traiter');
    expect(markup).not.toContain('DURÉES CONNUES DANS LE CODE');
  });

  it('n’affiche pas de formulaire de support ni de champ d’adresse e-mail', () => {
    vi.stubEnv('VITE_SYNTHETIC_PREVIEW', 'true');
    const markup = renderDemoRoute('/app/assistance');

    expect(markup).toContain('Aucun formulaire public.');
    expect(markup).toContain('Aucune adresse e-mail ni aucun message ne sont demandés');
    expect(markup).not.toContain('<form');
    expect(markup).not.toContain('type="email"');
  });

  it('rend toutes les rubriques de produit ou une page explicitement désactivée', () => {
    vi.stubEnv('VITE_SYNTHETIC_PREVIEW', 'true');
    const paths = [
      '/', '/confidentialite', '/app', '/app/gagner', '/app/classement',
      '/app/recompenses', '/app/portefeuille', '/app/parrainage', '/app/historique',
      '/app/assistance', '/app/profil', '/app/parametres', '/compte',
      '/compte/verifier-email', '/compte/changer-email', '/compte/recuperation',
      '/admin', '/admin/classements', '/admin/securise',
    ];

    for (const path of paths) {
      const markup = renderDemoRoute(path);
      expect(markup, path).toContain('APERÇU PUBLIC · DONNÉES 100 % SYNTHÉTIQUES');
      expect(markup, path).not.toContain('PAGE INTROUVABLE');
      expect(markup, path).not.toContain('Console authentifiée');
      expect(markup, path).not.toContain('Créer mon compte.');
    }
  });
});
