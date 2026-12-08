function safePseudonym(row) {
  return row.pseudonym?.trim() || `Membre-${row.id.slice(0, 6)}`;
}

/**
 * Read-only, privacy-minimised administrator listing. Contact details and
 * credentials are intentionally excluded; the API boundary must still require
 * an authenticated administrator before calling this service.
 */
export function getAdminUsers(database, { limit = 100, offset = 0 } = {}) {
  const safeLimit = Number.isSafeInteger(limit) ? Math.max(1, Math.min(100, limit)) : 100;
  const safeOffset = Number.isSafeInteger(offset) ? Math.max(0, Math.min(1_000_000, offset)) : 0;
  const total = database.prepare('SELECT COUNT(*) AS count FROM users').get().count;
  const users = database.prepare(`
    SELECT users.id, users.pseudonym, users.role, users.state,
      users.created_at AS createdAt,
      COALESCE(activity.validatedVideos, 0) AS validatedVideos
    FROM users
    LEFT JOIN (
      SELECT user_id, SUM(validated_video_ads) AS validatedVideos
      FROM contest_participants
      GROUP BY user_id
    ) AS activity ON activity.user_id = users.id
    ORDER BY users.created_at DESC, users.id DESC
    LIMIT ? OFFSET ?
  `).all(safeLimit, safeOffset).map((row) => ({
    id: row.id,
    pseudonym: safePseudonym(row),
    role: row.role,
    state: row.state,
    createdAt: row.createdAt,
    validatedVideos: row.validatedVideos,
  }));

  return {
    users,
    total,
    limit: safeLimit,
    offset: safeOffset,
    hasMore: safeOffset + users.length < total,
  };
}
