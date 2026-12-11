import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, CheckCircle2, CircleAlert, Clock3, KeyRound, LockKeyhole, LogOut, Mail, MonitorSmartphone, ShieldCheck, Trash2, UserRound } from 'lucide-react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { AppearancePreferencesPanel } from '../components/AppearancePreferencesPanel';
import { OrbitalScene } from '../components/OrbitalScene';
import { apiRequest } from '../lib/api';

type AccountUser = {
  id: string;
  email: string;
  pseudonym: string | null;
  role: 'member' | 'admin';
  createdAt: string;
  emailVerifiedAt: string | null;
  emailVerificationRequired: boolean;
};
type AccountSession = {
  id: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  current: boolean;
};
type MfaStatus = { enabled: boolean; availableRecoveryCodes: number; stepUpRequired: boolean };
type DeletionRequest = {
  id: string; status: 'pending' | 'in_review' | 'approved' | 'rejected' | 'completed' | 'withdrawn';
  submittedAt: string; updatedAt: string;
  events: Array<{ action: string; reason: string; createdAt: string }>;
};

function formatDate(value: string) {
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime())
    ? new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }).format(parsed)
    : '—';
}
function errorText(error: unknown) { return error instanceof Error ? error.message : 'La demande n’a pas abouti.'; }

