import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  ArrowUpRight,
  CircleHelp,
  CircleUserRound,
  Coins,
  Gift,
  LayoutDashboard,
  ListChecks,
  Menu,
  ShieldCheck,
  Trophy,
  WalletCards,
} from 'lucide-react';
import { useState } from 'react';
import { Logo, StatusPill, ThemeToggle } from './UI';

const userLinks = [
  { to: '/app', label: 'Vue d’ensemble', icon: LayoutDashboard, end: true },
  { to: '/app/gagner', label: 'Gagner', icon: Coins },
  { to: '/app/classement', label: 'Classement', icon: Trophy },
  { to: '/app/portefeuille', label: 'Portefeuille', icon: WalletCards },
  { to: '/app/parrainage', label: 'Parrainage', icon: Gift },
  { to: '/app/historique', label: 'Historique', icon: ListChecks },
];

const titles: Record<string, string> = {
  '/app': 'Votre espace',
  '/app/gagner': 'Découvrir',
  '/app/classement': 'Classement TakeCash',
  '/app/portefeuille': 'Portefeuille',
  '/app/parrainage': 'Parrainage',
  '/app/historique': 'Historique',
  '/app/assistance': 'Assistance',
  '/app/profil': 'Profil du compte',
  '/app/parametres': 'Sécurité et paramètres',
};

function UserNavigation({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav aria-label="Navigation principale" className="side-nav">
      <div className="side-nav__group-label">MON ESPACE</div>
      {userLinks.map(({ to, label, icon: Icon, end }) => (
        <NavLink key={to} to={to} end={end} onClick={onNavigate} className={({ isActive }) => `side-nav__link${isActive ? ' is-active' : ''}`}>
          <Icon size={18} strokeWidth={1.8} /><span>{label}</span>{to === '/app/gagner' && <span className="nav-link__spark" aria-hidden="true" />}
        </NavLink>
      ))}
      <div className="side-nav__group-label side-nav__group-label--spaced">BESOIN D’AIDE ?</div>
      <NavLink to="/app/assistance" onClick={onNavigate} className={({ isActive }) => `side-nav__link${isActive ? ' is-active' : ''}`}>
        <CircleHelp size={18} strokeWidth={1.8} /><span>Centre d’aide</span>
      </NavLink>
    </nav>
  );
}

export function AppShell() {
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const pageTitle = titles[location.pathname] ?? 'Votre espace';

  return (
    <div className={`app-shell${location.pathname === '/app/classement' ? ' app-shell--leaderboard' : ''}`}>
      <aside className="sidebar">
        <div className="sidebar__brand"><Logo light /></div>
        <div className="sidebar__caption">VOTRE ESPACE PERSONNEL</div>
        <UserNavigation />
        <div className="sidebar__spacer" />
        <div className="sidebar-note">
          <div className="sidebar-note__icon"><ShieldCheck size={17} /></div>
          <span className="sidebar-note__tag">LA TRANSPARENCE D’ABORD</span>
          <p>Une offre n’apparaîtra ici qu’après vérification de son partenaire et de ses conditions.</p>
          <NavLink to="/app/gagner" className="sidebar-note__link">En savoir plus <ArrowUpRight size={13} /></NavLink>
        </div>
        <div className="sidebar__bottom">
          <StatusPill tone="amber" dot>Pré-lancement</StatusPill>
          <Link className="admin-shortcut" to="/admin"><span className="admin-shortcut__icon"><CircleUserRound size={16} /></span><span>Console opérateur</span><span className="admin-shortcut__label">APERÇU</span></Link>
        </div>
      </aside>

      <div className="app-main">
        <header className="app-topbar">
          <button className="mobile-menu-button icon-button" type="button" aria-label="Ouvrir le menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)}>
            <Menu size={20} />
          </button>
          <div className="app-topbar__context"><span className="app-topbar__dot" />{pageTitle}<span className="topbar-slash">/</span><span className="topbar-subtle">Aperçu</span></div>
          <div className="app-topbar__actions"><StatusPill tone="amber" dot>Pré-lancement</StatusPill><ThemeToggle /><NavLink className="help-icon" to="/app/assistance" aria-label="Ouvrir le centre d’aide"><CircleHelp size={19} /></NavLink><NavLink className="user-avatar-link" to="/app/profil" aria-label="Profil et paramètres du compte"><span className="user-avatar" aria-hidden="true">TC</span></NavLink></div>
        </header>
        {menuOpen && <div className="mobile-menu-backdrop" onClick={() => setMenuOpen(false)} role="presentation"><div className="mobile-menu" onClick={(event) => event.stopPropagation()}><div className="mobile-menu__top"><Logo light compact /><button type="button" className="icon-button" onClick={() => setMenuOpen(false)} aria-label="Fermer le menu">×</button></div><UserNavigation onNavigate={() => setMenuOpen(false)} /><NavLink className="mobile-menu__account" to="/app/profil" onClick={() => setMenuOpen(false)}><CircleUserRound size={16} /> Profil et paramètres</NavLink><NavLink className="mobile-menu__admin" to="/admin" onClick={() => setMenuOpen(false)}>Console opérateur · aperçu</NavLink></div></div>}
        <main className="app-content"><Outlet /></main>
        <footer className="app-footer"><span>TAKECASH · APERÇU DE PRÉ-LANCEMENT</span><span>Les offres et paiements réels ne sont pas activés.</span></footer>
      </div>

      <nav className="mobile-bottom-nav" aria-label="Navigation mobile">
        {[
          { to: '/app', label: 'Accueil', icon: LayoutDashboard, end: true },
          { to: '/app/gagner', label: 'Gagner', icon: Coins },
          { to: '/app/classement', label: 'Classement', icon: Trophy },
          { to: '/app/portefeuille', label: 'Portefeuille', icon: WalletCards },
        ].map(({ to, label, icon: Icon, end }) => <NavLink key={to} to={to} end={end} className={({ isActive }) => `mobile-bottom-nav__item${isActive ? ' is-active' : ''}`}><Icon size={19} /><span>{label}</span></NavLink>)}
      </nav>
    </div>
  );
}
