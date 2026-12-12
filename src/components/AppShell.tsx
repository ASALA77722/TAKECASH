import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Gift,
  History,
  LayoutDashboard,
  Menu,
  MessageCircle,
  ShieldCheck,
  Trophy,
  UserPlus,
  UserRound,
  Video,
  WalletCards,
  X,
} from 'lucide-react';
import { useLocalAssistant, AssistantShortcut } from './LocalAssistant';
import { Logo, ThemeToggle } from './UI';

const memberLinks = [
  { to: '/app', label: 'Accueil', icon: LayoutDashboard, end: true },
  { to: '/app/gagner', label: 'Vidéos', icon: Video, featured: true },
  { to: '/app/classement', label: 'Classement', icon: Trophy },
  { to: '/app/recompenses', label: 'Récompenses', icon: Gift },
  { to: '/app/historique', label: 'Historique', icon: History },
  { to: '/app/profil', label: 'Profil', icon: UserRound },
];

// Keep the most-used destinations comfortable on narrow phones. The complete
// navigation remains available from the clearly labelled Plus drawer.
const mobileQuickLinks = [
  { to: '/app', label: 'Accueil', icon: LayoutDashboard, end: true },
  { to: '/app/gagner', label: 'Vidéos', icon: Video, featured: true },
  { to: '/app/classement', label: 'Classement', icon: Trophy },
];

const secondaryLinks = [
  { to: '/app/portefeuille', label: 'Portefeuille', icon: WalletCards },
  { to: '/app/parrainage', label: 'Parrainage', icon: UserPlus },
  { to: '/app/assistance', label: 'Aide', icon: CircleHelp },
];

const pageTitles: Record<string, string> = {
  '/app': 'Accueil',
  '/app/gagner': 'Vidéos',
  '/app/classement': 'Classement',
  '/app/recompenses': 'Récompenses',
  '/app/portefeuille': 'Portefeuille',
  '/app/parrainage': 'Parrainage',
  '/app/historique': 'Historique',
  '/app/assistance': 'Aide',
  '/app/profil': 'Profil',
  '/app/parametres': 'Sécurité et paramètres',
};

function NavigationLinks({ onNavigate, collapsed = false, syntheticPreview = false }: { onNavigate?: () => void; collapsed?: boolean; syntheticPreview?: boolean }) {
  const location = useLocation();
  const secondaryActive = secondaryLinks.some(({ to }) => location.pathname === to || location.pathname.startsWith(`${to}/`));

  return (
    <nav aria-label="Navigation principale" className="side-nav">
      <span className="side-nav__group-label">{syntheticPreview ? 'TAKECASH · DÉMO' : 'ESPACE MEMBRE'}</span>
      {memberLinks.map(({ to, label, icon: Icon, end, featured }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          onClick={onNavigate}
          aria-label={collapsed ? label : undefined}
          title={collapsed ? label : undefined}
          className={({ isActive }) => `side-nav__link${isActive ? ' is-active' : ''}${featured ? ' side-nav__link--featured' : ''}`}
        >
          <Icon size={19} strokeWidth={1.8} aria-hidden="true" />
          <span>{label}</span>
          {featured && <span className="side-nav__featured-badge">À explorer</span>}
        </NavLink>
      ))}
      <details
        key={secondaryActive ? 'secondary-active' : 'primary-active'}
        className="side-nav__more"
        open={secondaryActive || collapsed || undefined}
      >
        <summary className={`side-nav__more-trigger${secondaryActive ? ' is-active' : ''}`} aria-label={collapsed ? (secondaryActive ? 'Autres rubriques, rubrique active' : 'Ouvrir les autres rubriques') : undefined} title={collapsed ? 'Autres rubriques' : undefined}>
          <Menu size={18} strokeWidth={1.8} aria-hidden="true" />
          <span>Autres rubriques</span>
          <ChevronDown className="side-nav__more-chevron" size={15} aria-hidden="true" />
        </summary>
        <div className="side-nav__more-list">
          {secondaryLinks.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              onClick={onNavigate}
              aria-label={collapsed ? label : undefined}
              title={collapsed ? label : undefined}
              className={({ isActive }) => `side-nav__link side-nav__link--secondary${isActive ? ' is-active' : ''}`}
            >
              <Icon size={17} strokeWidth={1.8} aria-hidden="true" />
              <span>{label}</span>
            </NavLink>
          ))}
        </div>
      </details>
    </nav>
  );
}

