import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, CircleAlert, KeyRound, LockKeyhole, Mail, ShieldCheck } from 'lucide-react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { AssistantShortcut } from '../components/LocalAssistant';
import { Logo, ThemeToggle } from '../components/UI';
import { ApiError, apiRequest } from '../lib/api';

type AccountMode = 'login' | 'register' | 'recovery' | 'verify' | 'reset' | 'verify-change';
type AuthUser = { id: string; email: string; role: 'member' | 'admin'; pseudonym: string | null; emailVerifiedAt?: string | null };
type RegistrationChallenge = { challenge: string; minimumDwellMs: number; expiresAt: string };

function messageFor(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

function modeFromSearch(mode: string | null): AccountMode {
  return mode === 'register' || mode === 'recovery' ? mode : 'login';
}

export function AccountPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const pathname = location.pathname;
  const fragmentParams = new URLSearchParams(location.hash.replace(/^#/, ''));
  const token = searchParams.get('token') ?? fragmentParams.get('token') ?? '';
  const pathMode: AccountMode = pathname.endsWith('/changer-email') ? 'verify-change'
    : pathname.endsWith('/verifier-email') ? 'verify'
      : pathname.endsWith('/recuperation') && (token || searchParams.get('mode') === 'reset') ? 'reset'
        : pathname.endsWith('/recuperation') ? 'recovery' : modeFromSearch(searchParams.get('mode'));
  const [mode, setMode] = useState<AccountMode>(pathMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [pseudonym, setPseudonym] = useState('');
  const [registrationChallenge, setRegistrationChallenge] = useState<RegistrationChallenge | null>(null);
  const [honeypot, setHoneypot] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [verificationLinkInvalid, setVerificationLinkInvalid] = useState(false);
  const [flowComplete, setFlowComplete] = useState<'email_verified' | 'password_updated' | 'email_changed' | null>(null);
  const [challengeLoading, setChallengeLoading] = useState(false);
  const registrationChallengeRequested = useRef(false);
  const preserveNoticeOnPathChange = useRef(false);
  const passwordInput = useRef<HTMLInputElement>(null);

  function clearActionLink() {
    navigate({
      pathname,
      search: pathname.endsWith('/recuperation') ? '?mode=reset' : '',
      hash: '',
    }, { replace: true });
  }

  function switchMode(nextMode: AccountMode) {
    if (nextMode === 'register') registrationChallengeRequested.current = false;
    setMode(nextMode);
    setError('');
    setNotice('');
    setFlowComplete(null);
    setVerificationLinkInvalid(false);
    setPassword('');
    setPasswordConfirm('');
    setRegistrationChallenge(null);
    if (nextMode === 'login' || nextMode === 'register' || nextMode === 'recovery') {
      setSearchParams(nextMode === 'login' ? {} : { mode: nextMode }, { replace: true });
    }
  }

  async function issueRegistrationChallenge() {
    registrationChallengeRequested.current = true;
    setChallengeLoading(true);
    setError('');
    try {
      const result = await apiRequest<RegistrationChallenge>('/auth/registration/challenge', {
        method: 'POST', body: JSON.stringify({}),
      });
      setRegistrationChallenge(result);
    } catch (challengeError) {
      setRegistrationChallenge(null);
      const registrationUnavailable = challengeError instanceof ApiError
        && ['registration_disabled', 'email_delivery_unconfigured'].includes(challengeError.code ?? '');
      setError(registrationUnavailable ? '' : messageFor(challengeError, 'Les inscriptions ne sont pas disponibles pour le moment.'));
    } finally {
      setChallengeLoading(false);
    }
  }

  useEffect(() => {
    if (mode !== 'register' || registrationChallenge || challengeLoading || registrationChallengeRequested.current) return;
    void issueRegistrationChallenge();
    // Challenge requests are intentionally tied to mode entry and explicit retries.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, registrationChallenge, challengeLoading]);

  useEffect(() => {
    setMode(pathMode);
    setError('');
    if (preserveNoticeOnPathChange.current) preserveNoticeOnPathChange.current = false;
    else setNotice('');
    setVerificationLinkInvalid(false);
    setFlowComplete(null);
  }, [pathMode]);

  async function resendVerificationLink() {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Saisis une adresse e-mail valide pour demander un nouveau lien.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest<{ message: string }>('/auth/email-verification/request', {
        method: 'POST', body: JSON.stringify({ email: email.trim() }),
      });
      setNotice(result.message);
      clearActionLink();
    } catch (requestError) {
      setError(messageFor(requestError, 'La demande n’a pas pu aboutir. Réessaie.'));
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setNotice('');
    if (mode === 'reset' && password !== passwordConfirm) {
      setError('Les deux mots de passe ne sont pas identiques.');
      passwordInput.current?.focus();
      return;
    }
    setBusy(true);
    try {
      if (mode === 'login') {
        const result = await apiRequest<{ user?: AuthUser; mfaRequired?: boolean; mfaEnrollmentRequired?: boolean }>('/auth/login', {
          method: 'POST', body: JSON.stringify({ email, password }),
        });
        setPassword('');
        if (result.mfaRequired || result.mfaEnrollmentRequired || result.user?.role === 'admin') {
          navigate('/admin/securise');
          return;
        }
        navigate('/app');
        return;
      }
      if (mode === 'register') {
        if (!registrationChallenge) {
          setError('Le formulaire sécurisé doit être rechargé avant l’inscription.');
          return;
        }
        const result = await apiRequest<{ message: string }>('/auth/register', {
          method: 'POST',
          body: JSON.stringify({
            email, password, pseudonym, challenge: registrationChallenge.challenge,
            companyWebsite: honeypot,
          }),
        });
        setPassword('');
        setRegistrationChallenge(null);
        preserveNoticeOnPathChange.current = true;
        setMode('login');
        setSearchParams({}, { replace: true });
        setNotice(result.message);
        return;
      }
      if (mode === 'recovery') {
        const result = await apiRequest<{ message: string }>('/auth/recovery/request', {
          method: 'POST', body: JSON.stringify({ email }),
        });
        setNotice(result.message);
        return;
      }
      if (mode === 'verify') {
        await apiRequest<{ message: string }>('/auth/verify-email', {
          method: 'POST', body: JSON.stringify({ token }),
        });
        setFlowComplete('email_verified');
        clearActionLink();
        return;
      }
      if (mode === 'verify-change') {
        await apiRequest<{ message: string }>('/auth/verify-email-change', {
          method: 'POST', body: JSON.stringify({ token }),
        });
        setFlowComplete('email_changed');
        clearActionLink();
        return;
      }
      await apiRequest<{ message: string }>('/auth/recovery/complete', {
        method: 'POST', body: JSON.stringify({ token, password }),
      });
      clearActionLink();
      setPassword('');
      setPasswordConfirm('');
      setFlowComplete('password_updated');
    } catch (submitError) {
      setError(messageFor(submitError, 'La demande n’a pas pu aboutir. Réessaie.'));
      if (mode === 'verify' && submitError instanceof ApiError && submitError.code === 'email_verification_invalid') {
        setVerificationLinkInvalid(true);
      }
      if (mode === 'register' && registrationChallenge) {
        registrationChallengeRequested.current = false;
        setRegistrationChallenge(null);
      }
    } finally {
      setBusy(false);
    }
  }

  const title = flowComplete === 'email_verified' ? 'Adresse confirmée.'
    : flowComplete === 'password_updated' ? 'Mot de passe modifié.'
      : flowComplete === 'email_changed' ? 'Nouvelle adresse confirmée.'
        : mode === 'login' ? 'Content de te revoir.'
          : mode === 'register' ? 'Créer mon compte.'
            : mode === 'recovery' ? 'Retrouver mon accès.'
              : mode === 'verify' && (!token || verificationLinkInvalid) ? 'Lien de confirmation à renouveler.'
                : mode === 'verify' ? 'Confirmer mon e-mail.'
                  : mode === 'verify-change' ? 'Confirmer la nouvelle adresse.'
                  : 'Choisir un nouveau mot de passe.';
  const intro = flowComplete === 'email_verified' ? 'Ton adresse e-mail est maintenant confirmée. Tu peux te connecter.'
    : flowComplete === 'password_updated' ? 'Ton mot de passe a été remplacé et les sessions précédentes ont été fermées.'
      : flowComplete === 'email_changed' ? 'La nouvelle adresse est active et a été vérifiée. Les autres paramètres du compte sont préservés.'
        : mode === 'login' ? 'Connecte-toi pour retrouver ton espace TAKECASH.'
          : mode === 'register' ? 'Un e-mail de confirmation sera nécessaire avant toute connexion.'
            : mode === 'recovery' ? 'La réponse ne révèle jamais si un compte existe. La disponibilité du courrier est indiquée après la demande.'
              : mode === 'verify' && (!token || verificationLinkInvalid) ? 'Ce lien est absent, expiré ou déjà utilisé. Demande un nouveau lien avec l’adresse associée au compte.'
                : mode === 'verify' ? 'Vérifie le lien reçu par e-mail avant de continuer.'
                  : mode === 'verify-change' ? 'Le lien confirme la nouvelle adresse; l’adresse actuelle reste utilisée avant validation.'
                  : 'Ce lien temporaire ne peut être utilisé qu’une seule fois.';

  return (
    <main className="account-page">
      <header className="account-header">
        <Logo />
        <div className="account-header__actions"><AssistantShortcut label="Aide" /><ThemeToggle /><Link className="account-back-link" to="/"><ArrowLeft size={15} /> Accueil</Link></div>
      </header>
      <div className="account-layout">
        <section className="account-story" aria-labelledby="account-story-title">
          <div className="account-story__mark"><ShieldCheck size={22} /></div>
          <p className="eyebrow">SÉCURITÉ ET TRANSPARENCE</p>
          <h1 id="account-story-title">Ton compte,<br /><em>tes choix.</em></h1>
          <p>Les données de compte sont protégées par des mots de passe hachés, des sessions limitées et des contrôles côté serveur. Aucun paiement réel n’est activé.</p>
          <div className="account-story__notes">
            <span><LockKeyhole size={15} /> Connexion sécurisée</span>
            <span><Mail size={15} /> E-mail vérifié avant connexion</span>
            <span><KeyRound size={15} /> MFA obligatoire pour l’administration</span>
          </div>
          <div className="account-story__disclaimer">Aucune offre ni activité rémunérée n’est activée dans cet aperçu.</div>
        </section>

        <section className="account-card" aria-labelledby="account-title">
          <div className="account-card__top"><span className="account-card__icon"><LockKeyhole size={17} /></span><span className="account-card__tag">ESPACE COMPTE</span><span className="account-card__secure"><ShieldCheck size={13} /> Session protégée</span></div>
          <h2 id="account-title">{title}</h2>
          <p className="account-card__intro">{intro}</p>
          {['login', 'register'].includes(mode) && (
            <div className="account-tabs" role="group" aria-label="Choisir une action de compte">
              <button type="button" className={mode === 'login' ? 'is-active' : ''} aria-pressed={mode === 'login'} onClick={() => switchMode('login')}>Connexion</button>
              <button type="button" className={mode === 'register' ? 'is-active' : ''} aria-pressed={mode === 'register'} onClick={() => switchMode('register')}>Créer un compte</button>
            </div>
          )}

          {flowComplete ? (
            <div className="account-flow-complete" role="status" aria-live="polite">
              <CheckCircle2 size={25} aria-hidden="true" />
              <p>{intro}</p>
              <Link className="button button--dark" to="/compte?mode=login">Retour à la connexion <ArrowRight size={15} /></Link>
            </div>
          ) : <form className="account-form" onSubmit={submit} noValidate={false}>
            {['login', 'register', 'recovery'].includes(mode) && (
              <label className="field-label" htmlFor="account-email">
                Adresse e-mail
                <span className="field-input-wrap"><Mail size={17} aria-hidden="true" /><input id="account-email" name="email" type="email" autoComplete="email" inputMode="email" maxLength={254} required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="toi@exemple.fr" /></span>
              </label>
            )}
            {mode === 'register' && (
              <label className="field-label" htmlFor="account-pseudonym">
                Pseudo <span className="field-label__optional">facultatif</span>
                <input id="account-pseudonym" name="pseudonym" type="text" autoComplete="nickname" maxLength={40} value={pseudonym} onChange={(event) => setPseudonym(event.target.value)} placeholder="Comment t’appeler ?" />
              </label>
            )}
            {['login', 'register', 'reset'].includes(mode) && (
              <label className="field-label" htmlFor="account-password">
                {mode === 'login' ? 'Mot de passe' : 'Nouveau mot de passe'}
                <span className="field-input-wrap"><KeyRound size={17} aria-hidden="true" /><input ref={passwordInput} id="account-password" name="password" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} minLength={mode === 'login' ? 1 : 14} maxLength={128} required value={password} onChange={(event) => setPassword(event.target.value)} /></span>
                {mode !== 'login' && <small className="field-help">14 caractères minimum. Évite les mots de passe courants et les informations personnelles.</small>}
              </label>
            )}
            {mode === 'reset' && (
              <label className="field-label" htmlFor="account-password-confirm">
                Confirmer le mot de passe
                <span className="field-input-wrap"><KeyRound size={17} aria-hidden="true" /><input id="account-password-confirm" name="passwordConfirm" type="password" autoComplete="new-password" minLength={14} maxLength={128} required value={passwordConfirm} onChange={(event) => setPasswordConfirm(event.target.value)} /></span>
              </label>
            )}
            {mode === 'register' && (
              <div className="account-honeypot" aria-hidden="true">
                <label htmlFor="company-website">Laisser ce champ vide</label>
                <input id="company-website" name="companyWebsite" autoComplete="off" tabIndex={-1} value={honeypot} onChange={(event) => setHoneypot(event.target.value)} />
              </div>
            )}

            {['verify', 'verify-change'].includes(mode) && <div className="account-notice account-notice--info"><Mail size={17} /><span>Le lien ne peut être utilisé qu’une fois. Les aperçus automatiques des e-mails ne valident pas ton compte.</span></div>}
            {mode === 'verify' && (!token || verificationLinkInvalid) && (
              <div className="account-verification-resend">
                <label className="field-label" htmlFor="verification-resend-email">Adresse e-mail associée au compte
                  <span className="field-input-wrap"><Mail size={17} aria-hidden="true" /><input id="verification-resend-email" type="email" autoComplete="email" inputMode="email" maxLength={254} required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="toi@exemple.fr" /></span>
                </label>
                <button className="button button--light" type="button" onClick={() => void resendVerificationLink()} disabled={busy}><Mail size={15} /> Demander un nouveau lien</button>
              </div>
            )}
            {mode === 'register' && (
              <div className="account-challenge" aria-live="polite">
                {challengeLoading ? <><span className="account-spinner" aria-hidden="true" /> Préparation du formulaire sécurisé…</>
                  : registrationChallenge ? <><ShieldCheck size={15} /> Protection du formulaire activée · valide 10 min</>
                    : <><CircleAlert size={15} /> Inscription indisponible dans cet aperçu. Aucun compte ni e-mail ne sera créé.
                      <button type="button" className="text-button" onClick={() => void issueRegistrationChallenge()}>Réessayer</button></>}
              </div>
            )}
            {error && <div className="account-alert account-alert--error" role="alert"><CircleAlert size={16} /><span>{error}</span></div>}
            {notice && <div className="account-alert account-alert--success" role="status" aria-live="polite"><CheckCircle2 size={16} /><span>{notice}</span></div>}

            <button className="button button--dark account-submit" type="submit" disabled={busy || challengeLoading || (mode === 'register' && !registrationChallenge) || (['verify', 'verify-change'].includes(mode) && !token)}>
              {busy ? <><span className="account-spinner account-spinner--button" aria-hidden="true" /> Traitement…</>
                : mode === 'login' ? <>Se connecter <ArrowRight size={16} /></>
                  : mode === 'register' ? <>Créer mon compte <ArrowRight size={16} /></>
                    : mode === 'recovery' ? <>Envoyer le lien sécurisé <ArrowRight size={16} /></>
                      : mode === 'verify' ? <>Vérifier mon adresse <ShieldCheck size={16} /></>
                        : mode === 'verify-change' ? <>Confirmer la nouvelle adresse <ShieldCheck size={16} /></>
                          : <>Modifier le mot de passe <KeyRound size={16} /></>
              }</button>
            {mode === 'login' && <button className="account-secondary-action" type="button" onClick={() => switchMode('recovery')}>Mot de passe oublié ?</button>}
            {mode === 'recovery' && <button className="account-secondary-action" type="button" onClick={() => switchMode('login')}>Retour à la connexion</button>}
            {mode === 'verify' && <Link className="account-secondary-action account-secondary-action--link" to="/compte?mode=login">Retour à la connexion</Link>}
            {mode === 'verify-change' && <Link className="account-secondary-action account-secondary-action--link" to="/app/profil">Gérer l’adresse e-mail depuis le profil</Link>}
            {mode === 'verify-change' && <Link className="account-secondary-action account-secondary-action--link" to="/compte?mode=login">Retour à la connexion</Link>}
            {mode === 'reset' && <button className="account-secondary-action" type="button" onClick={() => navigate('/compte?mode=recovery', { replace: true })}>Demander un nouveau lien de récupération</button>}
            {mode === 'reset' && !token && <p className="field-help">Le lien de récupération est manquant. Demande un nouveau lien.</p>}
            {mode === 'verify-change' && !token && <p className="field-help">Le lien de confirmation est manquant. Demande un nouveau changement d’adresse depuis ton profil.</p>}
          </form>}
          <div className="account-card__foot"><ShieldCheck size={14} /><span>Les secrets et mots de passe ne sont jamais affichés dans les journaux.</span></div>
        </section>
      </div>
      <footer className="account-footer"><span>TAKECASH · APERÇU PRÉ-LANCEMENT</span><span>Aucun fournisseur publicitaire ni paiement n’est connecté.</span><Link to="/confidentialite">Confidentialité</Link><Link to="/app">Explorer l’aperçu <ArrowRight size={13} /></Link></footer>
    </main>
  );
}
