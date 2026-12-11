import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, CheckCircle2, CircleAlert, Clock3, Copy, FileText, KeyRound, LockKeyhole, RefreshCw, ShieldCheck, Trophy, Users, WalletCards } from 'lucide-react';
import { Link } from 'react-router-dom';
import { AssistantShortcut } from '../components/LocalAssistant';
import { ApiError, apiRequest } from '../lib/api';

type ApiUser = { id: string; email: string; pseudonym: string | null; role: 'member' | 'admin'; createdAt: string };
type AdminUserRecord = {
  id: string;
  pseudonym: string;
  role: 'member' | 'admin';
  state: 'active' | 'review' | 'suspended' | 'closed';
  createdAt: string;
  validatedVideos: number;
};
type AdminUsersResponse = {
  users: AdminUserRecord[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
};
type Contest = {
  id: string;
  cycleNumber: number;
  goalAds: number;
  validatedAds: number;
  phase: 'active' | 'provisional' | 'finalized';
  startedAt: string;
  targetReachedAt: string | null;
  reviewEndsAt: string | null;
  finalizedAt: string | null;
};
type RankedRow = { position: number; userId: string; pseudonym: string; validatedAds: number; rewardCents: number };
type Dispute = {
  id: string; reference: string; contestId: string; cycleNumber: number; userId: string;
  pseudonym: string; category: string; message: string; state: string;
  resolution: string | null; createdAt: string; resolvedAt: string | null;
};
type Overview = {
  current: Contest | null;
  rows: RankedRow[];
  history: Contest[];
  disputes: Dispute[];
  payouts: Array<{ id: string; cycleNumber: number; position: number; amountCents: number; state: string; pseudonym: string }>;
  approvedProviderCount: number;
  acceptedVideoEvents: number;
  videoAdStates: Record<'started' | 'completed' | 'validated' | 'rejected' | 'cancelled', number>;
  revenue: { estimatedCents: number; confirmedCents: number; collectedCents: number; otherCurrencyEntryCount: number };
  unresolvedDisputeCount: number;
  eligibleParticipantCount: number;
  finalizationReview: { decision: string; reason: string; reviewedAt: string; reviewer: string } | null;
  canApproveFinalization: boolean;
  canCurrentReviewerApproveFinalization: boolean;
  finalizationReviewerConflict: boolean;
  currentFunding: { requiredCents: number; verifiedCents: number; availableCents: number; reservedCents: number } | null;
};
type AdEvent = {
  id: string; correctionEventId: string | null; contestId: string | null; cycleNumber: number | null; userId: string; pseudonym: string; provider: string;
  externalEventIdPreview: string; kind: string; state: string; completedAt: string | null;
  providerConfirmedAt: string | null; signatureVerifiedAt: string | null; acceptedAt: string | null;
  rejectionCode: string | null; receivedAt: string; corrected: number; requiresHumanReview: number;
  humanReviewReason: string | null;
};
type AuditEntry = {
  id: string; actorUserId: string | null; actorPseudonym: string | null; action: string;
  targetKind: string; targetId: string | null; reason: string; requestId: string; createdAt: string;
};
type SecurityEvent = {
  id: string; actorUserId: string | null; actorPseudonym: string | null; eventType: string;
  severity: 'info' | 'warning' | 'critical'; sourceHash: string | null;
  subjectHash: string | null; userAgentHash: string | null; requestId: string; createdAt: string;
};
type MfaStatus = { enabled: boolean; availableRecoveryCodes: number; stepUpRequired: boolean };
type MfaEnrollment = {
  expiresAt: string;
  authenticator: { secret: string; uri: string; algorithm: string; digits: number; periodSeconds: number };
  recoveryCodes: string;
};
type FinancialProvider = {
  id: string; name: string; state: 'candidate' | 'review' | 'approved' | 'disabled';
  approvedAt: string | null; rewardedTrafficAuthorizedAt: string | null; cashRewardsAuthorizedAt: string | null;
};
type FinancialCycle = {
  contestId: string; cycleNumber: number; phase: string; targetVideoAds: number; validatedVideos: number;
  requiredCents: number; collectedCents: number; allocatedCents: number; availableCents: number;
  reservedCents: number; pendingReversalCents: number; reservationShortfallCents: number;
  allocatedShortfallCents: number; reconciliationCount: number; promisedCents: number;
  fundedCents: number; paidCents: number; waitingCents: number; canFundRewards: boolean;
};
type FinancialRevenueTotal = {
  currencyCode: string; estimatedMinorUnits: number; confirmedMinorUnits: number; collectedMinorUnits: number;
};
type FinancialProviderCycle = {
  contestId: string; cycleNumber: number; providerId: string; provider: string; currencyCode: string;
  validatedVideos: number; estimatedMinorUnits: number; confirmedMinorUnits: number; collectedMinorUnits: number;
};
type FinancialReconciliation = {
  id: string; contestId: string; cycleNumber: number; providerId: string; provider: string;
  amountCents: number; netAmountCents: number; reversedCents: number; pendingReversalCents: number;
  currencyCode: string; externalReference: string; idempotencyKey: string;
  submittedByUserId: string; submittedBy: string; submittedAt: string; evidenceId: string;
  evidenceRevision: number; evidenceReference: string; evidenceSha256: string;
  evidenceSubmittedByUserId: string; evidenceSubmittedBy: string; evidenceSubmittedAt: string;
  evidenceRevisionReason: string; decision: 'approved' | 'rejected' | null; reviewReason: string | null;
  reviewerUserId: string | null; reviewer: string | null; reviewedAt: string | null;
};
type FundingPoolReconciliation = {
  id: string; providerId: string; provider: string; amountCents: number; netAmountCents: number;
  reversedCents: number; pendingReversalCents: number; currencyCode: string;
  externalReference: string; idempotencyKey: string; submittedByUserId: string; submittedBy: string;
  submittedAt: string; evidenceId: string; evidenceRevision: number; evidenceReference: string;
  evidenceSha256: string; evidenceSubmittedByUserId: string; evidenceSubmittedBy: string;
  evidenceSubmittedAt: string; evidenceRevisionReason: string;
  decision: 'approved' | 'rejected' | null; reviewReason: string | null;
  reviewerUserId: string | null; reviewer: string | null; reviewedAt: string | null;
  reservedCents: number; availableCents: number;
};
type FinancialReceiptReversal = {
  id: string; sourceKind: 'cycle' | 'funding_pool'; reconciliationId: string;
  contestId: string | null; cycleNumber: number | null; sourceReference: string;
  sourceAmountCents: number; providerId: string; provider: string;
  reversalType: 'refund' | 'chargeback' | 'provider_reversal' | 'cancelled' | 'invalidated';
  amountCents: number; externalReference: string; idempotencyKey: string; reason: string;
  submittedByUserId: string; submittedBy: string; submittedAt: string;
  sourceSubmittedByUserId: string;
  decision: 'approved' | 'rejected' | null; reviewReason: string | null;
  reviewerUserId: string | null; reviewer: string | null; reviewedAt: string | null;
};
type FinancialOperation = {
  id: string; kind: string; operation: string; stage: string; state: string;
  cycleNumber: number | null; provider: string; amountMinorUnits: number | null; currencyCode: string | null;
  reference: string; reason: string | null; occurredAt: string;
};
type FinancialAlert = { code: string; cycleNumber?: number; reconciliationId?: string; message: string };
type PrivacyImpact = {
  activeRankingCycles: number; totalDisputes: number; unresolvedDisputes: number;
  payoutCount: number; unsettledPayoutCount: number; unsettledPayoutCents: number;
  previouslyPaidPayoutCents: number; retainedRevenueEntryCount: number;
  retainedPayoutHistoryCount: number; retainedAuditRecordCount: number; rankingSnapshotRows: number;
};
type PrivacyDeletionRequest = {
  id: string; userId: string; pseudonym: string | null; accountState: string;
  status: 'pending' | 'in_review' | 'approved' | 'rejected' | 'completed' | 'withdrawn';
  submittedAt: string; updatedAt: string; impact: PrivacyImpact;
  events: Array<{ action: string; reason: string; createdAt: string }>;
};
type FinancialOverview = {
  paymentEnabled: false; providers: FinancialProvider[]; cycles: FinancialCycle[];
  fundingPool: {
    requiredCents: number; grossCollectedCents: number; reversedCents: number; collectedCents: number;
    reservedCents: number; pendingReversalCents: number; availableCents: number;
    reservationShortfallCents: number; pendingReservationExposureCents: number;
    reconciliationCount: number; canStartCycle: boolean;
    reconciliations: FundingPoolReconciliation[]; reversals: FinancialReceiptReversal[];
  };
  receiptReversals: FinancialReceiptReversal[];
  revenueTotals: FinancialRevenueTotal[]; providerCycle: FinancialProviderCycle[];
  reconciliations: FinancialReconciliation[];
  evidenceHistory: Array<{
    id: string; reconciliationId: string; contestId: string; cycleNumber: number; revision: number;
    evidenceReference: string; evidenceSha256: string; submittedByUserId: string; submittedBy: string;
    submittedAt: string; revisionReason: string;
  }>;
  reviews: Array<{
    id: string; reconciliationId: string; contestId: string; cycleNumber: number; evidenceId: string;
    reviewerUserId: string; reviewer: string; decision: 'approved' | 'rejected'; reason: string; reviewedAt: string;
  }>;
  allocations: Array<{
    id: string; contestId: string; cycleNumber: number; payoutId: string; userId: string; pseudonym: string;
    reconciliationId: string; providerId: string; provider: string; amountCents: number;
    allocatedByUserId: string; allocatedAt: string; idempotencyKey: string; position: number;
  }>;
  operations: FinancialOperation[]; alerts: FinancialAlert[];
};
type ReconciliationForm = {
  contestId: string; providerId: string; amountCents: string; externalReference: string;
  evidenceReference: string; evidenceSha256: string; evidenceReason: string; idempotencyKey: string;
};
type FundingPoolForm = {
  providerId: string; amountCents: string; externalReference: string;
  evidenceReference: string; evidenceSha256: string; evidenceReason: string; idempotencyKey: string;
};
type EvidenceRevisionForm = {
  evidenceReference: string; evidenceSha256: string; reason: string; idempotencyKey: string;
};
type ReceiptReversalForm = {
  reversalType: FinancialReceiptReversal['reversalType']; amountCents: string;
  externalReference: string; idempotencyKey: string; reason: string;
};

const numberFormat = new Intl.NumberFormat('fr-FR');
const moneyFormat = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const dateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });

