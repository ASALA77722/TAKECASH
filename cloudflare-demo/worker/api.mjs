const LEADERBOARD_GOAL_ADS = 1_500_000;
const DEMO_MEMBER_POSITION = 13;
const DEMO_MEMBER_PSEUDONYM = 'SYNTHÉTIQUE · MEMBRE DÉMO';

const leadingCounts = [
  24_500, 21_450, 18_900, 16_200, 13_700, 11_850,
  10_200, 8_750, 7_300, 5_900, 4_400, 3_200,
];

function rewardForRank(position) {
  if (position === 1) return 105_000;
  if (position === 2) return 52_500;
  if (position === 3) return 28_000;
  if (position <= 10) return 7_000;
  if (position <= 20) return 3_500;
  if (position <= 50) return 1_400;
  if (position <= 100) return 700;
  return 0;
}

function buildSyntheticRows() {
  return Array.from({ length: 100 }, (_, index) => {
    const position = index + 1;
    const validatedAds = position <= leadingCounts.length
      ? leadingCounts[position - 1]
      : position === DEMO_MEMBER_POSITION
        ? 2_750
        : Math.max(100, Math.round(2_400 * (0.965 ** (position - 14))));

    return {
      position,
      pseudonym: position === DEMO_MEMBER_POSITION
        ? DEMO_MEMBER_PSEUDONYM
        : `SYNTHÉTIQUE · TEST ${String(position).padStart(3, '0')}`,
      validatedAds,
      rewardCents: rewardForRank(position),
    };
  });
}

const SYNTHETIC_ROWS = buildSyntheticRows();
const SYNTHETIC_VALIDATED_ADS = SYNTHETIC_ROWS.reduce((total, row) => total + row.validatedAds, 0);
const SYNTHETIC_CONTEST = {
  id: 'synthetic-preview-cycle-001',
  cycleNumber: 1,
  goalAds: LEADERBOARD_GOAL_ADS,
  validatedAds: SYNTHETIC_VALIDATED_ADS,
  phase: 'active',
  startedAt: '2026-12-05T12:00:00.000Z',
  targetReachedAt: null,
  reviewEndsAt: null,
  finalizedAt: null,
};

const SYNTHETIC_PUBLIC_LEADERBOARD = {
  syntheticPreview: true,
  current: SYNTHETIC_CONTEST,
  rows: SYNTHETIC_ROWS,
  history: [],
};

const SYNTHETIC_MEMBER = {
  id: 'synthetic-demo-member-001',
  pseudonym: DEMO_MEMBER_PSEUDONYM,
  role: 'member',
};

const READ_ONLY_API = new Map([
  ['/api/leaderboard/public', () => SYNTHETIC_PUBLIC_LEADERBOARD],
  ['/api/auth/me', () => ({ syntheticPreview: true, user: SYNTHETIC_MEMBER })],
  ['/api/leaderboard/current', () => ({
    syntheticPreview: true,
    current: { cycleNumber: SYNTHETIC_CONTEST.cycleNumber },
    currentUser: {
      position: DEMO_MEMBER_POSITION,
      pseudonym: DEMO_MEMBER_PSEUDONYM,
      validatedAds: SYNTHETIC_ROWS[DEMO_MEMBER_POSITION - 1].validatedAds,
    },
    activity: [],
  })],
  ['/api/video/history', () => ({ syntheticPreview: true, attempts: [], revenueEntries: [] })],
]);

function jsonResponse(payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex, nofollow, noarchive',
      ...extraHeaders,
    },
  });
}

export function isApiPath(pathname) {
  return pathname === '/api' || pathname.startsWith('/api/');
}

/**
 * Public, stateless, GET-only API for the Cloudflare Workers Static Assets preview.
 * Every response is fixture data marked synthetic; no account, D1 binding,
 * identity, provider, email transport, financial mutation or admin API exists.
 */
export async function handleApiRequest(request) {
  const url = new URL(request.url);
  if (!isApiPath(url.pathname)) {
    return jsonResponse({ error: 'not_found', message: 'Route introuvable.' }, 404);
  }

  if (request.method !== 'GET') {
    return jsonResponse(
      { error: 'read_only', message: 'Cette version publique est en lecture seule.' },
      405,
      { Allow: 'GET' },
    );
  }

  const handler = READ_ONLY_API.get(url.pathname);
  if (!handler) {
    return jsonResponse({ error: 'route_disabled', message: 'Cette route n’est pas activée dans cette version.' }, 404);
  }

  return jsonResponse(handler());
}

export function isStaticReadMethod(method) {
  return method === 'GET' || method === 'HEAD';
}
