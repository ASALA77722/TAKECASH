import type { ReactNode } from 'react';
import { ArrowDownRight, ArrowUpRight, CircleDollarSign, Moon, Sun } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTheme } from './ThemeProvider';

type LogoProps = { light?: boolean; compact?: boolean };
export function Logo({ light = false, compact = false }: LogoProps) {
  return (
    <Link to="/" className={`brand-lockup${light ? ' brand-lockup--light' : ''}${compact ? ' brand-lockup--compact' : ''}`} aria-label="TAKECASH, accueil">
      <span className="brand-mark" aria-hidden="true"><CircleDollarSign size={22} strokeWidth={2.3} /></span>
      <span className="brand-word">TAKE<span>CASH</span></span>
    </Link>
  );
}

export function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  const next = theme === 'light' ? 'sombre' : 'clair';
  return (
    <button className="icon-button theme-toggle" type="button" onClick={toggleTheme} aria-label={`Passer au thème ${next}`} title={`Thème ${next}`}>
      {theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}
    </button>
  );
}

export function Eyebrow({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`eyebrow ${className}`}>{children}</div>;
}

export function PageTitle({ eyebrow, title, description, action }: { eyebrow: ReactNode; title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="page-title-row">
      <div className="page-title-copy">
        <Eyebrow>{eyebrow}</Eyebrow>
        <h1 className="page-title">{title}</h1>
        {description && <p className="page-description">{description}</p>}
      </div>
      {action && <div className="page-title-action">{action}</div>}
    </div>
  );
}

export function StatusPill({ children, tone = 'muted', dot = false }: { children: ReactNode; tone?: 'muted' | 'green' | 'amber' | 'coral'; dot?: boolean }) {
  return <span className={`status-pill status-pill--${tone}`}>{dot && <span className="status-pill__dot" aria-hidden="true" />}{children}</span>;
}

export function PreviewNotice({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`preview-notice${compact ? ' preview-notice--compact' : ''}`} role="note">
      <span className="preview-notice__symbol" aria-hidden="true">i</span>
      <p><strong>Aperçu du produit.</strong> Aucun compte, fournisseur, gain ni paiement réel n’est actif. Les montants à zéro sont des valeurs vides, pas des opérations.</p>
    </div>
  );
}

export function EmptyState({ icon, title, children, action }: { icon: ReactNode; title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty-state">
      <div className="empty-state__icon">{icon}</div>
      <h3>{title}</h3>
      <p>{children}</p>
      {action && <div className="empty-state__action">{action}</div>}
    </div>
  );
}

export function MetricCard({ label, value, detail, icon, tone = 'plain' }: { label: string; value: string; detail: string; icon: ReactNode; tone?: 'plain' | 'lime' | 'coral' }) {
  return (
    <article className={`metric-card metric-card--${tone}`}>
      <div className="metric-card__top"><span className="metric-card__icon">{icon}</span><span className="metric-card__label">{label}</span></div>
      <div className="metric-card__value">{value}</div>
      <p>{detail}</p>
    </article>
  );
}

export function MoneyValue({ value, size = 'normal', change }: { value: string; size?: 'normal' | 'large'; change?: 'up' | 'down' }) {
  return <span className={`money-value money-value--${size}`}>{change === 'up' ? <ArrowUpRight size={18} /> : change === 'down' ? <ArrowDownRight size={18} /> : null}{value}</span>;
}

export function SectionHeading({ kicker, title, description, action, id }: { kicker?: string; title: string; description?: string; action?: ReactNode; id?: string }) {
  return (
    <div className="section-heading">
      <div>{kicker && <Eyebrow>{kicker}</Eyebrow>}<h2 id={id}>{title}</h2>{description && <p>{description}</p>}</div>
      {action && <div>{action}</div>}
    </div>
  );
}