export function AccountSettingsPage() {
  const location = useLocation();
  const settingsMode = location.pathname.endsWith('/parametres');
  const [user, setUser] = useState<AccountUser | null>(null);
  const [sessions, setSessions] = useState<AccountSession[]>([]);
  const [mfa, setMfa] = useState<MfaStatus | null>(null);
  const [deletionRequests, setDeletionRequests] = useState<DeletionRequest[]>([]);
  const [pseudonym, setPseudonym] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [emailChangePassword, setEmailChangePassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const refresh = useCallback(async () => {
    const sessionResult = await apiRequest<{ user: AccountUser | null }>('/auth/me');
    setUser(sessionResult.user);
    if (!sessionResult.user) return;
    setPseudonym(sessionResult.user.pseudonym ?? '');
    const [sessionList, adminMfa, privacyRequests] = await Promise.all([
      apiRequest<{ sessions: AccountSession[] }>('/auth/sessions'),
      sessionResult.user.role === 'admin'
        ? apiRequest<MfaStatus>('/auth/mfa/status')
        : Promise.resolve(null),
      apiRequest<{ requests: DeletionRequest[] }>('/privacy/deletion-requests'),
    ]);
    setSessions(sessionList.sessions);
    setMfa(adminMfa);
    setDeletionRequests(privacyRequests.requests);
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        await refresh();
      } catch (loadError) {
        if (active) setError(errorText(loadError));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [refresh]);

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await apiRequest<{ user: AccountUser }>('/auth/profile', {
        method: 'PATCH', body: JSON.stringify({ pseudonym: pseudonym.trim() || null }),
      });
      setUser(result.user);
      setPseudonym(result.user.pseudonym ?? '');
      setNotice('Ton pseudo a été mis à jour.');
    } catch (saveError) { setError(errorText(saveError)); }
    finally { setBusy(false); }
  }

  async function revokeOtherSessions() {
    if (!window.confirm('Fermer les autres sessions de ce compte ? La session actuelle restera ouverte.')) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await apiRequest<{ revokedCount: number }>('/auth/sessions/revoke-others', {
        method: 'POST', body: JSON.stringify({}),
      });
      await refresh();
      setNotice(`${result.revokedCount} autre(s) session(s) ont été fermées.`);
    } catch (revokeError) { setError(errorText(revokeError)); }
    finally { setBusy(false); }
  }

  async function requestVerification() {
    if (!user) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await apiRequest<{ message: string }>('/auth/email-verification/request', {
        method: 'POST', body: JSON.stringify({ email: user.email }),
      });
      setNotice(result.message);
    } catch (requestError) { setError(errorText(requestError)); }
    finally { setBusy(false); }
  }

  async function requestEmailChange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await apiRequest<{ message: string }>('/auth/email-change/request', {
        method: 'POST',
        body: JSON.stringify({ email: newEmail, currentPassword: emailChangePassword }),
      });
      setNewEmail('');
      setEmailChangePassword('');
      setNotice(result.message);
    } catch (changeError) { setError(errorText(changeError)); }
    finally { setBusy(false); }
  }

  async function requestPasswordRecovery() {
    if (!user) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await apiRequest<{ message: string }>('/auth/recovery/request', {
        method: 'POST', body: JSON.stringify({ email: user.email }),
      });
      setNotice(result.message);
    } catch (requestError) { setError(errorText(requestError)); }
    finally { setBusy(false); }
  }

  async function logout() {
    setBusy(true); setError('');
    try {
      await apiRequest('/auth/logout', { method: 'POST', body: JSON.stringify({}) });
      window.location.assign('/compte?mode=login');
    } catch (logoutError) { setError(errorText(logoutError)); }
    finally { setBusy(false); }
  }

  async function exportAccountData() {
    setBusy(true); setError(''); setNotice('');
    try {
      const data = await apiRequest<unknown>('/privacy/data-export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `takecash-account-export-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice('Export JSON créé pour ce compte uniquement. Conserve le fichier en lieu sûr.');
    } catch (exportError) { setError(errorText(exportError)); }
    finally { setBusy(false); }
  }

  async function requestAccountClosure() {
    if (!user || user.role !== 'member') return;
    if (!window.confirm('Envoyer une demande de clôture et d’examen des données ? Le compte ne sera pas fermé immédiatement. Les écritures de classement, de contestation et de comptabilité peuvent devoir être conservées.')) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await apiRequest<{ created: boolean; status: string }>('/privacy/deletion-requests', {
        method: 'POST', body: JSON.stringify({}),
      });
      await refresh();
      setNotice(result.created
        ? 'Demande enregistrée pour revue. Ton compte reste actif jusqu’à une décision; aucune donnée n’a été effacée.'
        : `Une demande est déjà en cours (${result.status}); aucun doublon n’a été créé.`);
    } catch (requestError) { setError(errorText(requestError)); }
    finally { setBusy(false); }
  }

  async function withdrawAccountClosure(request: DeletionRequest) {
    if (!window.confirm('Retirer cette demande avant la clôture du compte ?')) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await apiRequest('/privacy/deletion-requests/withdraw', {
        method: 'POST', body: JSON.stringify({ deletionRequestId: request.id }),
      });
      await refresh();
      setNotice('La demande a été retirée; le compte et ses données restent inchangés.');
    } catch (withdrawError) { setError(errorText(withdrawError)); }
    finally { setBusy(false); }
  }

  return (
    <div className="account-settings-page">
      <header className="account-settings__heading account-settings-orbit-hero">
        <OrbitalScene variant="profile" />
        <div className="account-settings-orbit-hero__copy"><span className="eyebrow">VOTRE ESPACE PERSONNEL · COMPTE ET PRÉFÉRENCES</span><h1>{settingsMode ? 'Sécurité et paramètres' : 'Profil du compte'}</h1><p>Gère les informations du compte et vérifie les sessions actives.</p></div>
        <span className="account-settings__badge"><ShieldCheck size={15} /> DONNÉES SERVEUR</span>
      </header>
      <nav className="account-settings__tabs" aria-label="Pages du compte et informations">
        <NavLink to="/app/profil" end className={({ isActive }) => isActive ? 'is-active' : ''}><UserRound size={16} /> Profil</NavLink>
        <NavLink to="/app/parametres" end className={({ isActive }) => isActive ? 'is-active' : ''}><ShieldCheck size={16} /> Sécurité</NavLink>
        <Link to="/confidentialite"><ShieldCheck size={16} /> Confidentialité</Link>
      </nav>
      {error && <div className="account-alert account-alert--error" role="alert"><CircleAlert size={16} />{error}</div>}
      {notice && <div className="account-alert account-alert--success" role="status" aria-live="polite"><CheckCircle2 size={16} />{notice}</div>}

      {loading && <div className="account-settings__state" role="status"><span className="account-spinner" aria-hidden="true" /> Chargement du compte…</div>}
      {!loading && !user && (
        <section className="account-settings__state account-settings__state--empty" aria-labelledby="account-required-title">
          <LockKeyhole size={25} /><h2 id="account-required-title">Connecte-toi pour gérer ton compte</h2>
          <p>Cette page affiche uniquement les informations de la session en cours.</p>
          <Link className="button button--dark" to="/compte?mode=login">Ouvrir la connexion <ArrowRight size={15} /></Link>
        </section>
      )}
      {!loading && user && !settingsMode && (
        <div className="account-settings__grid">
          <section className="settings-panel" aria-labelledby="profile-information-title">
            <div className="settings-panel__heading"><span><UserRound size={18} /></span><div><h2 id="profile-information-title">Informations personnelles</h2><p>Modifie ton pseudo ici; l’adresse suit une confirmation séparée.</p></div></div>
            <form className="account-settings-form" onSubmit={saveProfile}>
              <label className="field-label" htmlFor="profile-email">Adresse e-mail
                <input id="profile-email" type="email" value={user.email} readOnly aria-describedby="profile-email-help" />
                <small id="profile-email-help" className="field-help">Utilise la procédure de changement d’adresse vérifiée ci-dessous.</small>
              </label>
              <label className="field-label" htmlFor="profile-name">Pseudo
                <input id="profile-name" type="text" autoComplete="nickname" maxLength={40} value={pseudonym} onChange={(event) => setPseudonym(event.target.value)} placeholder="Pseudo facultatif" />
                <small className="field-help">40 caractères maximum. Ce nom peut apparaître dans le classement.</small>
              </label>
              <button className="button button--dark" type="submit" disabled={busy}><CheckCircle2 size={15} /> Enregistrer les changements</button>
            </form>
            <div className="settings-account-meta"><span>Compte créé</span><strong>{formatDate(user.createdAt)}</strong></div>
          </section>
          <section className="settings-panel settings-panel--status" aria-labelledby="email-state-title">
            <div className="settings-panel__heading"><span><Mail size={18} /></span><div><h2 id="email-state-title">Adresse e-mail</h2><p>Utilisée pour la connexion et la récupération sécurisée.</p></div></div>
            <div className="settings-state-row"><span className={user.emailVerifiedAt ? 'settings-state-dot is-verified' : 'settings-state-dot'} aria-hidden="true" /><span>{user.emailVerifiedAt ? 'Adresse vérifiée' : user.emailVerificationRequired ? 'Vérification en attente' : 'Adresse non vérifiée · compte existant'}</span></div>
            {user.emailVerifiedAt ? <small className="field-help">Confirmée le {formatDate(user.emailVerifiedAt)}.</small>
              : <><small className="field-help">{user.emailVerificationRequired ? 'La connexion reste bloquée jusqu’à confirmation.' : 'La vérification obligatoire est réservée aux nouveaux comptes.'}</small><button className="button button--light" type="button" onClick={() => void requestVerification()} disabled={busy}><Mail size={15} /> {user.emailVerificationRequired ? 'Renvoyer le lien de vérification' : 'Demander un lien de vérification'}</button></>}
            <form className="account-settings-form account-email-change-form" onSubmit={requestEmailChange}>
              <p className="settings-panel__copy">La nouvelle adresse ne remplacera celle-ci qu’après validation du lien envoyé à la nouvelle boîte. L’adresse active reste inchangée tant que la confirmation n’a pas abouti.</p>
              <label className="field-label" htmlFor="profile-new-email">Nouvelle adresse e-mail
                <input id="profile-new-email" type="email" autoComplete="email" inputMode="email" maxLength={254} required value={newEmail} onChange={(event) => setNewEmail(event.target.value)} placeholder="nouvelle-adresse@exemple.fr" />
              </label>
              <label className="field-label" htmlFor="profile-email-password">Mot de passe actuel
                <input id="profile-email-password" type="password" autoComplete="current-password" maxLength={128} required value={emailChangePassword} onChange={(event) => setEmailChangePassword(event.target.value)} />
              </label>
              {user.role === 'admin' && mfa?.stepUpRequired && <div className="account-notice account-notice--info"><ShieldCheck size={16} /><span>Une confirmation MFA récente est nécessaire. <Link to="/admin/securise">Confirmer dans la console sécurisée</Link>.</span></div>}
              <button className="button button--light" type="submit" disabled={busy || (user.role === 'admin' && Boolean(mfa?.stepUpRequired))}><Mail size={15} /> Demander le lien de confirmation</button>
            </form>
          </section>
        </div>
      )}

      {!loading && user && settingsMode && (
        <div className="account-settings__stack">
          <AppearancePreferencesPanel compact />

          <section className="settings-panel" aria-labelledby="session-list-title">
            <div className="settings-panel__heading"><span><MonitorSmartphone size={18} /></span><div><h2 id="session-list-title">Sessions actives</h2><p>Les jetons complets ne sont jamais renvoyés au navigateur.</p></div></div>
            {sessions.length === 0 ? <div className="settings-empty"><Clock3 size={18} />Aucune session active n’a été trouvée.</div> : <ul className="session-list">
              {sessions.map((item) => <li key={item.id} className="session-list__item"><span className="session-list__icon"><MonitorSmartphone size={17} /></span><span className="session-list__content"><strong>{item.current ? 'Session actuelle' : 'Autre session'}</strong><small>Dernière activité : {formatDate(item.lastSeenAt)}</small><small>Expire le {formatDate(item.expiresAt)}</small></span><span className={item.current ? 'session-list__state is-current' : 'session-list__state'}>{item.current ? 'En cours' : 'Active'}</span></li>)}
            </ul>}
            <button className="button button--light" type="button" onClick={() => void revokeOtherSessions()} disabled={busy || sessions.filter((item) => !item.current).length === 0}><Trash2 size={15} /> Fermer les autres sessions</button>
          </section>

          <section className="settings-panel" aria-labelledby="password-security-title">
            <div className="settings-panel__heading"><span><KeyRound size={18} /></span><div><h2 id="password-security-title">Mot de passe</h2><p>Les mots de passe sont dérivés et salés. Ils ne sont jamais stockés en clair.</p></div></div>
            <p className="settings-panel__copy">Un lien de réinitialisation à usage unique peut être demandé. Les sessions actives seront fermées après la modification.</p>
            <button className="button button--light" type="button" onClick={() => void requestPasswordRecovery()} disabled={busy}><Mail size={15} /> Demander un lien de réinitialisation</button>
          </section>

          <section className="settings-panel" aria-labelledby="data-rights-title">
            <div className="settings-panel__heading"><span><ShieldCheck size={18} /></span><div><h2 id="data-rights-title">Données personnelles et demandes</h2><p>Export de ton compte, état d’une demande et procédure de clôture examinée.</p></div></div>
            <p className="settings-panel__copy">L’export JSON est limité aux données rattachées à ta session; il exclut les mots de passe, jetons, empreintes de session et données des autres membres. Les catégories de données et les durées de conservation doivent être publiées et validées par l’organisation responsable avant la mise en production.</p>
            <button className="button button--light" type="button" onClick={() => void exportAccountData()} disabled={busy}><ArrowRight size={15} /> Télécharger mon export JSON</button>
            {user.role === 'member' && <div className="account-data-requests">
              <h3>Demande de clôture / examen de l’effacement</h3>
              <p>La demande est d’abord revue par un administrateur. La clôture révoque l’accès et masque le pseudo public; les rangs, contestations, récompenses, écritures d’audit et enregistrements comptables ne sont pas supprimés automatiquement. Une durée de conservation doit être déterminée selon les obligations applicables.</p>
              {deletionRequests.length > 0 && <ul className="account-data-requests__list">{deletionRequests.map((request) => <li key={request.id}>
                <div><strong>{request.status === 'pending' ? 'En attente' : request.status === 'in_review' ? 'En cours de revue' : request.status === 'approved' ? 'Clôture approuvée · en attente d’exécution' : request.status === 'rejected' ? 'Refusée' : request.status === 'withdrawn' ? 'Retirée' : 'Clôture enregistrée'}</strong><small>Envoyée le {formatDate(request.submittedAt)} · mise à jour le {formatDate(request.updatedAt)}</small>
                  {request.events.slice(-2).map((event, index) => <small key={`${event.action}-${index}`}>{formatDate(event.createdAt)} · {event.reason}</small>)}</div>
                {(request.status === 'pending' || request.status === 'in_review') && <button className="button button--light" type="button" onClick={() => void withdrawAccountClosure(request)} disabled={busy}>Retirer</button>}
              </li>)}</ul>}
              {!deletionRequests.some((request) => request.status === 'pending' || request.status === 'in_review' || request.status === 'approved') && <button className="button button--danger" type="button" onClick={() => void requestAccountClosure()} disabled={busy}>Demander la clôture et l’examen de mes données</button>}
            </div>}
            {user.role === 'admin' && <p className="settings-panel__copy">La clôture d’un compte administrateur nécessite une procédure séparée de gouvernance; cette interface ne désactive pas un administrateur.</p>}
          </section>

          {user.role === 'admin' && mfa && (
            <section className="settings-panel settings-panel--admin" aria-labelledby="mfa-status-title">
              <div className="settings-panel__heading"><span><ShieldCheck size={18} /></span><div><h2 id="mfa-status-title">Authentification multifacteur</h2><p>Une application d’authentification est requise pour l’administration.</p></div></div>
              <div className="settings-state-row"><span className="settings-state-dot is-verified" aria-hidden="true" /><span>MFA activée · {mfa.availableRecoveryCodes} code(s) de secours restants</span></div>
              <p className="settings-panel__copy">Les actions administratives sensibles demandent une nouvelle confirmation MFA récente. La désactivation directe n’est pas proposée.</p>
              <Link className="button button--light" to="/admin/securise">Ouvrir la console sécurisée <ArrowRight size={15} /></Link>
            </section>
          )}

          <section className="settings-danger-zone" aria-labelledby="logout-title">
            <div><h2 id="logout-title">Terminer cette session</h2><p>Le cookie sécurisé sera supprimé et la session serveur révoquée.</p></div>
            <button className="button button--danger" type="button" onClick={() => void logout()} disabled={busy}><LogOut size={15} /> Se déconnecter</button>
          </section>
        </div>
      )}
    </div>
  );
}
