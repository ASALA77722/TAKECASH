import { Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { ToastProvider } from './components/Toast';
import { AdminPage } from './pages/AdminPage';
import { AccountPage } from './pages/AccountPage';
import { AccountSettingsPage } from './pages/AccountSettingsPage';
import { DashboardPage } from './pages/DashboardPage';
import { EarnPage } from './pages/EarnPage';
import { HistoryPage } from './pages/HistoryPage';
import { LandingPage } from './pages/LandingPage';
import { LeaderboardPage } from './pages/LeaderboardPage';
import { SecureAdminPage } from './pages/SecureAdminPage';
import { ReferralPage } from './pages/ReferralPage';
import { RewardsPage } from './pages/RewardsPage';
import { PrivacyPage } from './pages/PrivacyPage';
import { SupportPage } from './pages/SupportPage';
import { WalletPage } from './pages/WalletPage';
import { PrivateDemoProfilePage, PrivateDemoUnavailablePage } from './pages/PrivateDemoPages';

function NotFoundPage() {
  return <main className="not-found"><span className="eyebrow">404 · PAGE INTROUVABLE</span><h1>On a perdu cette page.</h1><p>Cette adresse n’existe pas dans l’aperçu TAKECASH.</p><a className="button button--dark" href="/">Revenir à l’accueil</a></main>;
}

export default function App() {
  const syntheticPreview = import.meta.env.VITE_SYNTHETIC_PREVIEW === 'true';

  return (
    <ToastProvider>
      {syntheticPreview && (
        <aside className="synthetic-preview-banner" role="alert">
          <strong>ENVIRONNEMENT DE TEST · DONNÉES 100 % SYNTHÉTIQUES</strong>
          <span>Aucun revenu, encaissement, utilisateur ou paiement réel. N’utilise pas de données personnelles.</span>
        </aside>
      )}
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/confidentialite" element={<PrivacyPage />} />
        <Route path="/app" element={<AppShell />}>
          <Route index element={<DashboardPage />} />
          <Route path="gagner" element={<EarnPage />} />
          <Route path="classement" element={<LeaderboardPage />} />
          <Route path="recompenses" element={<RewardsPage />} />
          <Route path="portefeuille" element={<WalletPage />} />
          <Route path="parrainage" element={<ReferralPage />} />
          <Route path="historique" element={<HistoryPage />} />
          <Route path="assistance" element={<SupportPage />} />
          <Route path="profil" element={syntheticPreview ? <PrivateDemoProfilePage /> : <AccountSettingsPage />} />
          <Route path="parametres" element={syntheticPreview
            ? <PrivateDemoUnavailablePage feature="settings" />
            : <AccountSettingsPage />}
          />
        </Route>
        <Route path="/compte" element={syntheticPreview
          ? <PrivateDemoUnavailablePage feature="account" standalone />
          : <AccountPage />}
        />
        <Route path="/compte/verifier-email" element={syntheticPreview
          ? <PrivateDemoUnavailablePage feature="account" standalone />
          : <AccountPage />}
        />
        <Route path="/compte/changer-email" element={syntheticPreview
          ? <PrivateDemoUnavailablePage feature="account" standalone />
          : <AccountPage />}
        />
        <Route path="/compte/recuperation" element={syntheticPreview
          ? <PrivateDemoUnavailablePage feature="account" standalone />
          : <AccountPage />}
        />
        <Route path="/admin" element={syntheticPreview
          ? <PrivateDemoUnavailablePage feature="admin" standalone />
          : <AdminPage />}
        />
        <Route path="/admin/classements" element={syntheticPreview
          ? <PrivateDemoUnavailablePage feature="admin" standalone />
          : <Navigate to="/admin/securise" replace />}
        />
        <Route path="/admin/securise" element={syntheticPreview
          ? <PrivateDemoUnavailablePage feature="admin" standalone />
          : <SecureAdminPage />}
        />
        <Route path="/dashboard" element={<Navigate to="/app" replace />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </ToastProvider>
  );
}
