-- Member data-access exports and a reviewed account-closure workflow.
-- The workflow never deletes immutable contest, dispute, audit or accounting rows.
CREATE TABLE user_deletion_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  status TEXT NOT NULL CHECK (status IN (
    'pending', 'in_review', 'approved', 'rejected', 'completed', 'withdrawn'
  )),
  submitted_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX user_deletion_requests_one_active_idx
  ON user_deletion_requests (user_id)
  WHERE status IN ('pending', 'in_review', 'approved');
CREATE INDEX user_deletion_requests_recent_idx
  ON user_deletion_requests (status, submitted_at DESC, id DESC);
CREATE TRIGGER user_deletion_requests_validate_insert
  BEFORE INSERT ON user_deletion_requests
  WHEN NEW.status <> 'pending'
    OR NOT EXISTS (
      SELECT 1 FROM users WHERE id = NEW.user_id AND role = 'member' AND state = 'active'
    )
  BEGIN SELECT RAISE(ABORT, 'data-rights request requires an active member and pending status'); END;
CREATE TRIGGER user_deletion_requests_status_transition
  BEFORE UPDATE ON user_deletion_requests
  WHEN NEW.id <> OLD.id OR NEW.user_id <> OLD.user_id OR NEW.submitted_at <> OLD.submitted_at
    OR NOT (
      (OLD.status = 'pending' AND NEW.status IN ('in_review', 'approved', 'rejected', 'withdrawn'))
      OR (OLD.status = 'in_review' AND NEW.status IN ('approved', 'rejected', 'withdrawn'))
      OR (OLD.status = 'approved' AND NEW.status = 'completed')
    )
  BEGIN SELECT RAISE(ABORT, 'invalid or immutable data-rights request transition'); END;
CREATE TRIGGER user_deletion_requests_no_delete
  BEFORE DELETE ON user_deletion_requests
  BEGIN SELECT RAISE(ABORT, 'data-rights request history cannot be deleted'); END;

CREATE TABLE user_deletion_request_events (
  id TEXT PRIMARY KEY,
  deletion_request_id TEXT NOT NULL REFERENCES user_deletion_requests(id) ON DELETE RESTRICT,
  actor_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  action TEXT NOT NULL CHECK (action IN (
    'submitted', 'review_started', 'approved', 'rejected', 'withdrawn', 'completed'
  )),
  reason TEXT NOT NULL CHECK (length(trim(reason)) BETWEEN 8 AND 240),
  created_at TEXT NOT NULL
);
CREATE INDEX user_deletion_request_events_recent_idx
  ON user_deletion_request_events (deletion_request_id, created_at, id);
CREATE TRIGGER user_deletion_request_events_validate_insert
  BEFORE INSERT ON user_deletion_request_events
  WHEN NOT EXISTS (
    SELECT 1 FROM user_deletion_requests AS requests
    JOIN users AS actor ON actor.id = NEW.actor_user_id
    WHERE requests.id = NEW.deletion_request_id
      AND (
        (NEW.action IN ('submitted', 'withdrawn') AND actor.id = requests.user_id
          AND (NEW.action <> 'submitted' OR requests.status = 'pending')
          AND (NEW.action <> 'withdrawn' OR requests.status = 'withdrawn'))
        OR (NEW.action IN ('review_started', 'approved', 'rejected', 'completed')
          AND actor.role = 'admin' AND actor.state = 'active'
          AND actor.id <> requests.user_id
          AND (
            (NEW.action = 'review_started' AND requests.status = 'in_review')
            OR (NEW.action = 'approved' AND requests.status = 'approved')
            OR (NEW.action = 'rejected' AND requests.status = 'rejected')
            OR (NEW.action = 'completed' AND requests.status = 'completed'
              AND EXISTS (SELECT 1 FROM users WHERE id = requests.user_id AND state = 'closed'))
          ))
      )
  )
  BEGIN SELECT RAISE(ABORT, 'data-rights event actor or state is invalid'); END;
CREATE TRIGGER user_deletion_request_events_no_update
  BEFORE UPDATE ON user_deletion_request_events
  BEGIN SELECT RAISE(ABORT, 'data-rights request events are append-only'); END;
CREATE TRIGGER user_deletion_request_events_no_delete
  BEFORE DELETE ON user_deletion_request_events
  BEGIN SELECT RAISE(ABORT, 'data-rights request events are append-only'); END;
