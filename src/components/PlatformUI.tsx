import type { CSSProperties, ReactNode } from 'react';

export function SignalTag({
  children,
  tone = 'neutral',
  dot = false,
}: {
  children: ReactNode;
  tone?: 'neutral' | 'positive' | 'warning' | 'danger' | 'gold';
  dot?: boolean;
}) {
  return (
    <span className={`signal-tag signal-tag--${tone}`}>
      {dot && <span className="signal-tag__dot" aria-hidden="true" />}
      {children}
    </span>
  );
}

export function StatTile({
  label,
  value,
  detail,
  icon,
  tone = 'default',
}: {
  label: string;
  value: ReactNode;
  detail?: ReactNode;
  icon: ReactNode;
  tone?: 'default' | 'green' | 'gold' | 'quiet';
}) {
  return (
    <article className={`stat-tile stat-tile--${tone}`}>
      <div className="stat-tile__top">
        <span className="stat-tile__icon" aria-hidden="true">{icon}</span>
        <span className="stat-tile__label">{label}</span>
      </div>
      <div className="stat-tile__value">{value}</div>
      {detail && <p className="stat-tile__detail">{detail}</p>}
    </article>
  );
}

export function ProgressRing({
  value,
  max,
  label,
  valueLabel,
  emptyLabel,
}: {
  value: number | null;
  max: number;
  label: string;
  valueLabel: string;
  emptyLabel: string;
}) {
  const hasValue = value !== null && Number.isFinite(value) && Number.isFinite(max) && max > 0;
  const safeValue = hasValue ? Math.max(0, Math.min(value, max)) : 0;
  const percentage = hasValue ? safeValue / max * 100 : 0;
  const style = { '--ring-value': `${percentage}%` } as CSSProperties;

  return (
    <div
      className={`progress-ring${hasValue ? '' : ' is-idle'}`}
      role={hasValue ? 'progressbar' : 'img'}
      aria-label={hasValue ? label : `${label} : ${emptyLabel}`}
      aria-valuemin={hasValue ? 0 : undefined}
      aria-valuemax={hasValue ? max : undefined}
      aria-valuenow={hasValue ? safeValue : undefined}
      aria-valuetext={hasValue ? `${valueLabel} de l’objectif` : undefined}
      style={style}
    >
      <span className="progress-ring__track" aria-hidden="true" />
      <span className="progress-ring__copy" aria-hidden="true">
        <strong>{hasValue ? valueLabel : emptyLabel}</strong>
        <span>{hasValue ? 'atteint' : 'état'}</span>
      </span>
    </div>
  );
}

export function ProgressTrack({
  value,
  max,
  label,
  valueLabel,
  tone = 'green',
}: {
  value: number | null;
  max: number;
  label: string;
  valueLabel?: string;
  tone?: 'green' | 'gold';
}) {
  const hasValue = value !== null && Number.isFinite(value) && Number.isFinite(max) && max > 0;
  const safeValue = hasValue ? Math.max(0, Math.min(value, max)) : 0;
  const percentage = hasValue ? safeValue / max * 100 : 0;
  const formattedPercentage = `${Math.round(percentage)} %`;

  return (
    <div className={`progress-track${hasValue ? '' : ' is-idle'} progress-track--${tone}`}>
      <div className="progress-track__labels">
        <span>{label}</span>
        <strong>{valueLabel ?? (hasValue ? formattedPercentage : 'En attente')}</strong>
      </div>
      <div
        className="progress-track__rail"
        role={hasValue ? 'progressbar' : undefined}
        aria-label={hasValue ? label : undefined}
        aria-valuemin={hasValue ? 0 : undefined}
        aria-valuemax={hasValue ? max : undefined}
        aria-valuenow={hasValue ? safeValue : undefined}
        aria-valuetext={hasValue ? `${formattedPercentage} de l’objectif` : undefined}
      >
        <span style={{ width: `${percentage}%` }} />
      </div>
    </div>
  );
}

export function SurfaceHeading({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow?: ReactNode;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="surface-heading">
      <div>
        {eyebrow && <span className="surface-heading__eyebrow">{eyebrow}</span>}
        <h2>{title}</h2>
        {description && <p>{description}</p>}
      </div>
      {action && <div className="surface-heading__action">{action}</div>}
    </div>
  );
}

export function EmptyPanel({
  icon,
  title,
  children,
  action,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty-panel" role="status">
      <span className="empty-panel__icon" aria-hidden="true">{icon}</span>
      <div className="empty-panel__copy">
        <strong>{title}</strong>
        <p>{children}</p>
        {action && <div className="empty-panel__action">{action}</div>}
      </div>
    </div>
  );
}
