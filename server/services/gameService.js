// Manages the core game logic, including starting games, issuing puzzles, validating answers, calculating results, and tracking player progress.
export function hintFor(answer) {
  return `The missing piece is an ${answer % 2 === 0 ? "even" : "odd"} number.`;
}

const NO_ACHIEVEMENTS = { onRoundEnded: () => [], earnedInSession: () => [] };

import { GAME_RULES, KINGDOMS, getKingdom, passMarkFor, questionsFor, startingLivesFor } from "../game/kingdoms.js";
import { livesLost, scoreAnswer } from "./scoringService.js";
import { tierLabel } from "./adaptiveService.js";
import { HttpError } from "../utils/httpError.js";

export function createGameService({
  games,
  players,
  puzzleSource,
  progressService,
  adaptiveService,
  achievementService = NO_ACHIEVEMENTS,
  now = Date.now,
  rules = GAME_RULES,
}) {
  // ---------- helpers ----------

  // Another player's round is "not found", so ids cannot be probed.
  function loadOwnedSession(playerId, sessionId) {
    const id = Number(sessionId);
    const session = Number.isInteger(id) ? games.findSession(id) : null;
    if (!session || session.playerId !== playerId) throw new HttpError(404, "Game not found");
    return session;
  }

  // The pass mark depends on the kingdom (Desert of Secrets: 2 of 2; others: 4 of 5).
  function passMarkOf(session) {
    return passMarkFor(getKingdom(session.kingdomId), rules);
  }

  function hasPassed(session) {
    return session.status === "completed" && session.correctCount >= passMarkOf(session);
  }

  function kingdomView(kingdomId) {
    const kingdom = getKingdom(kingdomId);
    return {
      id: kingdom.id,
      name: kingdom.name,
      timeLimitSeconds: kingdom.timeLimitSeconds,
      imageUrl: kingdom.imageUrl,
      crystal: kingdom.crystal.name,
      gamble: kingdom.gamble ?? null,
      adaptive: kingdom.adaptive !== false && Boolean(kingdom.timeLimitSeconds),
      speedBonus: kingdom.speedBonus !== false && Boolean(kingdom.timeLimitSeconds),
    };
  }

  // Sent once, when the final answer restores the kingdom (drives the pop-up).
  function restoredView(session) {
    const kingdom = getKingdom(session.kingdomId);
    return {
      id: kingdom.id,
      name: kingdom.name,
      imageUrl: kingdom.imageUrl,
      crystal: kingdom.crystal.name,
      crystalBonus: session.crystalBonus,
      correctCount: session.correctCount,
      totalQuestions: session.totalQuestions,
      score: session.score,
    };
  }

  function questionView(session, attempt) {
    return {
      questionNumber: attempt.questionNumber,
      imageUrl: `/api/games/${session.id}/questions/${attempt.questionNumber}/image`,
      source: attempt.source,
      issuedAt: attempt.issuedAt,
      deadlineAt: attempt.deadlineAt,
      // The hint text appears only after the player asked for it.
      hint: attempt.hintUsed ? hintFor(attempt.correctAnswer) : null,
      hintAvailable: session.hintsAllowed && !attempt.hintUsed,
      gambleAvailable: Boolean(getKingdom(session.kingdomId).gamble) && !attempt.hintUsed,
    };
  }

  function resultView(attempt) {
    return {
      questionNumber: attempt.questionNumber,
      outcome: attempt.outcome,
      submittedAnswer: attempt.submittedAnswer,
      correctAnswer: attempt.correctAnswer,
      pointsAwarded: attempt.pointsAwarded,
      speedBonus: attempt.speedBonus,
      hintUsed: attempt.hintUsed,
      gambled: attempt.gambled,
      timeTakenMs: attempt.answeredAt === null ? null : attempt.answeredAt - attempt.issuedAt,
    };
  }

  function tierView(session) {
    return { id: session.tier, label: tierLabel(session.tier), reason: session.tierReason, hintsAllowed: session.hintsAllowed };
  }

  function stateView(session) {
    const attempt = session.currentQuestion > 0 ? games.findAttempt(session.id, session.currentQuestion) : null;
    const pending = attempt?.outcome === "pending";
    return {
      sessionId: session.id,
      // The round's own time limit, which the adaptive tier may have changed.
      kingdom: { ...kingdomView(session.kingdomId), timeLimitSeconds: session.timeLimitSeconds },
      tier: tierView(session),
      status: session.status,
      totalQuestions: session.totalQuestions,
      questionNumber: session.currentQuestion,
      livesRemaining: session.livesRemaining,
      maxLives: startingLivesFor(getKingdom(session.kingdomId), rules),
      passMark: passMarkOf(session),
      correctCount: session.correctCount,
      score: session.score,
      xp: session.xp,
      question: pending ? questionView(session, attempt) : null,
      lastResult: attempt && !pending ? resultView(attempt) : null,
      canContinue: session.status === "active" && !pending,
      serverNow: now(),
    };
  }

  function isOverdue(attempt, at) {
    return attempt.deadlineAt !== null && at > attempt.deadlineAt + rules.answerGraceMs;
  }

  // Records an outcome for the current attempt and updates the round, all in
  // one transaction. Returns the updated session.
  function resolve(session, attempt, outcome, submittedAnswer, at, gambled = false) {
    return games.inTransaction(() => {
      const kingdom = getKingdom(session.kingdomId);
      const gamble = gambled ? kingdom.gamble : null;
      const elapsedMs = at - attempt.issuedAt;
      const { points, xp, speedBonus } = scoreAnswer({
        outcome,
        timeLimitSeconds: kingdom.speedBonus === false ? null : session.timeLimitSeconds, // null = no speed bonus
        elapsedMs,
        hintUsed: attempt.hintUsed,
        gamble,
      });

      const changed = games.resolveAttempt(attempt.id, {
        submittedAnswer,
        outcome,
        answeredAt: at,
        pointsAwarded: points,
        speedBonus,
        gambled: Boolean(gamble),
      });
      if (!changed) throw new HttpError(409, "This puzzle has already been answered");

      const correct = outcome === "correct";
      const livesRemaining = Math.max(0, session.livesRemaining - livesLost({ outcome, gamble }));
      let status = "active";
      if (livesRemaining <= 0) status = "failed";
      else if (attempt.questionNumber >= session.totalQuestions) status = "completed";

      let updated = games.updateSession(session.id, {
        livesRemaining,
        correctCount: session.correctCount + (correct ? 1 : 0),
        score: session.score + points,
        xp: session.xp + xp,
        status,
        completedAt: status === "active" ? null : at,
      });
      if (points > 0 || xp > 0) players.addScore(session.playerId, points, xp);

      let unlockedKingdoms = [];
      let achievements = [];
      let restoredKingdom = null;
      if (status !== "active") {
        const passed = hasPassed(updated);
        const crystalBonus = passed ? kingdom.crystal.bonusPoints : 0;
        if (crystalBonus > 0) {
          updated = games.updateSession(session.id, { score: updated.score + crystalBonus, crystalBonus });
          players.addScore(session.playerId, crystalBonus, 0);
        }
        unlockedKingdoms = progressService.onRoundEnded(updated, { passed, at });
        achievements = achievementService.onRoundEnded(updated, { passed, at });
        if (passed) restoredKingdom = restoredView(updated);
      }
      return { session: updated, speedBonus, unlockedKingdoms, achievements, restoredKingdom };
    });
  }

  // If the player left a timed puzzle unanswered past its deadline (closed the
  // tab, lost connection), count it as a timeout the next time the round is used.
  function resolveOverdue(session) {
    if (session.status !== "active" || session.currentQuestion === 0) return session;
    const attempt = games.findAttempt(session.id, session.currentQuestion);
    const at = now();
    if (attempt.outcome !== "pending" || !isOverdue(attempt, at)) return session;
    return resolve(session, attempt, "timeout", null, attempt.deadlineAt).session;
  }

  async function issueQuestion(session) {
    const questionNumber = session.currentQuestion + 1;
    const puzzle = await puzzleSource.next(); // network: may take a few seconds
    const issuedAt = now(); // the clock starts only once the image is ready
    const deadlineAt = session.timeLimitSeconds ? issuedAt + session.timeLimitSeconds * 1000 : null;

    try {
      games.inTransaction(() => {
        games.createAttempt({
          sessionId: session.id,
          questionNumber,
          source: puzzle.source,
          imageUrl: puzzle.imageUrl,
          imageType: puzzle.imageType,
          imageData: puzzle.imageData,
          correctAnswer: puzzle.solution,
          issuedAt,
          deadlineAt,
        });
        games.updateSession(session.id, { currentQuestion: questionNumber });
      });
    } catch (err) {
      // Two "next" requests at the same moment: the UNIQUE constraint lets only one win.
      if (/UNIQUE/.test(err.message)) throw new HttpError(409, "That puzzle has already been issued");
      throw err;
    }
    return games.findSession(session.id);
  }

  function requireCurrentPending(session, questionNumber) {
    if (session.status !== "active") throw new HttpError(409, "This game has already ended");
    if (questionNumber !== session.currentQuestion) {
      throw new HttpError(409, "That is not the current puzzle");
    }
    const attempt = games.findAttempt(session.id, questionNumber);
    if (attempt.outcome !== "pending") throw new HttpError(409, "This puzzle has already been answered");
    return attempt;
  }

  // ---------- public API ----------

  function listKingdoms(playerId) {
    return KINGDOMS.map((kingdom) => {
      const { id, order, name, description, timeLimitSeconds, imageUrl, playable } = kingdom;
      const unlocked = playable && progressService.isUnlocked(playerId, kingdom);
      return {
        id, order, name, description, timeLimitSeconds, imageUrl, playable, unlocked,
        startingLives: startingLivesFor(kingdom, rules),
        questions: questionsFor(kingdom, rules),
        passMark: passMarkFor(kingdom, rules),
        speedBonus: kingdom.speedBonus !== false && Boolean(timeLimitSeconds),
        adaptive: kingdom.adaptive !== false && Boolean(timeLimitSeconds),
        gamble: kingdom.gamble ?? null,
        crystal: kingdom.crystal,
        lockedReason: playable && !unlocked ? progressService.lockedMessage(kingdom) : null,
      };
    });
  }

  async function startGame(playerId, kingdomId) {
    const kingdom = getKingdom(kingdomId);
    if (!kingdom || !kingdom.playable) throw new HttpError(400, "That kingdom cannot be played yet");
    if (!progressService.isUnlocked(playerId, kingdom)) {
      throw new HttpError(403, progressService.lockedMessage(kingdom));
    }

    // One active round per player: starting a new one abandons the old one.
    const active = games.findActiveSession(playerId);
    if (active) games.updateSession(active.id, { status: "abandoned", completedAt: now() });

    // Tier from recent puzzles; a kingdom with adaptive: false always uses its own time limit.
    const settings =
      kingdom.adaptive === false
        ? { tier: "standard", timeLimitSeconds: kingdom.timeLimitSeconds, hintsAllowed: false, reason: "Fixed time limit in this kingdom" }
        : adaptiveService.settingsFor(playerId, kingdom);
    const session = games.createSession({
      playerId,
      kingdomId: kingdom.id,
      totalQuestions: questionsFor(kingdom, rules),
      livesRemaining: startingLivesFor(kingdom, rules),
      timeLimitSeconds: settings.timeLimitSeconds,
      tier: settings.tier,
      hintsAllowed: settings.hintsAllowed,
      tierReason: settings.reason,
      startedAt: now(),
    });
    return stateView(await issueQuestion(session));
  }

  function getState(playerId, sessionId) {
    return stateView(resolveOverdue(loadOwnedSession(playerId, sessionId)));
  }

  async function nextQuestion(playerId, sessionId) {
    const session = resolveOverdue(loadOwnedSession(playerId, sessionId));
    if (session.status !== "active") throw new HttpError(409, "This game has already ended");
    const current = games.findAttempt(session.id, session.currentQuestion);
    if (current?.outcome === "pending") throw new HttpError(409, "Answer the current puzzle first");
    return stateView(await issueQuestion(session));
  }

  function submitAnswer(playerId, sessionId, questionNumber, answer, { gamble = false } = {}) {
    const session = loadOwnedSession(playerId, sessionId);
    const attempt = requireCurrentPending(session, questionNumber);
    if (gamble && !getKingdom(session.kingdomId).gamble) {
      throw new HttpError(400, "Gambling is only possible in the Desert of Secrets");
    }
    if (gamble && attempt.hintUsed) throw new HttpError(400, "You cannot gamble after taking a hint");
    const at = now();
    // The server's clock decides whether the answer was in time - never the browser's.
    const outcome = isOverdue(attempt, at) ? "timeout" : answer === attempt.correctAnswer ? "correct" : "wrong";
    const { session: updated, speedBonus, unlockedKingdoms, achievements, restoredKingdom } = resolve(
      session, attempt, outcome, answer, at, gamble
    );
    return {
      result: { ...resultView(games.findAttempt(session.id, questionNumber)), speedBonus },
      state: stateView(updated),
      unlockedKingdoms,
      achievements,
      restoredKingdom,
    };
  }

  function expireQuestion(playerId, sessionId, questionNumber) {
    const session = loadOwnedSession(playerId, sessionId);
    const attempt = requireCurrentPending(session, questionNumber);
    if (attempt.deadlineAt === null) throw new HttpError(409, "This puzzle has no time limit");
    // Accept up to 1 s early, to allow for small clock differences.
    if (now() < attempt.deadlineAt - 1000) throw new HttpError(409, "Time is not up yet");
    const { session: updated, unlockedKingdoms, achievements, restoredKingdom } = resolve(
      session, attempt, "timeout", null, now()
    );
    return {
      result: { ...resultView(games.findAttempt(session.id, questionNumber)), speedBonus: 0 },
      state: stateView(updated),
      unlockedKingdoms,
      achievements,
      restoredKingdom,
    };
  }

  // Supportive tier only: one hint per puzzle, while it is still pending.
  function requestHint(playerId, sessionId, questionNumber) {
    const session = loadOwnedSession(playerId, sessionId);
    const attempt = requireCurrentPending(session, questionNumber);
    if (!session.hintsAllowed) throw new HttpError(403, "Hints are only available in the Supportive tier");
    if (!games.markHintUsed(attempt.id)) throw new HttpError(409, "You have already used the hint for this puzzle");
    return { hint: hintFor(attempt.correctAnswer), state: stateView(games.findSession(session.id)) };
  }

  function getQuestionImage(playerId, sessionId, questionNumber) {
    const session = loadOwnedSession(playerId, sessionId);
    const image = Number.isInteger(questionNumber) ? games.getAttemptImage(session.id, questionNumber) : null;
    if (!image) throw new HttpError(404, "Puzzle not found");
    return image;
  }

  function getResults(playerId, sessionId) {
    const session = resolveOverdue(loadOwnedSession(playerId, sessionId));
    if (session.status === "active") throw new HttpError(409, "This game is still in progress");

    const passed = hasPassed(session);
    let outcome = "abandoned";
    if (passed) outcome = "restored";
    else if (session.status === "completed") outcome = "incomplete";
    else if (session.status === "failed") outcome = "out-of-lives";

    return {
      sessionId: session.id,
      kingdom: kingdomView(session.kingdomId),
      status: session.status,
      outcome,
      passed,
      passMark: passMarkOf(session),
      correctCount: session.correctCount,
      totalQuestions: session.totalQuestions,
      score: session.score,
      crystalBonus: session.crystalBonus,
      xp: session.xp,
      livesRemaining: session.livesRemaining,
      startedAt: session.startedAt,
      completedAt: session.completedAt,
      unlockedKingdoms: progressService.unlockedBySession(session.id),
      achievements: achievementService.earnedInSession(session.id),
      questions: games
        .listAttempts(session.id)
        .filter((attempt) => attempt.outcome !== "pending")
        .map(resultView),
    };
  }

  function getPlayerGames(playerId) {
    const active = games.findActiveSession(playerId);
    const activeGame = active ? stateView(resolveOverdue(active)) : null;
    return {
      activeGame: activeGame && activeGame.status === "active" ? activeGame : null,
      stats: {
        ...games.getStats(playerId, rules.passMark),
        // Counted from saved progress, so each kingdom's own pass mark applies.
        kingdomsRestored: progressService.getProgress(playerId).filter((k) => k.restored).length,
      },
      recentGames: games.listRecentSessions(playerId, 5).map((session) => ({
        sessionId: session.id,
        kingdom: kingdomView(session.kingdomId),
        status: session.status,
        passed: hasPassed(session),
        correctCount: session.correctCount,
        totalQuestions: session.totalQuestions,
        score: session.score,
        startedAt: session.startedAt,
        completedAt: session.completedAt,
      })),
    };
  }

  function getProgress(playerId) {
    return progressService.getProgress(playerId);
  }

  return {
    listKingdoms,
    getProgress,
    startGame,
    getState,
    nextQuestion,
    submitAnswer,
    expireQuestion,
    requestHint,
    getQuestionImage,
    getResults,
    getPlayerGames,
  };
}