function AccountLinks({ onNavigate, syntheticPreview }: { onNavigate?: () => void; syntheticPreview: boolean }) {
  return (
    <div className="app-account-links">
      <Link to="/app/parametres" onClick={onNavigate}><ShieldCheck size={16} /> Sécurité et paramètres</Link>
      <Link to="/confidentialite" onClick={onNavigate}><ShieldCheck size={16} /> Confidentialité</Link>
      {!syntheticPreview && <Link to="/admin" onClick={onNavigate}><LayoutDashboard size={16} /> Console opérateur · aperçu</Link>}
    </div>
  );
}

export function AppShell() {
  const location = useLocation();
  const openAssistant = useLocalAssistant();
  const syntheticPreview = import.meta.env.VITE_SYNTHETIC_PREVIEW === 'true';
  const [menuOpen, setMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const mobileMenuRef = useRef<HTMLElement>(null);
  const pageTitle = pageTitles[location.pathname] ?? 'Espace membre';
  const isLeaderboardRoute = location.pathname === '/app/classement';
  const plusIsActive = !mobileQuickLinks.some(({ to, end }) => end ? location.pathname === to : location.pathname === to || location.pathname.startsWith(`${to}/`));

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const closeMenuOnDesktopResize = () => {
      if (window.innerWidth > 760) setMenuOpen(false);
    };
    window.addEventListener('resize', closeMenuOnDesktopResize);
    return () => window.removeEventListener('resize', closeMenuOnDesktopResize);
  }, []);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const previousActiveElement = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = mobileMenuRef.current;
    const focusableSelector = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const getFocusable = () => Array.from(dialog?.querySelectorAll<HTMLElement>(focusableSelector) ?? []);
    getFocusable()[0]?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        return;
      }
      if (event.key !== 'Tab') return;

      const focusable = getFocusable();
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) {
        event.preventDefault();
        dialog?.focus();
        return;
      }
      const focusIsOutsideDialog = !dialog?.contains(document.activeElement);
      if (event.shiftKey && (document.activeElement === first || focusIsOutsideDialog)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || focusIsOutsideDialog)) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (previousActiveElement?.isConnected) previousActiveElement.focus();
    };
  }, [menuOpen]);

  return (
    <div className={`app-shell${sidebarCollapsed ? ' app-shell--collapsed' : ''}${isLeaderboardRoute ? ' app-shell--leaderboard' : ''}`}>
      <aside className={`sidebar${sidebarCollapsed ? ' sidebar--collapsed' : ''}`} aria-label="Navigation TAKECASH">
        <div className="sidebar__brand-row">
          <Logo light compact={sidebarCollapsed} />
          <button
            type="button"
            className="sidebar-collapse-button icon-button"
            onClick={() => setSidebarCollapsed((current) => !current)}
            aria-label={sidebarCollapsed ? 'Déplier la barre latérale' : 'Replier la barre latérale'}
            title={sidebarCollapsed ? 'Déplier la navigation' : 'Replier la navigation'}
          >
            {sidebarCollapsed ? <ChevronRight size={17} /> : <ChevronLeft size={17} />}
          </button>
        </div>
        <div className="sidebar__environment"><span className="sidebar__environment-dot" /> {syntheticPreview ? 'Aperçu public · données fictives' : 'Aperçu pré-lancement'}</div>
        <NavigationLinks collapsed={sidebarCollapsed} syntheticPreview={syntheticPreview} />
        <div className="sidebar__spacer" />
        <div className="sidebar__integrity">
          <span className="sidebar__integrity-icon"><ShieldCheck size={17} /></span>
          {!sidebarCollapsed && <span><strong>Transparence d’abord</strong><small>Aucune offre ni aucun paiement actif.</small></span>}
        </div>
        {!syntheticPreview && <div className="sidebar__footer">
          <Link className="sidebar__footer-link" to="/admin" aria-label="Ouvrir l’aperçu de la console opérateur" title={sidebarCollapsed ? 'Console opérateur · aperçu' : undefined}>
            <LayoutDashboard size={17} />
            {!sidebarCollapsed && <><span>Console opérateur</span><small>APERÇU</small></>}
          </Link>
        </div>}
      </aside>

      <div className="app-main">
        <header className="app-topbar">
          <div className="app-topbar__mobile-brand">
            <Logo light compact />
            <small>VALIDÉ · SERVEUR</small>
          </div>
          <div className="app-topbar__context" aria-live="polite">
            <span className="app-topbar__context-label">TAKECASH</span>
            <span className="app-topbar__context-divider">/</span>
            <span>{pageTitle}</span>
          </div>
          <div className="app-topbar__actions">
            <span className="topbar-preview-label"><span /> {syntheticPreview ? 'APERÇU PUBLIC' : 'PRÉ-LANCEMENT'}</span>
            <AssistantShortcut label="Aide" />
            <ThemeToggle />
            <button
              className="mobile-menu-button icon-button"
              type="button"
              aria-label="Ouvrir la navigation"
              aria-haspopup="dialog"
              aria-expanded={menuOpen}
              aria-controls="mobile-menu-dialog"
              onClick={() => setMenuOpen(true)}
            >
              <Menu size={19} />
            </button>
            <Link className="topbar-profile-link mobile-profile-button" to="/app/profil" aria-label="Ouvrir le profil">
              <span className="topbar-profile-link__mark"><UserRound size={20} aria-hidden="true" /></span>
            </Link>
          </div>
        </header>

        <div className="mobile-menu-backdrop" hidden={!menuOpen} onClick={() => setMenuOpen(false)} role="presentation">
          <aside
            id="mobile-menu-dialog"
            ref={mobileMenuRef}
            className="mobile-menu"
            role="dialog"
            tabIndex={-1}
            aria-modal="true"
            aria-label="Menu principal TAKECASH"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mobile-menu__top">
              <Logo light compact />
              <button type="button" className="icon-button" onClick={() => setMenuOpen(false)} aria-label="Fermer le menu"><X size={18} /></button>
            </div>
            <div className="mobile-menu__tools">
              <button type="button" className="assistant-shortcut" onClick={() => { setMenuOpen(false); openAssistant(); }} aria-label="Ouvrir l’assistant local" aria-haspopup="dialog">
                <MessageCircle size={17} aria-hidden="true" /><span>Assistant local</span>
              </button>
              <ThemeToggle />
            </div>
            <NavigationLinks onNavigate={() => setMenuOpen(false)} syntheticPreview={syntheticPreview} />
            <AccountLinks onNavigate={() => setMenuOpen(false)} syntheticPreview={syntheticPreview} />
          </aside>
        </div>

        <main className="app-content" key={location.pathname}>
          <div className="route-transition"><Outlet /></div>
        </main>
        <footer className="app-footer">
          <span>{syntheticPreview ? 'TAKECASH · APERÇU PUBLIC SYNTHÉTIQUE' : 'TAKECASH · APERÇU DE PRÉ-LANCEMENT'}</span>
          <span>Les offres, revenus et paiements réels ne sont pas activés.</span>
          <Link to="/confidentialite">Confidentialité</Link>
        </footer>
      </div>

      <nav className="mobile-bottom-nav" aria-label="Navigation rapide">
        {mobileQuickLinks.map(({ to, label, icon: Icon, end, featured }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            aria-label={label}
            title={label}
            className={({ isActive }) => `mobile-bottom-nav__item${isActive ? ' is-active' : ''}${featured ? ' mobile-bottom-nav__item--featured' : ''}`}
          >
            <Icon size={21} aria-hidden="true" />
            <span>{label}</span>
          </NavLink>
        ))}
        <button
          type="button"
          className={`mobile-bottom-nav__item mobile-bottom-nav__more${plusIsActive || menuOpen ? ' is-active' : ''}`}
          aria-label="Ouvrir Plus"
          aria-haspopup="dialog"
          aria-expanded={menuOpen}
          aria-controls="mobile-menu-dialog"
          title="Plus"
          onClick={() => setMenuOpen((current) => !current)}
        >
          <Menu size={21} aria-hidden="true" />
          <span>Plus</span>
        </button>
      </nav>
    </div>
  );
}
