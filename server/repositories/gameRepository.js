// Handles database operations for game sessions and puzzle attempts, including creating, retrieving, updating, and tracking player game progress.
import { transaction } from "../database/connection.js";

function toSession(row) {
  if (!row) return null;
  return {
    id: row.id,
    playerId: row.player_id,
    kingdomId: row.kingdom_id,
    status: row.status,
    totalQuestions: row.total_questions,
    livesRemaining: row.lives_remaining,
    currentQuestion: row.current_question,
    correctCount: row.correct_count,
    score: row.score,
    xp: row.xp,
    timeLimitSeconds: row.time_limit_seconds,
    tier: row.tier,
    hintsAllowed: row.hints_allowed === 1,
    tierReason: row.tier_reason,
    crystalBonus: row.crystal_bonus,
    startedAt: row.started_at,
    completedAt: row.completed_at,
  };
}

function toAttempt(row) {
  if (!row) return null;
  return {
    id: row.id,
    sessionId: row.session_id,
    questionNumber: row.question_number,
    source: row.source,
    imageUrl: row.image_url,
    imageType: row.image_type,
    correctAnswer: row.correct_answer,
    issuedAt: row.issued_at,
    deadlineAt: row.deadline_at,
    submittedAnswer: row.submitted_answer,
    outcome: row.outcome,
    answeredAt: row.answered_at,
    pointsAwarded: row.points_awarded,
    hintUsed: row.hint_used === 1,
    speedBonus: row.speed_bonus,
    gambled: row.gambled === 1,
  };
}

const SESSION_COLUMNS = {
  status: "status",
  livesRemaining: "lives_remaining",
  currentQuestion: "current_question",
  correctCount: "correct_count",
  score: "score",
  xp: "xp",
  completedAt: "completed_at",
  crystalBonus: "crystal_bonus",
};

const ATTEMPT_FIELDS = `id, session_id, question_number, source, image_url, image_type, correct_answer,
  issued_at, deadline_at, submitted_answer, outcome, answered_at, points_awarded, hint_used, speed_bonus, gambled`;