function euro(cents: number) { return moneyFormat.format(cents / 100); }
function currency(amountMinorUnits: number, currencyCode: string) {
  try {
    const formatter = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: currencyCode });
    const minorUnitFactor = 10 ** (formatter.resolvedOptions().maximumFractionDigits ?? 2);
    return formatter.format(amountMinorUnits / minorUnitFactor);
  } catch {
    return `${numberFormat.format(amountMinorUnits)} unités ${currencyCode}`;
  }
}
function newIdempotencyKey() {
  return globalThis.crypto?.randomUUID?.() ?? `ui-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
function date(value?: string | null) {
  if (!value) return '—';
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? dateFormat.format(parsed) : '—';
}

export function SecureAdminPage() {
  const [user, setUser] = useState<ApiUser | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [adminUsers, setAdminUsers] = useState<AdminUsersResponse | null>(null);
  const [financial, setFinancial] = useState<FinancialOverview | null>(null);
  const [events, setEvents] = useState<AdEvent[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [securityEvents, setSecurityEvents] = useState<SecurityEvent[]>([]);
  const [privacyRequests, setPrivacyRequests] = useState<PrivacyDeletionRequest[]>([]);
  const [privacyReviewReasons, setPrivacyReviewReasons] = useState<Record<string, string>>({});
  const [privacyAcknowledgements, setPrivacyAcknowledgements] = useState<Record<string, boolean>>({});
  const [mfaStatus, setMfaStatus] = useState<MfaStatus | null>(null);
  const [mfaFlow, setMfaFlow] = useState<'none' | 'verify' | 'enroll'>('none');
  const [mfaEnrollment, setMfaEnrollment] = useState<MfaEnrollment | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [recoveryCodeMode, setRecoveryCodeMode] = useState(false);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [stepUpCode, setStepUpCode] = useState('');
  const [stepUpRecoveryMode, setStepUpRecoveryMode] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [resolutions, setResolutions] = useState<Record<string, string>>({});
  const [correctionReasons, setCorrectionReasons] = useState<Record<string, string>>({});
  const [finalizationReason, setFinalizationReason] = useState('');
  const [reconciliationForm, setReconciliationForm] = useState<ReconciliationForm>(() => ({
    contestId: '', providerId: '', amountCents: '', externalReference: '', evidenceReference: '',
    evidenceSha256: '', evidenceReason: '', idempotencyKey: newIdempotencyKey(),
  }));
  const [fundingPoolForm, setFundingPoolForm] = useState<FundingPoolForm>(() => ({
    providerId: '', amountCents: '', externalReference: '', evidenceReference: '',
    evidenceSha256: '', evidenceReason: '', idempotencyKey: newIdempotencyKey(),
  }));
  const [reviewReasons, setReviewReasons] = useState<Record<string, string>>({});
  const [evidenceForms, setEvidenceForms] = useState<Record<string, EvidenceRevisionForm>>({});
  const [poolReviewReasons, setPoolReviewReasons] = useState<Record<string, string>>({});
  const [poolEvidenceForms, setPoolEvidenceForms] = useState<Record<string, EvidenceRevisionForm>>({});
  const [reversalForms, setReversalForms] = useState<Record<string, ReceiptReversalForm>>({});
  const [reversalReviewReasons, setReversalReviewReasons] = useState<Record<string, string>>({});
  const [fundingReasons, setFundingReasons] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function loadMfaEnrollment() {
    const setup = await apiRequest<MfaEnrollment>('/auth/mfa/enroll', {
      method: 'POST', body: JSON.stringify({}),
    });
    setMfaEnrollment(setup);
    setMfaFlow('enroll');
    setRecoveryCodeMode(false);
    setMfaCode('');
  }

  function setActionError(error: unknown, fallback: string) {
    if (error instanceof ApiError && error.code === 'admin_mfa_step_up_required') {
      setMfaStatus((current) => current ? { ...current, stepUpRequired: true } : {
        enabled: true, availableRecoveryCodes: 0, stepUpRequired: true,
      });
    }
    setError(error instanceof Error ? error.message : fallback);
  }

  const refresh = useCallback(async () => {
    const [nextOverview, nextUsers, nextFinancial, nextEvents, nextAudit, nextSecurityEvents, nextPrivacyRequests, nextMfaStatus] = await Promise.all([
      apiRequest<Overview>('/admin/overview'),
      apiRequest<AdminUsersResponse>('/admin/users?limit=100'),
      apiRequest<FinancialOverview>('/admin/financial/overview'),
      apiRequest<{ events: AdEvent[] }>('/admin/events?limit=100'),
      apiRequest<{ entries: AuditEntry[] }>('/admin/audit?limit=50'),
      apiRequest<{ events: SecurityEvent[] }>('/admin/security/events?limit=100'),
      apiRequest<{ requests: PrivacyDeletionRequest[] }>('/admin/privacy/deletion-requests?limit=100'),
      apiRequest<MfaStatus>('/auth/mfa/status'),
    ]);
    setOverview(nextOverview);
    setAdminUsers(nextUsers);
    setFinancial(nextFinancial);
    setEvents(nextEvents.events);
    setAudit(nextAudit.entries);
    setSecurityEvents(nextSecurityEvents.events);
    setPrivacyRequests(nextPrivacyRequests.requests);
    setMfaStatus(nextMfaStatus);
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const session = await apiRequest<{ user: ApiUser | null }>('/auth/me');
        if (!active) return;
        setUser(session.user);
        if (session.user?.role === 'admin') {
          await refresh();
        } else {
          const pending = await apiRequest<{ challengeType: 'admin_mfa_login' | 'admin_mfa_enroll' | null }>(
            '/auth/mfa/challenge',
          );
          if (!active) return;
          if (pending.challengeType === 'admin_mfa_enroll') await loadMfaEnrollment();
          else if (pending.challengeType === 'admin_mfa_login') setMfaFlow('verify');
        }
      } catch (loadError) {
        if (active) setActionError(loadError, 'API indisponible.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [refresh]);

  useEffect(() => {
    if (user?.role !== 'admin') return;
    let active = true;
    const poll = async () => {
      try {
        const status = await apiRequest<MfaStatus>('/auth/mfa/status');
        if (active) setMfaStatus(status);
      } catch { /* The primary refresh path reports API errors; polling stays quiet. */ }
    };
    const timer = window.setInterval(() => { void poll(); }, 30_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [user?.role]);

  useEffect(() => {
    if (!financial) return;
    const eligibleProviders = financial.providers.filter((provider) =>
      provider.approvedAt && provider.rewardedTrafficAuthorizedAt && provider.cashRewardsAuthorizedAt);
    setReconciliationForm((current) => ({
      ...current,
      contestId: financial.cycles.some((cycle) => cycle.contestId === current.contestId)
        ? current.contestId : financial.cycles[0]?.contestId ?? '',
      providerId: eligibleProviders.some((provider) => provider.id === current.providerId)
        ? current.providerId : eligibleProviders[0]?.id ?? '',
    }));
    setFundingPoolForm((current) => ({
      ...current,
      providerId: eligibleProviders.some((provider) => provider.id === current.providerId)
        ? current.providerId : eligibleProviders[0]?.id ?? '',
    }));
  }, [financial]);

  async function refreshClick() {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await refresh();
      setNotice('Données persistantes actualisées depuis la base serveur.');
    } catch (loadError) {
      setActionError(loadError, 'Actualisation impossible.');
    } finally {
      setBusy(false);
    }
  }

  async function loadMoreUsers() {
    if (!adminUsers?.hasMore || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const nextPage = await apiRequest<AdminUsersResponse>(
        `/admin/users?limit=${adminUsers.limit}&offset=${adminUsers.users.length}`,
      );
      setAdminUsers((current) => {
        if (!current) return nextPage;
        const existingIds = new Set(current.users.map((item) => item.id));
        return { ...nextPage, users: [...current.users, ...nextPage.users.filter((item) => !existingIds.has(item.id))] };
      });
      setNotice(`Comptes chargés : ${Math.min(adminUsers.users.length + nextPage.users.length, nextPage.total)} / ${nextPage.total}.`);
    } catch (loadError) {
      setActionError(loadError, 'Chargement des comptes impossible.');
    } finally {
      setBusy(false);
    }
  }

  async function submitLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest<{
        user?: ApiUser;
        expiresAt?: string;
        mfaRequired?: boolean;
        mfaEnrollmentRequired?: boolean;
      }>('/auth/login', {
        method: 'POST', body: JSON.stringify({ email, password }),
      });
      setPassword('');
      if (result.mfaEnrollmentRequired) {
        await loadMfaEnrollment();
        setNotice('Configure une application d’authentification pour sécuriser ce compte administrateur.');
        return;
      }
      if (result.mfaRequired) {
        setMfaFlow('verify');
        setMfaCode('');
        setRecoveryCodeMode(false);
        setNotice('Mot de passe accepté. Confirme le code multifacteur pour ouvrir la session.');
        return;
      }
      if (!result.user) throw new Error('La réponse de connexion est incomplète.');
      setUser(result.user);
      if (result.user.role === 'admin') await refresh();
      else setNotice('Compte membre connecté. Il ne dispose d’aucun droit d’administration.');
    } catch (loginError) {
      setActionError(loginError, 'Connexion impossible.');
    } finally {
      setBusy(false);
    }
  }

  async function submitMfa(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      const endpoint = mfaFlow === 'enroll' ? '/auth/mfa/confirm' : '/auth/mfa/verify';
      const payload = recoveryCodeMode
        ? { recoveryCode: mfaCode }
        : { code: mfaCode.replace(/\s/g, '') };
      const result = await apiRequest<{ user: ApiUser; recoveryCodes?: string[] }>(endpoint, {
        method: 'POST', body: JSON.stringify(payload),
      });
      setUser(result.user);
      setPassword('');
      setMfaCode('');
      setMfaFlow('none');
      setMfaEnrollment(null);
      setRecoveryCodeMode(false);
      if (result.recoveryCodes) setRecoveryCodes(result.recoveryCodes);
      await refresh();
      setNotice(result.recoveryCodes
        ? 'MFA activée. Copie les codes de secours affichés ici; ils ne seront plus montrés.'
        : 'Authentification multifacteur réussie. Session administrateur ouverte.');
    } catch (mfaError) {
      setActionError(mfaError, 'La vérification multifacteur a échoué.');
    } finally { setBusy(false); }
  }

  async function copyMfaSecret() {
    if (!mfaEnrollment) return;
    try {
      await navigator.clipboard.writeText(mfaEnrollment.authenticator.secret.replaceAll(' ', ''));
      setNotice('Clé copiée dans le presse-papiers. Supprime-la après l’enrôlement.');
    } catch {
      setError('La copie automatique n’est pas autorisée. Sélectionne la clé manuellement.');
    }
  }

  async function submitStepUp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      const payload = stepUpRecoveryMode
        ? { recoveryCode: stepUpCode }
        : { code: stepUpCode.replace(/\s/g, '') };
      await apiRequest('/auth/mfa/step-up', { method: 'POST', body: JSON.stringify(payload) });
      setStepUpCode('');
      setStepUpRecoveryMode(false);
      await refresh();
      setNotice('Vérification récente confirmée. Les actions sensibles sont temporairement autorisées.');
    } catch (stepUpError) {
      setActionError(stepUpError, 'La confirmation MFA n’a pas abouti.');
    } finally { setBusy(false); }
  }

  async function logout() {
    setBusy(true);
    setError('');
    try {
      await apiRequest('/auth/logout', { method: 'POST', body: '{}' });
      setUser(null);
      setOverview(null);
      setAdminUsers(null);
      setFinancial(null);
      setEvents([]);
      setAudit([]);
      setSecurityEvents([]);
      setPrivacyRequests([]);
      setPrivacyReviewReasons({});
      setPrivacyAcknowledgements({});
      setMfaStatus(null);
      setMfaFlow('none');
      setMfaEnrollment(null);
      setMfaCode('');
      setRecoveryCodes([]);
      setNotice('Session terminée.');
    } catch (logoutError) {
      setActionError(logoutError, 'Déconnexion impossible.');
    } finally {
      setBusy(false);
    }
  }

  async function startCycle() {
    const previousCycleNumbers = overview?.history.map((cycle) => cycle.cycleNumber) ?? [];
    const nextCycleNumber = Math.max(0, ...previousCycleNumbers) + 1;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await apiRequest('/admin/contests/start', { method: 'POST', body: '{}' });
      await refresh();
      setNotice(`Cycle #${nextCycleNumber} ouvert après réservation atomique de 3 465,00 € du pool vérifié. Aucun événement publicitaire n’a été simulé.`);
    } catch (actionError) {
      setActionError(actionError, 'Impossible de démarrer le cycle.');
    } finally {
      setBusy(false);
    }
  }

  async function finalizeDueCycles() {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest<{ results: Array<{ status: string; cycleNumber: number; message?: string }> }>('/admin/contests/finalize-due', {
        method: 'POST', body: '{}',
      });
      await refresh();
      setNotice(result.results.length
        ? result.results.map((item) => item.message ?? `Cycle #${item.cycleNumber} : ${item.status}`).join(' · ')
        : 'Aucun cycle arrivé à échéance.');
    } catch (actionError) {
      setActionError(actionError, 'Traitement impossible.');
    } finally {
      setBusy(false);
    }
  }

  async function approveFinalization() {
    if (!overview?.current || finalizationReason.trim().length < 8 || !overview.canCurrentReviewerApproveFinalization) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest<{ review: { decision: string }; results: Array<{ status: string; cycleNumber: number; message?: string }> }>('/admin/contests/approve-finalization', {
        method: 'POST',
        body: JSON.stringify({ contestId: overview.current.id, reason: finalizationReason.trim() }),
      });
      setFinalizationReason('');
      await refresh();
      setNotice(result.results.length
        ? `Revue humaine ${result.review.decision} enregistrée · ${result.results.map((item) => item.message ?? `cycle #${item.cycleNumber} : ${item.status}`).join(' · ')}`
        : `Revue humaine ${result.review.decision} enregistrée.`);
    } catch (actionError) {
      setActionError(actionError, 'Approbation impossible.');
    } finally {
      setBusy(false);
    }
  }

  async function resolveDispute(dispute: Dispute, state: 'investigating' | 'resolved' | 'rejected') {
    const resolution = resolutions[dispute.id]?.trim() ?? '';
    if (resolution.length < 5) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await apiRequest('/admin/disputes/resolve', {
        method: 'POST', body: JSON.stringify({ disputeId: dispute.id, state, resolution }),
      });
      await refresh();
      setNotice(`Contestation ${dispute.reference} mise à jour et journalisée.`);
    } catch (actionError) {
      setActionError(actionError, 'Traitement impossible.');
    } finally {
      setBusy(false);
    }
  }

  async function correctEvent(item: AdEvent) {
    const reason = correctionReasons[item.id]?.trim() ?? '';
    if (reason.length < 8 || item.corrected || !item.correctionEventId || !item.contestId) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await apiRequest('/admin/contests/correct-event', {
        method: 'POST',
        body: JSON.stringify({ contestId: item.contestId, eventId: item.correctionEventId, userId: item.userId, reason }),
      });
      await refresh();
      setCorrectionReasons((previous) => ({ ...previous, [item.id]: '' }));
      setNotice('Correction compensatoire ajoutée. L’événement historique n’a pas été modifié.');
    } catch (actionError) {
      setActionError(actionError, 'Correction impossible.');
    } finally {
      setBusy(false);
    }
  }

  async function reviewPrivacyRequest(request: PrivacyDeletionRequest, decision: 'in_review' | 'approved' | 'rejected') {
    const reason = privacyReviewReasons[request.id]?.trim() ?? '';
    if (reason.length < 12) { setError('La justification de revue doit comporter au moins 12 caractères.'); return; }
    setBusy(true); setError(''); setNotice('');
    try {
      await apiRequest('/admin/privacy/deletion-requests/review', {
        method: 'POST', body: JSON.stringify({ deletionRequestId: request.id, decision, reason }),
      });
      setPrivacyReviewReasons((current) => ({ ...current, [request.id]: '' }));
      setNotice(decision === 'approved'
        ? 'Demande approuvée. La clôture exige une action séparée et la confirmation des enregistrements conservés.'
        : decision === 'rejected' ? 'Demande refusée avec justification.' : 'Revue commencée avec justification.');
      await refresh();
    } catch (reviewError) { setActionError(reviewError, 'Revue de la demande de confidentialité impossible.'); }
    finally { setBusy(false); }
  }

  async function completePrivacyRequest(request: PrivacyDeletionRequest) {
    const reason = privacyReviewReasons[request.id]?.trim() ?? '';
    if (reason.length < 12) { setError('La justification de clôture doit comporter au moins 12 caractères.'); return; }
    if (!privacyAcknowledgements[request.id]) { setError('Confirme d’abord la lecture des enregistrements qui seront conservés.'); return; }
    const confirmed = window.confirm(`Clôturer le compte ${request.userId} ? Cette action révoque ses accès et masque son identité publique, sans effacer les éléments financiers, de classement, de contestation ou d’audit listés.`);
    if (!confirmed) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await apiRequest('/admin/privacy/deletion-requests/complete', {
        method: 'POST', body: JSON.stringify({ deletionRequestId: request.id, acknowledgeRetainedRecords: true, reason }),
      });
      setNotice('Compte clôturé; accès révoqués et enregistrements requis conservés.');
      await refresh();
    } catch (completionError) { setActionError(completionError, 'Clôture du compte impossible.'); }
    finally { setBusy(false); }
  }

  async function submitReconciliation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const amountCents = Number(reconciliationForm.amountCents);
    if (!Number.isSafeInteger(amountCents) || amountCents <= 0 || !reconciliationForm.contestId || !reconciliationForm.providerId) {
      setError('Choisis un cycle et un fournisseur approuvé, puis saisis un montant positif en centimes entiers.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest<{ id: string; created: boolean; state: string }>('/admin/financial/reconciliations', {
        method: 'POST',
        body: JSON.stringify({ ...reconciliationForm, amountCents }),
      });
      setReconciliationForm((current) => ({
        ...current, amountCents: '', externalReference: '', evidenceReference: '',
        evidenceSha256: '', evidenceReason: '', idempotencyKey: newIdempotencyKey(),
      }));
      await refresh();
      setNotice(result.created
        ? `Rapprochement enregistré en ${result.state}; aucun fonds disponible avant revue indépendante.`
        : `Opération déjà enregistrée (${result.state}); aucun doublon créé.`);
    } catch (actionError) {
      setActionError(actionError, 'Rapprochement impossible.');
    } finally {
      setBusy(false);
    }
  }

  async function submitFundingPoolReconciliation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const amountCents = Number(fundingPoolForm.amountCents);
    if (!Number.isSafeInteger(amountCents) || amountCents <= 0 || !fundingPoolForm.providerId) {
      setError('Choisis un fournisseur déjà autorisé et saisis un montant réellement encaissé en centimes EUR entiers.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest<{ id: string; created: boolean; state: string }>(
        '/admin/financial/funding-pool/reconciliations',
        { method: 'POST', body: JSON.stringify({ ...fundingPoolForm, amountCents }) },
      );
      setFundingPoolForm((current) => ({
        ...current, amountCents: '', externalReference: '', evidenceReference: '',
        evidenceSha256: '', evidenceReason: '', idempotencyKey: newIdempotencyKey(),
      }));
      await refresh();
      setNotice(result.created
        ? `Encaissement enregistré dans le pool global en ${result.state}; il reste indisponible avant examen indépendant.`
        : `Encaissement déjà enregistré (${result.state}); aucun doublon créé.`);
    } catch (actionError) {
      setActionError(actionError, 'Enregistrement dans le pool global impossible.');
    } finally {
      setBusy(false);
    }
  }

  async function reviewFundingPool(item: FundingPoolReconciliation, decision: 'approved' | 'rejected') {
    const reason = poolReviewReasons[item.id]?.trim() ?? '';
    if (reason.length < 8 || item.decision || item.submittedByUserId === user?.id || item.evidenceSubmittedByUserId === user?.id) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest<{ decision: string; availableCents: number | null }>(
        '/admin/financial/funding-pool/reconciliations/review',
        { method: 'POST', body: JSON.stringify({ reconciliationId: item.id, evidenceId: item.evidenceId, decision, reason }) },
      );
      await refresh();
      setNotice(decision === 'approved'
        ? `Preuve du pool approuvée indépendamment. Disponible global : ${euro(result.availableCents ?? 0)}.`
        : 'Encaissement du pool rejeté et décision auditée; il ne peut pas financer un cycle.');
    } catch (actionError) {
      setActionError(actionError, 'Décision de revue du pool impossible.');
    } finally {
      setBusy(false);
    }
  }

  async function submitFundingPoolEvidenceRevision(item: FundingPoolReconciliation) {
    const current = poolEvidenceForms[item.id] ?? {
      evidenceReference: '', evidenceSha256: '', reason: '', idempotencyKey: newIdempotencyKey(),
    };
    if (current.reason.trim().length < 8) return;
    setPoolEvidenceForms((previous) => ({ ...previous, [item.id]: current }));
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest<{ revision: number; created: boolean }>(
        '/admin/financial/funding-pool/reconciliations/evidence',
        { method: 'POST', body: JSON.stringify({ reconciliationId: item.id, ...current }) },
      );
      await refresh();
      setPoolEvidenceForms((previous) => ({
        ...previous,
        [item.id]: { evidenceReference: '', evidenceSha256: '', reason: '', idempotencyKey: newIdempotencyKey() },
      }));
      setNotice(result.created
        ? `Version ${result.revision} de la preuve du pool ajoutée à l’historique.`
        : `Version ${result.revision} déjà enregistrée; aucun doublon créé.`);
    } catch (actionError) {
      setActionError(actionError, 'Mise à jour de la preuve du pool impossible.');
    } finally {
      setBusy(false);
    }
  }

  async function reviewReconciliation(item: FinancialReconciliation, decision: 'approved' | 'rejected') {
    const reason = reviewReasons[item.id]?.trim() ?? '';
    if (reason.length < 8 || item.decision || item.submittedByUserId === user?.id || item.evidenceSubmittedByUserId === user?.id) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest<{ decision: string; availableCents: number | null }>('/admin/financial/reconciliations/review', {
        method: 'POST', body: JSON.stringify({ reconciliationId: item.id, evidenceId: item.evidenceId, decision, reason }),
      });
      await refresh();
      setNotice(decision === 'approved'
        ? `Encaissement validé par revue indépendante. Fonds disponibles pour le cycle #${item.cycleNumber} : ${euro(result.availableCents ?? 0)}.`
        : `Rapprochement rejeté et décision auditée pour le cycle #${item.cycleNumber}.`);
    } catch (actionError) {
      setActionError(actionError, 'Décision financière impossible.');
    } finally {
      setBusy(false);
    }
  }

  async function submitEvidenceRevision(item: FinancialReconciliation) {
    const current = evidenceForms[item.id] ?? {
      evidenceReference: '', evidenceSha256: '', reason: '', idempotencyKey: newIdempotencyKey(),
    };
    if (current.reason.trim().length < 8) return;
    setEvidenceForms((previous) => ({ ...previous, [item.id]: current }));
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest<{ revision: number; created: boolean }>('/admin/financial/reconciliations/evidence', {
        method: 'POST', body: JSON.stringify({ reconciliationId: item.id, ...current }),
      });
      await refresh();
      setEvidenceForms((previous) => ({
        ...previous,
        [item.id]: { evidenceReference: '', evidenceSha256: '', reason: '', idempotencyKey: newIdempotencyKey() },
      }));
      setNotice(result.created
        ? `Version ${result.revision} du justificatif ajoutée à l’historique.`
        : `Version ${result.revision} déjà enregistrée; aucun doublon créé.`);
    } catch (actionError) {
      setActionError(actionError, 'Mise à jour du justificatif impossible.');
    } finally {
      setBusy(false);
    }
  }

  async function submitReceiptReversal(sourceKind: 'cycle' | 'funding_pool', reconciliationId: string) {
    const formKey = `${sourceKind}:${reconciliationId}`;
    const current = reversalForms[formKey] ?? {
      reversalType: 'refund' as const, amountCents: '', externalReference: '',
      idempotencyKey: newIdempotencyKey(), reason: '',
    };
    const amountCents = Number(current.amountCents);
    if (!Number.isSafeInteger(amountCents) || amountCents <= 0
      || current.externalReference.trim().length < 1 || current.reason.trim().length < 8) {
      setError('Renseigne un montant positif, une référence unique et une justification d’au moins 8 caractères.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest<{ id: string; created: boolean; state: string }>(
        '/admin/financial/reversals',
        { method: 'POST', body: JSON.stringify({
          sourceKind, reconciliationId, ...current, amountCents,
          externalReference: current.externalReference.trim(), reason: current.reason.trim(),
        }) },
      );
      await refresh();
      setReversalForms((previous) => ({
        ...previous,
        [formKey]: {
          reversalType: 'refund', amountCents: '', externalReference: '',
          idempotencyKey: newIdempotencyKey(), reason: '',
        },
      }));
      setNotice(result.created
        ? `Contrepassation enregistrée en attente d’une revue indépendante (${result.state}); le montant est temporairement exclu du disponible. Aucun paiement ni mouvement bancaire n’a été exécuté.`
        : `Demande déjà enregistrée (${result.state}); aucun doublon créé.`);
    } catch (actionError) {
      setActionError(actionError, 'Contrepassation impossible.');
    } finally {
      setBusy(false);
    }
  }

  async function reviewReceiptReversal(item: FinancialReceiptReversal, decision: 'approved' | 'rejected') {
    const reason = reversalReviewReasons[item.id]?.trim() ?? '';
    if (reason.length < 8 || item.decision
      || item.submittedByUserId === user?.id || item.sourceSubmittedByUserId === user?.id) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest<{
        decision: string; manualInterventionRequired: boolean; warning: string | null;
      }>('/admin/financial/reversals/review', {
        method: 'POST', body: JSON.stringify({ reversalId: item.id, decision, reason }),
      });
      await refresh();
      setNotice(result.warning ?? (decision === 'approved'
        ? 'Contrepassation approuvée et inscrite au registre; aucune récompense déjà allouée ou versée n’a été reprise automatiquement.'
        : 'Contrepassation rejetée et décision auditée; le blocage temporaire des fonds est levé.'));
    } catch (actionError) {
      setActionError(actionError, 'Décision sur la contrepassation impossible.');
    } finally {
      setBusy(false);
    }
  }

  function renderReceiptReversalForm(
    sourceKind: 'cycle' | 'funding_pool', reconciliationId: string,
    grossAmountCents: number, reversedCents: number, pendingReversalCents: number,
  ) {
    const formKey = `${sourceKind}:${reconciliationId}`;
    const form = reversalForms[formKey] ?? {
      reversalType: 'refund' as const, amountCents: '', externalReference: '',
      idempotencyKey: newIdempotencyKey(), reason: '',
    };
    const remainingCents = Math.max(0, grossAmountCents - reversedCents - pendingReversalCents);
    return <div className="secure-admin-finance__reversal-form">
      <p>Contrepassé approuvé : {euro(reversedCents)} · demandes en revue : {euro(pendingReversalCents)} · maximum encore déclarable : {euro(remainingCents)}.</p>
      {remainingCents > 0 ? <>
        <select aria-label={`Type de contrepassation ${reconciliationId}`} value={form.reversalType} onChange={(event) => setReversalForms((previous) => ({
          ...previous, [formKey]: { ...form, reversalType: event.target.value as ReceiptReversalForm['reversalType'] },
        }))}>
          <option value="refund">Remboursement</option><option value="chargeback">Rétrofacturation</option>
          <option value="provider_reversal">Reprise fournisseur</option><option value="cancelled">Annulation</option>
          <option value="invalidated">Invalidation</option>
        </select>
        <input aria-label={`Montant de contrepassation ${reconciliationId}`} type="number" min="1" max={remainingCents} step="1" inputMode="numeric" placeholder="Montant en centimes EUR" value={form.amountCents} onChange={(event) => setReversalForms((previous) => ({
          ...previous, [formKey]: { ...form, amountCents: event.target.value },
        }))}/>
        <input aria-label={`Référence de contrepassation ${reconciliationId}`} placeholder="Référence externe unique" maxLength={200} value={form.externalReference} onChange={(event) => setReversalForms((previous) => ({
          ...previous, [formKey]: { ...form, externalReference: event.target.value },
        }))}/>
        <textarea aria-label={`Justification de contrepassation ${reconciliationId}`} placeholder="Justification obligatoire (8 à 500 caractères)" minLength={8} maxLength={500} value={form.reason} onChange={(event) => setReversalForms((previous) => ({
          ...previous, [formKey]: { ...form, reason: event.target.value },
        }))}/>
        <button type="button" disabled={busy || Number(form.amountCents) <= 0
          || Number(form.amountCents) > remainingCents || form.externalReference.trim().length < 1
          || form.reason.trim().length < 8} onClick={() => submitReceiptReversal(sourceKind, reconciliationId)}>
          <FileText size={13}/> Déclarer · revue indépendante obligatoire
        </button>
      </> : <p className="secure-admin-empty">Aucun montant ne peut être déclaré avant la revue des contrepassations en attente.</p>}
      <small>Cette déclaration ne déclenche ni remboursement, ni mouvement bancaire, ni reprise automatique de récompense.</small>
    </div>;
  }

  async function fundRewards(cycle: FinancialCycle) {
    const reason = fundingReasons[cycle.contestId]?.trim() ?? '';
    if (reason.length < 8 || !cycle.canFundRewards) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest<{ fundedCents: number; created: boolean }>('/admin/financial/rewards/fund', {
        method: 'POST', body: JSON.stringify({ contestId: cycle.contestId, reason }),
      });
      await refresh();
      setNotice(result.created
        ? `${euro(result.fundedCents)} réservés aux récompenses du cycle #${cycle.cycleNumber}; aucun paiement n’a été envoyé.`
        : `Les récompenses du cycle #${cycle.cycleNumber} sont déjà financées; aucune nouvelle affectation.`);
    } catch (actionError) {
      setActionError(actionError, 'Affectation des fonds impossible.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="leaderboard-page leaderboard-admin-page">
      <div className="leaderboard-content">
        <header className="lb-admin-header">
          <Link to="/admin" className="lb-admin-back"><ArrowLeft size={15}/> Aperçu opérateur</Link>
          <div className="lb-admin-brand"><span><Trophy size={16}/></span> CLASSEMENTS · ADMIN SERVEUR</div>
          <AssistantShortcut label="Aide" />
          {user?.role === 'admin' ? <button type="button" className="secure-admin-top-button" onClick={logout} disabled={busy}>Déconnexion · {user.pseudonym || user.email}</button> : <span className="lb-admin-readonly"><LockKeyhole size={13}/> Session requise</span>}
        </header>

        <div className="secure-admin-warning"><ShieldCheck size={18}/><div><strong>Console authentifiée — droits vérifiés par l’API serveur.</strong><p>Cette page ne remplace pas une revue de sécurité. Aucun adaptateur fournisseur ni paiement réel n’est connecté. Les rapprochements saisis manuellement restent indisponibles avant examen indépendant d’une preuve réelle. Les données viennent de SQLite.</p></div></div>
        {error && <p className="secure-admin-message secure-admin-message--error" role="alert"><CircleAlert size={15}/>{error}</p>}
        {notice && <p className="secure-admin-message secure-admin-message--success" role="status">{notice}</p>}

        {loading ? <div className="secure-admin-card" role="status">Vérification de la session…</div> : !user && mfaFlow !== 'none' ? (
          <section className="secure-admin-login secure-admin-card secure-admin-mfa-panel">
            <div className="lb-eyebrow"><ShieldCheck size={14}/> AUTHENTIFICATION MULTIFACTEUR</div>
            <h1>{mfaFlow === 'enroll' ? 'Sécuriser le compte administrateur' : 'Confirmer ton identité'}</h1>
            {mfaFlow === 'enroll' && mfaEnrollment ? <>
              <p>Ajoute cette clé dans une application TOTP (par exemple une application d’authentification hors ligne). Le secret ne sera affiché que pendant cet enrôlement.</p>
              <div className="mfa-secret-card"><span>CLÉ D’INSTALLATION</span><code>{mfaEnrollment.authenticator.secret}</code><button type="button" className="mfa-copy-button" onClick={() => void copyMfaSecret()}><Copy size={13}/> Copier la clé</button><small>Algorithme {mfaEnrollment.authenticator.algorithm} · code à {mfaEnrollment.authenticator.digits} chiffres · renouvelé toutes les {mfaEnrollment.authenticator.periodSeconds} secondes</small></div>
              <details className="mfa-uri-details"><summary>Afficher l’URI de configuration</summary><code>{mfaEnrollment.authenticator.uri}</code></details>
              <p className="mfa-expiry">Cette clé temporaire expire le {date(mfaEnrollment.expiresAt)}.</p>
            </> : <p>Saisis le code à usage unique de ton application. Un code de secours peut remplacer le code TOTP.</p>}
            <form onSubmit={submitMfa} className="secure-admin-form">
              <label><span>{recoveryCodeMode ? 'Code de secours' : 'Code à usage unique'}</span><input
                type="text" inputMode={recoveryCodeMode ? 'text' : 'numeric'}
                autoComplete={recoveryCodeMode ? 'off' : 'one-time-code'}
                pattern={recoveryCodeMode ? '[A-Fa-f0-9 -]{32,39}' : '[0-9]{6}'}
                minLength={recoveryCodeMode ? 32 : 6} maxLength={recoveryCodeMode ? 39 : 6}
                value={mfaCode} onChange={(event) => setMfaCode(event.target.value)} required
                aria-describedby="admin-mfa-code-help" /></label>
              <small id="admin-mfa-code-help">{mfaFlow === 'enroll' ? 'Saisis le code affiché par l’application pour terminer l’activation.' : recoveryCodeMode ? 'Les tirets et espaces seront ignorés. Chaque code ne fonctionne qu’une fois.' : 'Le code change régulièrement et ne peut pas être réutilisé.'}</small>
              {mfaFlow === 'verify' && <button className="mfa-mode-toggle" type="button" onClick={() => { setRecoveryCodeMode((value) => !value); setMfaCode(''); }}>{recoveryCodeMode ? 'Utiliser un code TOTP' : 'Utiliser un code de secours'}</button>}
              <button type="submit" className="lb-admin-button lb-admin-button--primary" disabled={busy || !mfaCode.trim()}>{busy ? 'Vérification…' : mfaFlow === 'enroll' ? 'Activer la MFA' : 'Ouvrir la session'}</button>
              <button type="button" className="mfa-cancel-button" onClick={logout} disabled={busy}>Annuler et fermer le défi</button>
            </form>
          </section>
        ) : !user ? (
          <section className="secure-admin-login secure-admin-card">
            <div className="lb-eyebrow"><LockKeyhole size={14}/> CONNEXION SÉCURISÉE</div>
            <h1>Accès administrateur</h1>
            <p>La connexion est vérifiée par le serveur. Le cookie de session est HttpOnly et limité à l’origine du site.</p>
            <form onSubmit={submitLogin} className="secure-admin-form">
              <label><span>E-mail</span><input type="email" autoComplete="username" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
              <label><span>Mot de passe</span><input type="password" autoComplete="current-password" minLength={1} maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} required /></label>
              <button type="submit" className="lb-admin-button lb-admin-button--primary" disabled={busy || !email || !password}>{busy ? 'Connexion…' : 'Se connecter'}</button>
            </form>
            <small>Le premier compte administrateur doit être créé localement avec la commande <code>npm run admin:create</code>. Aucun formulaire public ne peut s’attribuer le rôle admin.</small>
          </section>
        ) : user.role !== 'admin' ? (
          <section className="secure-admin-card">
            <div className="lb-eyebrow"><Users size={14}/> COMPTE MEMBRE</div>
            <h1>Aucun droit administrateur</h1>
            <p>La session de {user.pseudonym || user.email} est authentifiée comme membre. Les routes d’administration restent refusées côté serveur.</p>
            <button type="button" className="lb-admin-button" onClick={logout} disabled={busy}>Se déconnecter</button>
          </section>
        ) : !overview ? (
          <section className="secure-admin-card"><h1>Base ou API indisponible</h1><p>Vérifie le service API et la migration SQLite, puis réessaie.</p><button type="button" className="lb-admin-button" onClick={refreshClick} disabled={busy}>Réessayer</button></section>
        ) : (
          <>
            <div className="lb-admin-title-row">
              <div><div className="lb-eyebrow"><Trophy size={14}/> DONNÉES PERSISTANTES · VIDÉO UNIQUEMENT</div><h1>Administration sécurisée</h1><p>Connecté en tant que {user.pseudonym || user.email}. Toute action opérateur est journalisée.</p></div>
              <button type="button" className="lb-admin-reset" onClick={refreshClick} disabled={busy}><RefreshCw size={14}/> Actualiser</button>
            </div>

            {recoveryCodes.length > 0 && <section className="secure-admin-recovery" role="alert" aria-labelledby="recovery-codes-title">
              <div><div className="lb-eyebrow"><KeyRound size={13}/> À CONSERVER HORS DE CET APPAREIL</div><h2 id="recovery-codes-title">Codes de secours · affichés une seule fois</h2><p>Enregistre ces codes dans un gestionnaire sécurisé, puis ferme cette vue. Ils ne seront pas récupérables depuis TAKECASH.</p></div>
              <ul>{recoveryCodes.map((code) => <li key={code}><code>{code}</code></li>)}</ul>
              <button type="button" className="lb-admin-button" onClick={() => { setRecoveryCodes([]); setNotice('Codes de secours masqués.'); }}>J’ai sauvegardé les codes</button>
            </section>}
            <div className="secure-admin-status"><CircleAlert size={16}/><span>Fournisseurs approuvés : <b>{overview.approvedProviderCount}</b> · événements vidéo comptabilisés : <b>{numberFormat.format(overview.acceptedVideoEvents)}</b> · états démarrée / terminée / validée / refusée / annulée : <b>{numberFormat.format(overview.videoAdStates.started)} / {numberFormat.format(overview.videoAdStates.completed)} / {numberFormat.format(overview.videoAdStates.validated)} / {numberFormat.format(overview.videoAdStates.rejected)} / {numberFormat.format(overview.videoAdStates.cancelled)}</b> · paiements réels : <b>désactivés</b></span></div>
            {mfaStatus && <section className={`secure-admin-step-up${mfaStatus.stepUpRequired ? ' is-required' : ''}`} aria-labelledby="step-up-title">
              <div className="secure-admin-step-up__copy"><ShieldCheck size={18}/><div><h2 id="step-up-title">Sécurité administrateur</h2><p>MFA {mfaStatus.enabled ? 'activée' : 'inactive'} · {mfaStatus.availableRecoveryCodes} code(s) de secours restant(s). Les écritures sensibles exigent une confirmation récente.</p></div></div>
              {mfaStatus.stepUpRequired ? <form className="secure-admin-step-up__form" onSubmit={submitStepUp}>
                <label htmlFor="admin-step-up-code">{stepUpRecoveryMode ? 'Code de secours' : 'Nouveau code TOTP'}</label>
                <input id="admin-step-up-code" type="text" inputMode={stepUpRecoveryMode ? 'text' : 'numeric'} autoComplete={stepUpRecoveryMode ? 'off' : 'one-time-code'} pattern={stepUpRecoveryMode ? '[A-Fa-f0-9 -]{32,39}' : '[0-9]{6}'} minLength={stepUpRecoveryMode ? 32 : 6} maxLength={stepUpRecoveryMode ? 39 : 6} value={stepUpCode} onChange={(event) => setStepUpCode(event.target.value)} required />
                <button type="submit" className="lb-admin-button lb-admin-button--primary" disabled={busy || !stepUpCode.trim()}>{busy ? 'Vérification…' : 'Confirmer pour 5 minutes'}</button>
                <button type="button" className="mfa-mode-toggle" onClick={() => { setStepUpRecoveryMode((value) => !value); setStepUpCode(''); }}>{stepUpRecoveryMode ? 'Utiliser TOTP' : 'Utiliser un code de secours'}</button>
              </form> : <span className="secure-admin-step-up__fresh"><CheckCircle2 size={14}/> Vérification récente valide</span>}
            </section>}
            <div className="lb-admin-kpis">
              <article><span><Trophy size={16}/></span><small>Cycle courant</small><strong>{overview.current ? `#${String(overview.current.cycleNumber).padStart(4, '0')}` : '—'}</strong><em>{overview.current?.phase ?? 'Aucun cycle ouvert'}</em></article>
              <article><span><Users size={16}/></span><small>Vidéos comptées · base serveur</small><strong>{numberFormat.format(overview.current?.validatedAds ?? 0)}</strong><em>Objectif fixe : 1 500 000</em></article>
              <article><span><WalletCards size={16}/></span><small>Budget modélisé</small><strong>{euro(overview.currentFunding?.requiredCents ?? 346500)}</strong><em>Disponibilité contrôlée par cycle ci-dessous</em></article>
              <article><span><LockKeyhole size={16}/></span><small>Rôle de session</small><strong>ADMIN</strong><em>Contrôle serveur · cookie HttpOnly</em></article>
            </div>

            <section className="secure-admin-card secure-admin-users">
              <div className="lb-admin-card__heading"><div><div className="lb-eyebrow"><Users size={13}/> COMPTES PERSISTANTS</div><h2>Utilisateurs · lecture seule</h2><p>{numberFormat.format(adminUsers?.total ?? 0)} compte(s) en base. Les adresses e-mail et données d’authentification ne sont pas renvoyées par cet endpoint; aucune modification de compte n’est proposée.</p></div></div>
              {!adminUsers?.users.length ? <p className="secure-admin-empty">Aucun compte persistant à afficher.</p> : <div className="lb-admin-ranking-wrap"><table className="lb-admin-table secure-admin-users-table"><thead><tr><th>PSEUDO</th><th>RÔLE</th><th>ÉTAT</th><th>CRÉÉ LE</th><th>VIDÉOS VALIDÉES</th></tr></thead><tbody>{adminUsers.users.map((item) => <tr key={item.id}><td>{item.pseudonym}</td><td>{item.role}</td><td>{item.state}</td><td>{date(item.createdAt)}</td><td>{numberFormat.format(item.validatedVideos)}</td></tr>)}</tbody></table></div>}
              {adminUsers?.hasMore && <div className="secure-admin-users__more"><span>Affichage de {numberFormat.format(adminUsers.users.length)} sur {numberFormat.format(adminUsers.total)} comptes.</span><button type="button" className="lb-admin-button" onClick={loadMoreUsers} disabled={busy}>Charger les comptes plus anciens</button></div>}
            </section>

            <section className="secure-admin-card secure-admin-privacy">
              <div className="lb-admin-card__heading"><div><div className="lb-eyebrow"><ShieldCheck size={13}/> DROITS DES PERSONNES · REVUE ENREGISTRÉE</div><h2>Demandes de clôture de compte</h2><p>Chaque décision nécessite une justification. L’administrateur qui exécute la clôture doit être différent de celui qui l’a approuvée; l’exécution est bloquée si les éléments conservés n’ont pas été confirmés. Les durées de conservation restent à valider par le responsable compétent.</p></div></div>
              {!privacyRequests.length ? <p className="secure-admin-empty">Aucune demande de clôture en attente ou récente.</p> : <div className="secure-admin-privacy__list">{privacyRequests.map((request) => <article className="secure-admin-privacy__item" key={request.id}>
                <div className="secure-admin-privacy__heading"><div><span className="lb-eyebrow">{request.status === 'pending' ? 'À EXAMINER' : request.status === 'in_review' ? 'REVUE EN COURS' : request.status === 'approved' ? 'APPROUVÉE · ACTION SÉPARÉE' : request.status === 'completed' ? 'CLÔTURE EFFECTUÉE' : request.status === 'rejected' ? 'REFUSÉE' : 'RETIRÉE'}</span><h3>{request.pseudonym || 'Compte fermé'} <small>· {request.userId}</small></h3><p>Soumise {date(request.submittedAt)} · modifiée {date(request.updatedAt)}</p></div><span className={`secure-admin-privacy__status is-${request.status}`}>{request.status.replace('_', ' ')}</span></div>
                <dl className="secure-admin-privacy__impact">
                  <div><dt>Cycles actifs</dt><dd>{request.impact.activeRankingCycles}</dd></div><div><dt>Contestation(s)</dt><dd>{request.impact.unresolvedDisputes} ouvertes · {request.impact.totalDisputes} au total</dd></div><div><dt>Récompenses dues</dt><dd>{request.impact.unsettledPayoutCount} · {euro(request.impact.unsettledPayoutCents)}</dd></div><div><dt>Déjà payées</dt><dd>{euro(request.impact.previouslyPaidPayoutCents)}</dd></div><div><dt>Écritures revenu</dt><dd>{request.impact.retainedRevenueEntryCount}</dd></div><div><dt>Historique récompenses</dt><dd>{request.impact.retainedPayoutHistoryCount}</dd></div><div><dt>Entrées d’audit</dt><dd>{request.impact.retainedAuditRecordCount}</dd></div><div><dt>Lignes de classement archivées</dt><dd>{request.impact.rankingSnapshotRows}</dd></div>
                </dl>
                {request.events.slice(-4).map((event, index) => <p className="secure-admin-privacy__event" key={`${event.action}-${index}`}>{date(event.createdAt)} · {event.action} · {event.reason}</p>)}
                {(request.status === 'pending' || request.status === 'in_review' || request.status === 'approved') && <>
                  <label className="secure-admin-privacy__reason">Justification (12 caractères minimum)<textarea rows={2} maxLength={1000} value={privacyReviewReasons[request.id] ?? ''} onChange={(event) => setPrivacyReviewReasons((current) => ({ ...current, [request.id]: event.target.value }))} placeholder="Expliquer l’examen, la décision ou la vérification des obligations de conservation." /></label>
                  <div className="secure-admin-privacy__actions">
                    {request.status === 'pending' && <button type="button" className="lb-admin-button" onClick={() => void reviewPrivacyRequest(request, 'in_review')} disabled={busy}>Commencer la revue</button>}
                    {(request.status === 'pending' || request.status === 'in_review') && <><button type="button" className="lb-admin-button lb-admin-button--primary" onClick={() => void reviewPrivacyRequest(request, 'approved')} disabled={busy}>Approuver la clôture</button><button type="button" className="lb-admin-button" onClick={() => void reviewPrivacyRequest(request, 'rejected')} disabled={busy}>Refuser</button></>}
                    {request.status === 'approved' && <>
                      <label className="secure-admin-privacy__acknowledgement"><input type="checkbox" checked={privacyAcknowledgements[request.id] ?? false} onChange={(event) => setPrivacyAcknowledgements((current) => ({ ...current, [request.id]: event.target.checked }))} /><span>J’ai vérifié les effets ci-dessus et confirme que ces écritures restent conservées. Les durées applicables ont été examinées séparément.</span></label>
                      <button type="button" className="lb-admin-button lb-admin-button--danger" onClick={() => void completePrivacyRequest(request)} disabled={busy || !privacyAcknowledgements[request.id]}>Confirmer et clôturer le compte</button>
                    </>}
                  </div>
                </>}
              </article>)}</div>}
            </section>

            <section className="secure-admin-card secure-admin-finance">
              <div className="lb-admin-card__heading"><div><div className="lb-eyebrow"><WalletCards size={13}/> REGISTRE FINANCIER CONTRÔLÉ</div><h2>Revenus, encaissements et récompenses</h2><p>Estimé ≠ confirmé ≠ encaissé. Seuls les encaissements rapprochés avec preuve référencée et approuvés indépendamment alimentent le solde disponible.</p></div></div>
              <div className="secure-admin-kpis">
                {(financial?.revenueTotals ?? []).map((total) => <div key={total.currencyCode}><span>Estimé · {total.currencyCode}</span><strong>{currency(total.estimatedMinorUnits, total.currencyCode)}</strong></div>)}
                {(financial?.revenueTotals ?? []).map((total) => <div key={`confirmed-${total.currencyCode}`}><span>Confirmé · {total.currencyCode}</span><strong>{currency(total.confirmedMinorUnits, total.currencyCode)}</strong></div>)}
                {(financial?.revenueTotals ?? []).map((total) => <div key={`collected-${total.currencyCode}`}><span>Encaissé vérifié · {total.currencyCode}</span><strong>{currency(total.collectedMinorUnits, total.currencyCode)}</strong></div>)}
                {!financial?.revenueTotals.length && <div><span>Registre revenu</span><strong>Aucune écriture</strong></div>}
                <div><span>Paiements réels</span><strong>Désactivés</strong></div>
              </div>
              <p className="secure-admin-empty">Les estimations et confirmations proviennent exclusivement des écritures en base. Le statut « encaissé » n’est jamais déduit d’une estimation, d’une confirmation ou d’un solde historique.</p>
            </section>

            {financial && <>
              <section className="secure-admin-card secure-admin-finance">
                <div className="lb-admin-card__heading"><div><div className="lb-eyebrow">REGISTRE FOURNISSEURS</div><h2>État d’autorisation</h2><p>Une ligne en base ne signifie pas qu’un adaptateur compatible est configuré. Aucun fournisseur n’est connecté par ce travail.</p></div></div>
                {!financial.providers.length ? <p className="secure-admin-empty">Aucun fournisseur n’est enregistré.</p> : <div className="secure-admin-list">{financial.providers.map((provider) => <article className="secure-admin-event" key={provider.id}><div className="secure-admin-dispute__top"><strong>{provider.name}</strong><span>{provider.state}</span></div><p>Approbation administrative : {date(provider.approvedAt)} · trafic récompensé : {date(provider.rewardedTrafficAuthorizedAt)} · récompenses monétaires : {date(provider.cashRewardsAuthorizedAt)}</p></article>)}</div>}
              </section>

              {financial.alerts.length > 0 && <section className="secure-admin-card secure-admin-finance-alerts" aria-label="Alertes financières">
                <div className="lb-admin-card__heading"><div><div className="lb-eyebrow"><CircleAlert size={13}/> ALERTES À EXAMINER</div><h2>{numberFormat.format(financial.alerts.length)} alerte(s) de rapprochement</h2></div></div>
                <div className="secure-admin-list">{financial.alerts.map((alert, index) => <p className="secure-admin-event__review" role="alert" key={`${alert.code}-${alert.reconciliationId ?? alert.cycleNumber ?? index}`}><CircleAlert size={13}/><span>{alert.cycleNumber ? `Cycle #${alert.cycleNumber} · ` : ''}{alert.message}</span></p>)}</div>
              </section>}

              {financial.receiptReversals.length > 0 && <section className="secure-admin-card secure-admin-finance">
                <div className="lb-admin-card__heading"><div><div className="lb-eyebrow"><CircleAlert size={13}/> CONTREPASSATIONS · REVUE ADMIN</div><h2>Demandes de remboursement, rétrofacturation et reprise</h2><p>Chaque écriture est append-only. Les demandes en attente immobilisent le montant; une décision indépendante l’approuve ou le libère. Les récompenses déjà affectées ne sont jamais reprises automatiquement.</p></div></div>
                <div className="secure-admin-list">{financial.receiptReversals.map((item) => {
                  const selfReview = item.submittedByUserId === user.id || item.sourceSubmittedByUserId === user.id;
                  const sourceLabel = item.sourceKind === 'cycle' ? `cycle #${item.cycleNumber}` : 'pool global';
                  return <article className="secure-admin-event secure-admin-finance__reconciliation" key={item.id}>
                    <div className="secure-admin-dispute__top"><strong>{item.provider} · {sourceLabel} · {item.reversalType} · {euro(item.amountCents)}</strong><span>{item.decision ?? 'En attente de revue'}</span></div>
                    <p>Encaissement source <code>{item.sourceReference}</code> ({euro(item.sourceAmountCents)}) · référence de reprise <code>{item.externalReference}</code> · déclaré par {item.submittedBy} le {date(item.submittedAt)}.</p>
                    <p>Justification : {item.reason}{item.reviewReason ? ` · Décision de ${item.reviewer} le ${date(item.reviewedAt)} : ${item.reviewReason}` : ''}</p>
                    {!item.decision && <div className="secure-admin-finance__review"><input value={reversalReviewReasons[item.id] ?? ''} onChange={(event) => setReversalReviewReasons((old) => ({ ...old, [item.id]: event.target.value }))} placeholder="Motif de revue obligatoire (8 à 240 caractères)" maxLength={240} aria-label={`Motif de revue de la contrepassation ${item.externalReference}`}/><button type="button" disabled={busy || selfReview || (reversalReviewReasons[item.id] ?? '').trim().length < 8} onClick={() => reviewReceiptReversal(item, 'approved')}><CheckCircle2 size={13}/> Approuver</button><button type="button" disabled={busy || selfReview || (reversalReviewReasons[item.id] ?? '').trim().length < 8} onClick={() => reviewReceiptReversal(item, 'rejected')}>Rejeter</button>{selfReview && <small>Le déclarant de l’encaissement source ou de la reprise ne peut pas la valider.</small>}</div>}
                  </article>;
                })}</div>
              </section>}

              <section className="secure-admin-card secure-admin-finance">
                <div className="lb-admin-card__heading"><div><div className="lb-eyebrow">CYCLE · FONDS VALIDÉS</div><h2>Disponibilité et récompenses</h2><p>Les récompenses conservent le barème TAKECASH existant. « Financé » signifie réservé dans le registre; aucun paiement n’est exécuté.</p></div></div>
                {!financial.cycles.length ? <p className="secure-admin-empty">Aucun cycle persisté; aucun fonds ne peut être affecté.</p> : <div className="lb-admin-ranking-wrap"><table className="lb-admin-table secure-admin-finance-table"><thead><tr><th>CYCLE</th><th>ÉTAT</th><th>ENCAISSÉ VÉRIFIÉ</th><th>DISPONIBLE</th><th>RÉCOMPENSES EN ATTENTE</th><th>FINANCÉ</th><th>PAYÉ</th><th>ACTION</th></tr></thead><tbody>{financial.cycles.map((cycle) => <tr key={cycle.contestId}><td>#{cycle.cycleNumber}</td><td>{cycle.phase}</td><td>{euro(cycle.collectedCents)}</td><td>{euro(cycle.availableCents)}</td><td>{euro(cycle.waitingCents)}</td><td>{euro(cycle.fundedCents)}</td><td>{euro(cycle.paidCents)}</td><td>{cycle.canFundRewards ? <div className="secure-admin-finance__fund"><input value={fundingReasons[cycle.contestId] ?? ''} onChange={(event) => setFundingReasons((old) => ({ ...old, [cycle.contestId]: event.target.value }))} aria-label={`Motif d’affectation cycle ${cycle.cycleNumber}`} placeholder="Motif (8 caractères min.)" maxLength={240}/><button type="button" disabled={busy || (fundingReasons[cycle.contestId] ?? '').trim().length < 8} onClick={() => fundRewards(cycle)}>Réserver</button></div> : <span className="secure-admin-finance__muted">{cycle.phase !== 'finalized' ? 'Après finalisation' : cycle.waitingCents === 0 ? 'Aucune attente' : 'Fonds insuffisants'}</span>}</td></tr>)}</tbody></table></div>}
              </section>

              <section className="secure-admin-card secure-admin-finance">
                <div className="lb-admin-card__heading"><div><div className="lb-eyebrow"><WalletCards size={13}/> POOL GLOBAL VÉRIFIÉ · AMORÇAGE</div><h2>Fonds disponibles avant l’ouverture d’un cycle</h2><p>Le pool est indépendant d’un cycle source : il accepte des recettes publicitaires réellement encaissées avant TAKECASH ou hors d’un cycle existant. Chaque somme doit être rapprochée d’une preuve examinée puis approuvée par un autre administrateur.</p></div></div>
                <div className="secure-admin-finance__summary">
                  <div><span>Budget exigé par cycle</span><strong>{euro(financial.fundingPool.requiredCents)}</strong></div>
                  <div><span>Encaissements approuvés</span><strong>{euro(financial.fundingPool.collectedCents)}</strong></div>
                  <div><span>Déjà réservés</span><strong>{euro(financial.fundingPool.reservedCents)}</strong></div>
                  <div><span>Disponibles pour un cycle</span><strong>{euro(financial.fundingPool.availableCents)}</strong></div>
                </div>
                <p className="secure-admin-event__review"><CircleAlert size={13}/><span>Seuls les encaissements EUR réels, documentés et indépendamment approuvés sont comptés. Les montants estimés ou confirmés mais non reçus, les preuves non examinées, et les montants déjà réservés sont exclus. L’application ne téléverse pas ni n’inspecte le fichier : la personne qui valide doit consulter la preuve originale hors de TAKECASH. Aucun compte bancaire ou fournisseur n’est connecté.</span></p>
                <form className="secure-admin-finance__form" onSubmit={submitFundingPoolReconciliation}>
                  <label><span>Fournisseur publicitaire déjà autorisé</span><select value={fundingPoolForm.providerId} onChange={(event) => setFundingPoolForm((old) => ({ ...old, providerId: event.target.value }))} required><option value="">Sélectionner un fournisseur</option>{financial.providers.filter((provider) => provider.approvedAt && provider.rewardedTrafficAuthorizedAt && provider.cashRewardsAuthorizedAt).map((provider) => <option value={provider.id} key={provider.id}>{provider.name} · {provider.state}</option>)}</select></label>
                  <label><span>Montant réellement encaissé · centimes EUR</span><input type="number" min="1" step="1" inputMode="numeric" value={fundingPoolForm.amountCents} onChange={(event) => setFundingPoolForm((old) => ({ ...old, amountCents: event.target.value }))} placeholder="Ex. 346500" required /></label>
                  <label><span>Référence unique de l’encaissement</span><input value={fundingPoolForm.externalReference} onChange={(event) => setFundingPoolForm((old) => ({ ...old, externalReference: event.target.value }))} maxLength={200} autoComplete="off" required /></label>
                  <label><span>Référence d’archive de la preuve</span><input value={fundingPoolForm.evidenceReference} onChange={(event) => setFundingPoolForm((old) => ({ ...old, evidenceReference: event.target.value }))} maxLength={500} required /></label>
                  <label><span>SHA-256 du fichier justificatif</span><input value={fundingPoolForm.evidenceSha256} onChange={(event) => setFundingPoolForm((old) => ({ ...old, evidenceSha256: event.target.value }))} minLength={64} maxLength={64} pattern="[a-fA-F0-9]{64}" autoComplete="off" required /></label>
                  <label className="secure-admin-finance__full"><span>Note sur la preuve (8 à 240 caractères)</span><input value={fundingPoolForm.evidenceReason} onChange={(event) => setFundingPoolForm((old) => ({ ...old, evidenceReason: event.target.value }))} minLength={8} maxLength={240} required /></label>
                  <button type="submit" className="lb-admin-button lb-admin-button--primary" disabled={busy || !financial.providers.some((provider) => provider.approvedAt && provider.rewardedTrafficAuthorizedAt && provider.cashRewardsAuthorizedAt)}><FileText size={14}/> Soumettre à la revue indépendante</button>
                </form>
                {!financial.providers.some((provider) => provider.approvedAt && provider.rewardedTrafficAuthorizedAt && provider.cashRewardsAuthorizedAt) && <p className="secure-admin-empty">Aucun fournisseur précédemment approuvé n’est enregistré. Aucun fonds ne peut être déclaré à ce stade; n’utilise pas de montant fictif.</p>}
                {!financial.fundingPool.reconciliations.length ? <p className="secure-admin-empty">Aucun encaissement n’a encore été soumis au pool global.</p> : <div className="secure-admin-list">{financial.fundingPool.reconciliations.map((item) => {
                  const evidenceForm = poolEvidenceForms[item.id] ?? { evidenceReference: '', evidenceSha256: '', reason: '', idempotencyKey: '' };
                  const selfReview = item.submittedByUserId === user.id || item.evidenceSubmittedByUserId === user.id;
                  return <article className="secure-admin-event secure-admin-finance__reconciliation" key={item.id}>
                    <div className="secure-admin-dispute__top"><strong>{item.provider} · pool global · {euro(item.amountCents)}</strong><span>{item.decision ?? 'En attente de revue'}</span></div>
                    <p>Référence : <code>{item.externalReference}</code> · soumis par {item.submittedBy} le {date(item.submittedAt)} · dernière preuve r{item.evidenceRevision}, fournie par {item.evidenceSubmittedBy} le {date(item.evidenceSubmittedAt)}.</p>
                    <p>Justificatif : <code>{item.evidenceReference}</code> · SHA-256 <code>{item.evidenceSha256.slice(0, 16)}…</code> · {item.evidenceRevisionReason}</p>
                    <p>Réservé à des cycles : {euro(item.reservedCents)} · encore disponible : {euro(item.availableCents)} · contrepassé approuvé : {euro(item.reversedCents)} · en revue : {euro(item.pendingReversalCents)}{item.reviewReason ? ` · décision de ${item.reviewer} le ${date(item.reviewedAt)} : ${item.reviewReason}` : ''}</p>
                    {item.decision === 'approved' && renderReceiptReversalForm('funding_pool', item.id, item.amountCents, item.reversedCents, item.pendingReversalCents)}
                    {!item.decision && <div className="secure-admin-finance__review"><input value={poolReviewReasons[item.id] ?? ''} onChange={(event) => setPoolReviewReasons((old) => ({ ...old, [item.id]: event.target.value }))} placeholder="Motif obligatoire (8 à 240 caractères)" maxLength={240} aria-label={`Motif de revue du pool ${item.externalReference}`}/><button type="button" disabled={busy || selfReview || (poolReviewReasons[item.id] ?? '').trim().length < 8} onClick={() => reviewFundingPool(item, 'approved')}><CheckCircle2 size={13}/> Approuver preuve</button><button type="button" disabled={busy || selfReview || (poolReviewReasons[item.id] ?? '').trim().length < 8} onClick={() => reviewFundingPool(item, 'rejected')}>Rejeter</button>{selfReview && <small>La revue doit être faite par un autre administrateur.</small>}</div>}
                    {item.decision !== 'approved' && <div className="secure-admin-finance__evidence"><strong>Ajouter une version de preuve</strong><input value={evidenceForm.evidenceReference} onChange={(event) => { const current = poolEvidenceForms[item.id] ?? { ...evidenceForm, idempotencyKey: newIdempotencyKey() }; setPoolEvidenceForms((old) => ({ ...old, [item.id]: { ...current, evidenceReference: event.target.value } })); }} placeholder="Nouvelle référence d’archive" maxLength={500}/><input value={evidenceForm.evidenceSha256} onChange={(event) => { const current = poolEvidenceForms[item.id] ?? { ...evidenceForm, idempotencyKey: newIdempotencyKey() }; setPoolEvidenceForms((old) => ({ ...old, [item.id]: { ...current, evidenceSha256: event.target.value } })); }} placeholder="SHA-256 du nouveau fichier" minLength={64} maxLength={64} pattern="[a-fA-F0-9]{64}"/><input value={evidenceForm.reason} onChange={(event) => { const current = poolEvidenceForms[item.id] ?? { ...evidenceForm, idempotencyKey: newIdempotencyKey() }; setPoolEvidenceForms((old) => ({ ...old, [item.id]: { ...current, reason: event.target.value } })); }} placeholder="Motif de révision (8 caractères minimum)" minLength={8} maxLength={240}/><button type="button" disabled={busy || evidenceForm.reason.trim().length < 8} onClick={() => submitFundingPoolEvidenceRevision(item)}><FileText size={13}/> Ajouter une révision</button></div>}
                  </article>;
                })}</div>}
              </section>

              <section className="secure-admin-card secure-admin-finance">
                <div className="lb-admin-card__heading"><div><div className="lb-eyebrow"><FileText size={13}/> RAPPROCHEMENT PAR CYCLE EXISTANT</div><h2>Déclarer un encaissement à contrôler</h2><p>Ce registre historique rattache un encaissement à un cycle existant. Pour financer l’ouverture du prochain cycle, utilise le pool global ci-dessus.</p></div></div>
                <p className="secure-admin-event__review"><CircleAlert size={13}/><span>Le justificatif n’est pas téléversé ni inspecté par l’application : indique son emplacement d’archive et l’empreinte du fichier original. La revue humaine doit consulter la preuve réelle hors de TAKECASH. Une empreinte seule ne prouve pas un encaissement.</span></p>
                <form className="secure-admin-finance__form" onSubmit={submitReconciliation}>
                  <label><span>Cycle</span><select value={reconciliationForm.contestId} onChange={(event) => setReconciliationForm((old) => ({ ...old, contestId: event.target.value }))} required><option value="">Sélectionner un cycle</option>{financial.cycles.map((cycle) => <option value={cycle.contestId} key={cycle.contestId}>Cycle #{cycle.cycleNumber} · {cycle.phase}</option>)}</select></label>
                  <label><span>Fournisseur déjà autorisé</span><select value={reconciliationForm.providerId} onChange={(event) => setReconciliationForm((old) => ({ ...old, providerId: event.target.value }))} required><option value="">Sélectionner un fournisseur</option>{financial.providers.filter((provider) => provider.approvedAt && provider.rewardedTrafficAuthorizedAt && provider.cashRewardsAuthorizedAt).map((provider) => <option value={provider.id} key={provider.id}>{provider.name} · {provider.state}</option>)}</select></label>
                  <label><span>Montant encaissé · centimes EUR</span><input type="number" min="1" step="1" inputMode="numeric" value={reconciliationForm.amountCents} onChange={(event) => setReconciliationForm((old) => ({ ...old, amountCents: event.target.value }))} placeholder="Ex. 346500" required /></label>
                  <label><span>Référence unique du versement</span><input value={reconciliationForm.externalReference} onChange={(event) => setReconciliationForm((old) => ({ ...old, externalReference: event.target.value }))} maxLength={200} autoComplete="off" required /></label>
                  <label><span>Référence d’archive du justificatif</span><input value={reconciliationForm.evidenceReference} onChange={(event) => setReconciliationForm((old) => ({ ...old, evidenceReference: event.target.value }))} maxLength={500} required /></label>
                  <label><span>SHA-256 du fichier justificatif</span><input value={reconciliationForm.evidenceSha256} onChange={(event) => setReconciliationForm((old) => ({ ...old, evidenceSha256: event.target.value }))} minLength={64} maxLength={64} pattern="[a-fA-F0-9]{64}" autoComplete="off" required /></label>
                  <label className="secure-admin-finance__full"><span>Note sur la preuve jointe (8 à 240 caractères)</span><input value={reconciliationForm.evidenceReason} onChange={(event) => setReconciliationForm((old) => ({ ...old, evidenceReason: event.target.value }))} minLength={8} maxLength={240} required /></label>
                  <button type="submit" className="lb-admin-button lb-admin-button--primary" disabled={busy || !financial.cycles.length || !financial.providers.some((provider) => provider.approvedAt && provider.rewardedTrafficAuthorizedAt && provider.cashRewardsAuthorizedAt)}><FileText size={14}/> Envoyer en attente de revue</button>
                </form>
                {!financial.providers.some((provider) => provider.approvedAt && provider.rewardedTrafficAuthorizedAt && provider.cashRewardsAuthorizedAt) && <p className="secure-admin-empty">Aucun fournisseur déjà approuvé n’est enregistré. Aucune intégration n’est activée; ne saisis pas de données fictives.</p>}
              </section>

              <section className="secure-admin-card secure-admin-finance">
                <div className="lb-admin-card__heading"><div><div className="lb-eyebrow">RÉPARTITION FOURNISSEUR · CYCLE</div><h2>Origine des revenus en base</h2><p>Conversions validées et revenus par fournisseur/cycle; les montants restent séparés par devise et par étape.</p></div></div>
                {!financial.providerCycle.length ? <p className="secure-admin-empty">Aucun revenu ou événement validé par fournisseur n’est enregistré.</p> : <div className="lb-admin-ranking-wrap"><table className="lb-admin-table secure-admin-finance-table"><thead><tr><th>CYCLE</th><th>FOURNISSEUR</th><th>VIDÉOS VALIDÉES</th><th>ESTIMÉ</th><th>CONFIRMÉ</th><th>ENCAISSÉ APPROUVÉ</th></tr></thead><tbody>{financial.providerCycle.map((row) => <tr key={`${row.contestId}-${row.providerId}-${row.currencyCode}`}><td>#{row.cycleNumber}</td><td>{row.provider}</td><td>{numberFormat.format(row.validatedVideos)}</td><td>{currency(row.estimatedMinorUnits, row.currencyCode)}</td><td>{currency(row.confirmedMinorUnits, row.currencyCode)}</td><td>{currency(row.collectedMinorUnits, row.currencyCode)}</td></tr>)}</tbody></table></div>}
              </section>

              <section className="secure-admin-card secure-admin-finance">
                <div className="lb-admin-card__heading"><div><div className="lb-eyebrow">HISTORIQUE DE RAPPROCHEMENT</div><h2>Preuves, décisions et révisions</h2><p>Une décision s’applique à une version précise du justificatif. Le créateur de l’opération et l’auteur de la preuve ne peuvent pas la valider.</p></div></div>
                {!financial.reconciliations.length ? <p className="secure-admin-empty">Aucun encaissement soumis à ce jour.</p> : <div className="secure-admin-list">{financial.reconciliations.map((item) => {
                  const evidenceForm = evidenceForms[item.id] ?? { evidenceReference: '', evidenceSha256: '', reason: '', idempotencyKey: '' };
                  const selfReview = item.submittedByUserId === user.id || item.evidenceSubmittedByUserId === user.id;
                  return <article className="secure-admin-event secure-admin-finance__reconciliation" key={item.id}>
                    <div className="secure-admin-dispute__top"><strong>{item.provider} · cycle #{item.cycleNumber} · {euro(item.amountCents)}</strong><span>{item.decision ?? 'En attente de revue'}</span></div>
                    <p>Référence : <code>{item.externalReference}</code> · soumis par {item.submittedBy} le {date(item.submittedAt)} · dernière preuve r{item.evidenceRevision}, fournie par {item.evidenceSubmittedBy} le {date(item.evidenceSubmittedAt)}.</p>
                    <p>Justificatif : <code>{item.evidenceReference}</code> · SHA-256 <code>{item.evidenceSha256.slice(0, 16)}…</code> · {item.evidenceRevisionReason}</p>
                    {item.decision === 'approved' && <><p>Montant net reconnu : {euro(item.netAmountCents)} · contrepassé approuvé : {euro(item.reversedCents)} · demandes en revue : {euro(item.pendingReversalCents)}.</p>{renderReceiptReversalForm('cycle', item.id, item.amountCents, item.reversedCents, item.pendingReversalCents)}</>}
                    {item.reviewReason && <p>Décision de {item.reviewer} le {date(item.reviewedAt)} : {item.reviewReason}</p>}
                    {!item.decision && <div className="secure-admin-finance__review"><input value={reviewReasons[item.id] ?? ''} onChange={(event) => setReviewReasons((old) => ({ ...old, [item.id]: event.target.value }))} placeholder="Motif obligatoire (8 à 240 caractères)" maxLength={240} aria-label={`Motif de revue ${item.externalReference}`}/><button type="button" disabled={busy || selfReview || (reviewReasons[item.id] ?? '').trim().length < 8} onClick={() => reviewReconciliation(item, 'approved')}><CheckCircle2 size={13}/> Valider preuve</button><button type="button" disabled={busy || selfReview || (reviewReasons[item.id] ?? '').trim().length < 8} onClick={() => reviewReconciliation(item, 'rejected')}>Rejeter</button>{selfReview && <small>La revue doit être faite par un autre administrateur.</small>}</div>}
                    {item.decision !== 'approved' && <div className="secure-admin-finance__evidence"><strong>Ajouter une version du justificatif</strong><input value={evidenceForm.evidenceReference} onChange={(event) => { const current = evidenceForms[item.id] ?? { ...evidenceForm, idempotencyKey: newIdempotencyKey() }; setEvidenceForms((old) => ({ ...old, [item.id]: { ...current, evidenceReference: event.target.value } })); }} placeholder="Nouvelle référence d’archive" maxLength={500}/><input value={evidenceForm.evidenceSha256} onChange={(event) => { const current = evidenceForms[item.id] ?? { ...evidenceForm, idempotencyKey: newIdempotencyKey() }; setEvidenceForms((old) => ({ ...old, [item.id]: { ...current, evidenceSha256: event.target.value } })); }} placeholder="SHA-256 du nouveau fichier" minLength={64} maxLength={64} pattern="[a-fA-F0-9]{64}"/><input value={evidenceForm.reason} onChange={(event) => { const current = evidenceForms[item.id] ?? { ...evidenceForm, idempotencyKey: newIdempotencyKey() }; setEvidenceForms((old) => ({ ...old, [item.id]: { ...current, reason: event.target.value } })); }} placeholder="Motif de révision (8 caractères minimum)" minLength={8} maxLength={240}/><button type="button" disabled={busy || evidenceForm.reason.trim().length < 8} onClick={() => submitEvidenceRevision(item)}><FileText size={13}/> Ajouter une révision</button></div>}
                  </article>;
                })}</div>}
              </section>

              <section className="secure-admin-card secure-admin-finance">
                <div className="lb-admin-card__heading"><div><div className="lb-eyebrow">HISTORIQUE DES MODIFICATIONS</div><h2>Toutes les versions des justificatifs</h2><p>Chaque version et chaque décision restent conservées; la preuve référencée doit être examinée hors plateforme.</p></div></div>
                {!financial.evidenceHistory.length ? <p className="secure-admin-empty">Aucune version de justificatif enregistrée.</p> : <div className="secure-admin-audit">{financial.evidenceHistory.map((evidence) => {
                  const review = financial.reviews.find((entry) => entry.evidenceId === evidence.id);
                  return <article key={evidence.id}><strong>Cycle #{evidence.cycleNumber} · version {evidence.revision} · {review?.decision ?? 'en attente'}</strong><p>{evidence.evidenceReference} · SHA-256 {evidence.evidenceSha256.slice(0, 16)}… · {evidence.revisionReason}{review ? ` · décision : ${review.reason}` : ''}</p><small>{date(evidence.submittedAt)} · preuve par {evidence.submittedBy}{review ? ` · revue par ${review.reviewer} le ${date(review.reviewedAt)}` : ''}</small></article>;
                })}</div>}
              </section>

              <section className="secure-admin-card secure-admin-finance">
                <div className="lb-admin-card__heading"><div><div className="lb-eyebrow">JOURNAL FINANCIER</div><h2>Historique des opérations</h2><p>Écritures, rapprochements, décisions et allocations chargés depuis la base serveur.</p></div></div>
                {!financial.operations.length ? <p className="secure-admin-empty">Aucune opération financière en base.</p> : <div className="secure-admin-audit">{financial.operations.map((operation) => <article key={operation.id}><strong>{operation.operation} · {operation.provider} · {operation.cycleNumber === null ? 'pool global' : `cycle #${operation.cycleNumber}`}</strong><p>{operation.amountMinorUnits === null || !operation.currencyCode ? '—' : currency(operation.amountMinorUnits, operation.currencyCode)} · {operation.reference}{operation.reason ? ` · ${operation.reason}` : ''}</p><small>{operation.stage} · {operation.state} · {date(operation.occurredAt)}</small></article>)}</div>}
              </section>
            </>}

            <section className="secure-admin-card">
              <div className="lb-admin-card__heading"><div><div className="lb-eyebrow">CYCLE EN COURS</div><h2>{overview.current ? `Classement #${String(overview.current.cycleNumber).padStart(4, '0')}` : 'Aucun cycle actif'}</h2><p>{overview.current ? `Échéance 1 500 000 vidéos · revue de 24 h après objectif. Début ${date(overview.current.startedAt)}.` : 'Un administrateur peut ouvrir le prochain cycle après vérification de 3 465,00 € réellement encaissés, rapprochés, prouvés, approuvés indépendamment et disponibles dans le pool global.'}</p></div></div>
              <div className="secure-admin-actions">
                {!overview.current && <button type="button" className="lb-admin-button lb-admin-button--primary" onClick={startCycle} disabled={busy}>{overview.history.length ? `Démarrer le cycle #${String(Math.max(...overview.history.map((cycle) => cycle.cycleNumber)) + 1).padStart(4, '0')}` : 'Démarrer le premier cycle'}</button>}
                <button type="button" className="lb-admin-button" onClick={finalizeDueCycles} disabled={busy}>Vérifier les cycles échus</button>
                <span>Aucune action ne génère d’activité publicitaire fictive ou ne déclenche un paiement.</span>
              </div>
            </section>

            {overview.current?.phase === 'provisional' && <section className="secure-admin-card secure-admin-finalization">
              <div className="lb-admin-card__heading"><div><div className="lb-eyebrow"><Clock3 size={13}/> REVUE HUMAINE EXPLICITE</div><h2>Approbation finale du cycle #{String(overview.current.cycleNumber).padStart(4, '0')}</h2><p>La fin des 24 heures ne clôt pas le classement automatiquement. Un administrateur doit examiner le snapshot et fournir un motif.</p></div></div>
              <div className="secure-admin-finalization__facts"><span>Fin de fenêtre : <b>{date(overview.current.reviewEndsAt)}</b></span><span>Contestations ouvertes : <b>{numberFormat.format(overview.unresolvedDisputeCount)}</b></span><span>Participants admissibles : <b>{numberFormat.format(overview.eligibleParticipantCount)} / 100 minimum</b></span><span>Dernière décision : <b>{overview.finalizationReview?.decision ?? 'Aucune'}</b></span></div>
              {overview.finalizationReview && <p className="secure-admin-finalization__review">Revue du {date(overview.finalizationReview.reviewedAt)} · {overview.finalizationReview.reviewer} · « {overview.finalizationReview.reason} »</p>}
              {overview.canCurrentReviewerApproveFinalization ? <div className="secure-admin-finalization__form"><label><span>Motif d’approbation obligatoire (8 à 240 caractères)</span><input value={finalizationReason} onChange={(event) => setFinalizationReason(event.target.value)} minLength={8} maxLength={240} placeholder="Décrivez les contrôles humains effectués." /></label><button type="button" className="lb-admin-button lb-admin-button--primary" onClick={approveFinalization} disabled={busy || finalizationReason.trim().length < 8}><CheckCircle2 size={14}/> Approuver le snapshot final</button></div>
                : <p className="secure-admin-empty">{overview.finalizationReviewerConflict
                  ? 'Tu as traité une contestation de ce cycle. Un autre administrateur actif doit approuver le snapshot.'
                  : 'Approbation indisponible : attendre la fin des 24 h, résoudre les contestations, réunir 100 participants et vérifier le snapshot provisoire.'}</p>}
            </section>}

            <section className="secure-admin-card">
              <div className="lb-admin-card__heading"><div><div className="lb-eyebrow">CLASSEMENT PERSISTANT</div><h2>Résultats actuels</h2><p>Égalités : horodatage serveur le plus ancien, puis identifiant utilisateur stable.</p></div></div>
              {!overview.rows.length ? <p className="secure-admin-empty">Aucune activité fournisseur validée n’est enregistrée.</p> : <div className="lb-admin-ranking-wrap"><table className="lb-admin-table lb-admin-ranking-table"><thead><tr><th>RANG</th><th>PSEUDO</th><th>VIDÉOS</th><th>BARÈME INDICATIF</th></tr></thead><tbody>{overview.rows.map((row) => <tr key={row.userId}><td>{row.position}</td><td>{row.pseudonym}</td><td>{numberFormat.format(row.validatedAds)}</td><td>{euro(row.rewardCents)}</td></tr>)}</tbody></table></div>}
            </section>

            <section className="secure-admin-card">
              <div className="lb-admin-card__heading"><div><div className="lb-eyebrow">REVUE HUMAINE</div><h2>Contestations</h2><p>Une contestation est conservée et traitée avec un motif opérateur.</p></div></div>
              {!overview.disputes.length ? <p className="secure-admin-empty">Aucune contestation persistante.</p> : <div className="secure-admin-list">{overview.disputes.map((dispute) => <article className="secure-admin-dispute" key={dispute.id}><div className="secure-admin-dispute__top"><strong>{dispute.reference} · cycle #{dispute.cycleNumber} · {dispute.pseudonym}</strong><span>{dispute.state}</span></div><p>{dispute.message}</p><small>{dispute.category} · reçue {date(dispute.createdAt)}</small>{!['resolved', 'rejected'].includes(dispute.state) && <div className="secure-admin-dispute__actions"><input value={resolutions[dispute.id] ?? ''} onChange={(event) => setResolutions((old) => ({ ...old, [dispute.id]: event.target.value }))} placeholder="Motif de décision (5 caractères minimum)" aria-label={`Motif de décision pour ${dispute.reference}`} maxLength={240}/><button type="button" disabled={busy || (resolutions[dispute.id] ?? '').trim().length < 5} onClick={() => resolveDispute(dispute, 'investigating')}>Enquêter</button><button type="button" disabled={busy || (resolutions[dispute.id] ?? '').trim().length < 5} onClick={() => resolveDispute(dispute, 'resolved')}>Résoudre</button><button type="button" disabled={busy || (resolutions[dispute.id] ?? '').trim().length < 5} onClick={() => resolveDispute(dispute, 'rejected')}>Rejeter</button></div>}</article>)}</div>}
            </section>

            <section className="secure-admin-card">
              <div className="lb-admin-card__heading"><div><div className="lb-eyebrow">JOURNAL APPEND-ONLY</div><h2>Événements et corrections traçables</h2><p>Les événements bruts/signatures ne sont pas exposés. Les corrections ajoutent une compensation sans modifier l’entrée d’origine.</p></div></div>
              {!events.length ? <p className="secure-admin-empty">Aucun événement. Un fournisseur n’est pas connecté.</p> : <div className="secure-admin-list">{events.map((item) => <article className="secure-admin-event" key={item.id}><div className="secure-admin-dispute__top"><strong>Vidéo · cycle #{item.cycleNumber ?? '—'} · {item.pseudonym}</strong><span>{item.state}{item.corrected ? ' · corrigé' : ''}{item.requiresHumanReview ? ' · revue humaine requise' : ''}</span></div><p>Fournisseur : {item.provider} · reçu {date(item.receivedAt)} · ID externe aperçu : <code>{item.externalEventIdPreview}</code></p>{item.requiresHumanReview > 0 && <p className="secure-admin-event__review" role="alert"><CircleAlert size={13}/><span>À examiner manuellement : {item.humanReviewReason || 'annulation fournisseur sans rapprochement automatique.'}</span></p>}{['validated', 'accepted'].includes(item.state) && item.correctionEventId && item.contestId && !item.corrected && <div className="secure-admin-dispute__actions"><input value={correctionReasons[item.id] ?? ''} onChange={(event) => setCorrectionReasons((old) => ({ ...old, [item.id]: event.target.value }))} placeholder="Motif obligatoire (8 caractères minimum)" aria-label={`Motif de correction pour ${item.externalEventIdPreview}`} maxLength={240}/><button type="button" disabled={busy || (correctionReasons[item.id] ?? '').trim().length < 8} onClick={() => correctEvent(item)}>Ajouter correction</button></div>}</article>)}</div>}
            </section>

            <section className="secure-admin-card secure-admin-security-log">
              <div className="lb-admin-card__heading"><div><div className="lb-eyebrow"><ShieldCheck size={13}/> JOURNAL DE SÉCURITÉ</div><h2>Connexions et alertes de compte</h2><p>Événements append-only, sans mot de passe, jeton, adresse e-mail ni adresse IP en clair. Les empreintes sont tronquées dans cette vue.</p></div></div>
              {!securityEvents.length ? <p className="secure-admin-empty">Aucun événement de sécurité enregistré.</p> : <div className="secure-admin-security-list">{securityEvents.map((item) => <article key={item.id} className={`secure-admin-security-event is-${item.severity}`}><span className="secure-admin-security-event__badge">{item.severity === 'critical' ? 'Critique' : item.severity === 'warning' ? 'À surveiller' : 'Info'}</span><div><strong>{item.eventType}</strong><p>{item.actorPseudonym || (item.actorUserId ? 'Compte supprimé' : 'Acteur non identifié')} · source {item.sourceHash ? item.sourceHash.slice(0, 12) : '—'} · navigateur {item.userAgentHash ? item.userAgentHash.slice(0, 12) : '—'}</p><small>{date(item.createdAt)} · requête {item.requestId.slice(0, 12)}</small></div></article>)}</div>}
            </section>

            <section className="secure-admin-card">
              <div className="lb-admin-card__heading"><div><div className="lb-eyebrow">AUDIT</div><h2>Dernières actions opérateur</h2><p>Motifs et identifiants de requête conservés en base ; pas de mot de passe, cookie ou payload partenaire.</p></div></div>
              {!audit.length ? <p className="secure-admin-empty">Aucune action journalisée.</p> : <div className="secure-admin-audit">{audit.map((entry) => <article key={entry.id}><strong>{entry.action}</strong><p>{entry.reason}</p><small>{date(entry.createdAt)} · {entry.actorPseudonym || 'Système'} · {entry.requestId.slice(0, 12)}</small></article>)}</div>}
            </section>
          </>
        )}
        <footer className="lb-admin-footer"><CircleAlert size={14}/><span>Aucune intégration ni paiement réel n’est connecté. Seuls les encaissements dotés d’une preuve examinée et approuvés indépendamment peuvent apparaître disponibles; aucune opération ne déclenche un paiement.</span><Link to="/app/classement">Voir le classement public</Link></footer>
      </div>
    </div>
  );
}
