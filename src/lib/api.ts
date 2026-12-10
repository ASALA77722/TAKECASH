export type PublicContest = {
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

export type PublicRankingRow = {
  position: number;
  pseudonym: string;
  validatedAds: number;
  rewardCents: number;
};

export type PublicLeaderboardResponse = {
  current: PublicContest | null;
  rows: PublicRankingRow[];
  history: Array<PublicContest & { rows: PublicRankingRow[] }>;
  syntheticPreview?: boolean;
};

export class ApiError extends Error {
  status: number;
  code: string | null;

  constructor(message: string, status: number, code: string | null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const response = await fetch(`/api${path}`, {
    ...init,
    headers,
    credentials: 'same-origin',
    cache: 'no-store',
  });
  const payload = await response.json().catch(() => null) as (T & { message?: string; error?: string }) | null;
  if (!response.ok) throw new ApiError(
    payload?.message ?? payload?.error ?? `Erreur API (${response.status}).`,
    response.status,
    payload?.error ?? null,
  );
  return payload as T;
}