export function createGameRepository(db) {
  const insertSession = db.prepare(
    `INSERT INTO game_sessions
       (player_id, kingdom_id, total_questions, lives_remaining, time_limit_seconds, tier, hints_allowed,
        tier_reason, started_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const selectSession = db.prepare("SELECT * FROM game_sessions WHERE id = ?");
  const selectActive = db.prepare(
    "SELECT * FROM game_sessions WHERE player_id = ? AND status = 'active' ORDER BY started_at DESC LIMIT 1"
  );
  const selectRecent = db.prepare(
    `SELECT * FROM game_sessions WHERE player_id = ? AND status <> 'active'
     ORDER BY started_at DESC LIMIT ?`
  );
  const selectStats = db.prepare(
    `SELECT COUNT(*) AS played,
            COUNT(DISTINCT CASE WHEN status = 'completed' AND correct_count >= ? THEN kingdom_id END) AS restored,
            COALESCE(MAX(score), 0) AS best_score
     FROM game_sessions WHERE player_id = ? AND status IN ('completed', 'failed')`
  );

  const insertAttempt = db.prepare(
    `INSERT INTO puzzle_attempts
       (session_id, question_number, source, image_url, image_type, image_data,
        correct_answer, issued_at, deadline_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const selectAttempt = db.prepare(
    `SELECT ${ATTEMPT_FIELDS} FROM puzzle_attempts WHERE session_id = ? AND question_number = ?`
  );
  const selectAttempts = db.prepare(
    `SELECT ${ATTEMPT_FIELDS} FROM puzzle_attempts WHERE session_id = ? ORDER BY question_number`
  );
  const selectImage = db.prepare(
    "SELECT image_type, image_data FROM puzzle_attempts WHERE session_id = ? AND question_number = ?"
  );
  const resolveAttempt = db.prepare(
    `UPDATE puzzle_attempts
     SET submitted_answer = ?, outcome = ?, answered_at = ?, points_awarded = ?, speed_bonus = ?, gambled = ?
     WHERE id = ? AND outcome = 'pending'`
  );
  const purgeImages = db.prepare(
    `UPDATE puzzle_attempts SET image_data = x''
     WHERE length(image_data) > 0 AND session_id IN (
       SELECT id FROM game_sessions WHERE status <> 'active' AND completed_at < ?)`
  );
  const markHint = db.prepare(
    "UPDATE puzzle_attempts SET hint_used = 1 WHERE id = ? AND outcome = 'pending' AND hint_used = 0"
  );
  const selectRecentAttempts = db.prepare(
    `SELECT a.outcome, a.issued_at, a.answered_at FROM puzzle_attempts a
     JOIN game_sessions s ON s.id = a.session_id
     WHERE s.player_id = ? AND a.outcome <> 'pending'
     ORDER BY a.answered_at DESC LIMIT ?`
  );

  return {
    inTransaction: (work) => transaction(db, work),

    createSession({
      playerId, kingdomId, totalQuestions, livesRemaining, timeLimitSeconds,
      tier = "standard", hintsAllowed = false, tierReason = null, startedAt,
    }) {
      const { lastInsertRowid } = insertSession.run(
        playerId, kingdomId, totalQuestions, livesRemaining, timeLimitSeconds,
        tier, hintsAllowed ? 1 : 0, tierReason, startedAt
      );
      return toSession(selectSession.get(lastInsertRowid));
    },
    findSession(id) {
      return toSession(selectSession.get(id));
    },
    findActiveSession(playerId) {
      return toSession(selectActive.get(playerId));
    },
    listRecentSessions(playerId, limit = 5) {
      return selectRecent.all(playerId, limit).map(toSession);
    },
    getStats(playerId, passMark) {
      const row = selectStats.get(passMark, playerId);
      return { gamesPlayed: row.played, kingdomsRestored: row.restored, bestScore: row.best_score };
    },
    updateSession(id, changes) {
      const names = Object.keys(changes).filter((key) => key in SESSION_COLUMNS);
      if (names.length === 0) return toSession(selectSession.get(id));
      const assignments = names.map((key) => `${SESSION_COLUMNS[key]} = ?`).join(", ");
      db.prepare(`UPDATE game_sessions SET ${assignments} WHERE id = ?`).run(
        ...names.map((key) => changes[key]),
        id
      );
      return toSession(selectSession.get(id));
    },

    createAttempt(attempt) {
      insertAttempt.run(
        attempt.sessionId,
        attempt.questionNumber,
        attempt.source,
        attempt.imageUrl,
        attempt.imageType,
        attempt.imageData,
        attempt.correctAnswer,
        attempt.issuedAt,
        attempt.deadlineAt
      );
      return toAttempt(selectAttempt.get(attempt.sessionId, attempt.questionNumber));
    },
    findAttempt(sessionId, questionNumber) {
      return toAttempt(selectAttempt.get(sessionId, questionNumber));
    },
    listAttempts(sessionId) {
      return selectAttempts.all(sessionId).map(toAttempt);
    },
    getAttemptImage(sessionId, questionNumber) {
      const row = selectImage.get(sessionId, questionNumber);
      // A zero-length image was removed by purgeOldImages.
      if (!row || row.image_data.length === 0) return null;
      return { contentType: row.image_type, body: Buffer.from(row.image_data) };
    },
    purgeOldImages(before) {
      return purgeImages.run(before).changes;
    },
    resolveAttempt(id, { submittedAnswer, outcome, answeredAt, pointsAwarded, speedBonus = 0, gambled = false }) {
      return resolveAttempt.run(submittedAnswer, outcome, answeredAt, pointsAwarded, speedBonus, gambled ? 1 : 0, id).changes === 1;
    },
    markHintUsed(attemptId) {
      return markHint.run(attemptId).changes === 1;
    },
    listRecentAttempts(playerId, limit) {
      return selectRecentAttempts.all(playerId, limit).map((row) => ({
        outcome: row.outcome,
        timeTakenMs: row.answered_at - row.issued_at,
      }));
    },
  };
}
