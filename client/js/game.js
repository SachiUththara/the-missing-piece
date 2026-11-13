// Handles the main gameplay experience, including loading puzzles, 
// submitting answers, updating scores and lives, managing timers and hints, and displaying game results.
import { api } from "./apiClient.js";
import { emit, on, GameEvents } from "./eventBus.js";
import { handleSessionEnded, requirePlayer } from "./session.js";
import { startCountdown } from "./timer.js";
import { h, sessionIdFromUrl } from "./dom.js";
import "./toast.js"; 
import "./sound.js"; 
import "./kingdomPopup.js";

const sessionId = sessionIdFromUrl();

const state = {
  game: null, // latest state from the server
  busy: false, // waiting for the server
  countdown: null, // running timer, if any
};

const $ = (id) => document.getElementById(id);
const el = {
  eyebrow: $("kingdom-eyebrow"),
  kingdomName: $("kingdom-name"),
  kingdomRules: $("kingdom-rules"),
  question: $("hud-question"),
  lives: $("hud-lives"),
  score: $("hud-score"),
  timer: $("hud-timer"),
  timerBar: $("timer-bar"),
  timerFill: $("timer-fill"),
  card: $("puzzle-card"),
  image: $("puzzle-image"),
  loading: $("puzzle-loading"),
  source: $("puzzle-source"),
  form: $("answer-form"),
  input: $("answer"),
  submit: $("submit-answer"),
  feedback: $("feedback"),
  next: $("next-puzzle"),
  results: $("see-results"),
  tierPill: $("tier-pill"),
  hintRow: $("hint-row"),
  hintButton: $("hint-button"),
  hintText: $("hint-text"),
  gambleRow: $("gamble-row"),
  gambleInput: $("gamble"),
  gambleText: $("gamble-text"),
};

const TIER_ICONS = { advanced: "⚡", standard: "⚖", supportive: "🛡" };


el.form.addEventListener("submit", (event) => {
  event.preventDefault();
  const value = el.input.value.trim();
  if (!/^\d{1,3}$/.test(value)) {
    showFeedback("Enter a whole number, e.g. 7.", "error");
    el.input.focus();
    return;
  }
  const gamble = !el.gambleRow.hidden && el.gambleInput.checked;
  emit(GameEvents.ANSWER_SUBMITTED, { answer: Number(value), gamble });
});

el.input.addEventListener("input", () => {
  el.input.value = el.input.value.replace(/\D/g, "");
});

el.next.addEventListener("click", () => emit(GameEvents.QUESTION_REQUESTED));

el.hintButton.addEventListener("click", () => emit(GameEvents.HINT_REQUESTED));

document.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !el.next.hidden && event.target !== el.next) {
    emit(GameEvents.QUESTION_REQUESTED);
  }
});

el.image.addEventListener("load", () => {
  el.loading.hidden = true;
  el.image.hidden = false;
  const question = state.game?.question;
  if (!question) return; 
  setFormEnabled(true);
  renderHint(question);
  el.gambleInput.checked = false;
  el.gambleRow.hidden = !question.gambleAvailable;
  el.input.focus();
  if (question.deadlineAt) {
    state.countdown = startCountdown({
      deadlineAt: question.deadlineAt,
      issuedAt: question.issuedAt,
      serverNow: state.game.serverNow,
    });
  }
});

el.image.addEventListener("error", () => {
  if (state.game?.question) emit(GameEvents.QUESTION_FAILED, { message: "The puzzle image could not be loaded." });
});

on(GameEvents.GAME_LOADED, (game) => {
  state.game = game;
  renderBanner(game);
  renderHud(game);
  if (game.status !== "active") {
    emit(GameEvents.GAME_COMPLETED, game);
  } else if (game.question) {
    emit(GameEvents.QUESTION_LOADED, game); 
  } else if (game.lastResult) {
    el.image.src = `/api/games/${game.sessionId}/questions/${game.lastResult.questionNumber}/image`;
    if (game.kingdom.timeLimitSeconds) el.timer.textContent = "–";
    showResult(game.lastResult, 0);
    showNextButton();
  }
});

on(GameEvents.QUESTION_REQUESTED, async () => {
  if (state.busy || !state.game) return;
  if (state.game.question) {
    await reloadGame(); 
    return;
  }
  if (!state.game.canContinue) return;
  state.busy = true;
  resetPuzzleArea();
  try {
    emit(GameEvents.QUESTION_LOADED, await api.nextQuestion(sessionId));
  } catch (err) {
    if (handleSessionEnded(err)) return;
    emit(GameEvents.QUESTION_FAILED, { message: err.message });
  } finally {
    state.busy = false;
  }
});

on(GameEvents.QUESTION_LOADED, (game) => {
  state.game = game;
  renderHud(game);
  resetPuzzleArea();
  el.image.src = game.question.imageUrl; 
  const live = game.question.source === "banana";
  el.source.textContent = live ? "Live puzzle from the Banana API" : "Offline practice puzzle";
  el.source.classList.toggle("live", live);
  el.source.hidden = false;
});

on(GameEvents.QUESTION_FAILED, ({ message }) => {
  stopCountdown();
  el.loading.hidden = true;
  setFormEnabled(false);
  showFeedback(`${message} Press "Try again" to summon another puzzle.`, "error");
  el.next.textContent = "Try again";
  el.next.hidden = false;
});

on(GameEvents.ANSWER_SUBMITTED, async ({ answer, gamble = false }) => {
  const question = state.game?.question;
  if (!question || state.busy) return;
  state.busy = true;
  setFormEnabled(false);
  try {
    emit(GameEvents.ANSWER_VALIDATED, await api.submitAnswer(sessionId, question.questionNumber, answer, gamble));
  } catch (err) {
    if (handleSessionEnded(err)) return;
    showFeedback(err.message, "error");
    if (err.status === 409) await reloadGame(); 
    else setFormEnabled(true);
  } finally {
    state.busy = false;
  }
});

on(GameEvents.TIMER_STARTED, () => {
  el.timerBar.hidden = false;
});

on(GameEvents.TIMER_TICK, ({ remainingMs, totalMs }) => {
  const seconds = Math.ceil(remainingMs / 1000);
  el.timer.textContent = `${seconds}s`;
  el.timerFill.style.width = `${(remainingMs / totalMs) * 100}%`;
  const urgent = remainingMs <= 10_000;
  el.timer.classList.toggle("urgent", urgent);
  el.timerBar.classList.toggle("urgent", urgent);
});

on(GameEvents.TIMER_EXPIRED, async () => {
  const question = state.game?.question;
  if (!question || state.busy) return;
  state.busy = true;
  setFormEnabled(false);
  try {
    emit(GameEvents.ANSWER_VALIDATED, await api.timeOut(sessionId, question.questionNumber));
  } catch (err) {
    if (handleSessionEnded(err)) return;
    await reloadGame(); // the server's view wins (e.g. "time is not up yet" by a few ms)
  } finally {
    state.busy = false;
  }
});

on(GameEvents.HINT_REQUESTED, async () => {
  const question = state.game?.question;
  if (!question || state.busy) return;
  el.hintButton.disabled = true;
  try {
    emit(GameEvents.HINT_RECEIVED, await api.hint(sessionId, question.questionNumber));
  } catch (err) {
    if (handleSessionEnded(err)) return;
    el.hintText.textContent = err.message;
  }
});

on(GameEvents.HINT_RECEIVED, ({ state: game }) => {
  state.game = game;
  renderHint(game.question);
  el.input.focus();
});

on(GameEvents.ANSWER_VALIDATED, ({ result, state: game, unlockedKingdoms = [], achievements = [], restoredKingdom = null }) => {
  stopCountdown();
  state.game = game;
  el.hintRow.hidden = true;
  el.gambleRow.hidden = true;
  showResult(result, result.speedBonus);
  el.card.classList.add(result.outcome === "correct" ? "correct" : "wrong");
  if (result.outcome !== "correct") emit(GameEvents.LIFE_LOST, { livesRemaining: game.livesRemaining });
  emit(GameEvents.SCORE_CHANGED, game);
  if (game.status !== "active") emit(GameEvents.GAME_COMPLETED, game);
  else showNextButton();
  for (const kingdom of unlockedKingdoms) emit(GameEvents.KINGDOM_UNLOCKED, kingdom);
  if (restoredKingdom) {
    emit(GameEvents.KINGDOM_RESTORED, {
      kingdom: restoredKingdom,
      unlockedKingdoms,
      resultsUrl: `/results.html?session=${game.sessionId}`,
    });
  }
  for (const achievement of achievements) emit(GameEvents.ACHIEVEMENT_UNLOCKED, achievement);
});

on(GameEvents.KINGDOM_UNLOCKED, ({ name }) => {
  el.feedback.append(h("span", { className: "unlock-note" }, `🔓 ${name} unlocked!`));
});

on(GameEvents.LIFE_LOST, () => {
  el.lives.classList.remove("lost-life");
  void el.lives.offsetWidth;
  el.lives.classList.add("lost-life");
});

on(GameEvents.SCORE_CHANGED, (game) => renderHud(game));

on(GameEvents.GAME_COMPLETED, (game) => {
  stopCountdown();
  setFormEnabled(false);
  el.next.hidden = true;
  el.results.href = `/results.html?session=${game.sessionId}`;
  el.results.hidden = false;
  el.results.focus();
  const message =
    game.status === "failed"
      ? "Out of lives! The darkness wins this time."
      : `Round complete: ${game.correctCount} of ${game.totalQuestions} missing pieces found.`;
  el.feedback.append(h("span", { className: "round-over" }, ` ${message}`));
});


function renderBanner(game) {
  el.eyebrow.textContent = `Round · ${game.totalQuestions} puzzles · ${game.maxLives} lives`;
  el.kingdomName.textContent = game.kingdom.name;
  el.kingdomRules.textContent = rulesText(game);
  if (game.kingdom.gamble) {
    const { points, livesLost } = game.kingdom.gamble;
    el.gambleText.textContent = `${points} points if you are right, but a wrong answer costs ${livesLost} lives.`;
  }
  el.timer.textContent = game.kingdom.timeLimitSeconds ? `${game.kingdom.timeLimitSeconds}s` : "Untimed";

  el.tierPill.hidden = !game.kingdom.adaptive; // the Desert has a fixed 20 s, so no tier
  if (game.kingdom.adaptive) {
    const hints = game.tier.hintsAllowed ? " · hints available" : "";
    el.tierPill.textContent = `${TIER_ICONS[game.tier.id] ?? ""} ${game.tier.label} tier${hints} — ${game.tier.reason}`;
    el.tierPill.className = `tier-pill tier-${game.tier.id}`;
  }
}

function rulesText(game) {
  const { timeLimitSeconds, gamble, crystal, speedBonus } = game.kingdom;
  if (gamble) {
    const time = timeLimitSeconds ? `${timeLimitSeconds} seconds each` : "no countdown";
    return `${game.totalQuestions} puzzles, ${time}, only ${game.maxLives} lives. Gamble on a puzzle for ${gamble.points} points - a wrong gamble costs ${gamble.livesLost} lives. Get ${game.passMark} of ${game.totalQuestions} right to claim the ${crystal}.`;
  }
  if (timeLimitSeconds) {
    const bonus = speedBonus ? " Answer within the first third for a +50 speed bonus." : "";
    return `You have ${timeLimitSeconds} seconds per puzzle.${bonus}`;
  }
  return "No countdown here - take your time. A wrong answer costs a life.";
}

function renderHint(question) {
  const show = question.hintAvailable || question.hint !== null;
  el.hintRow.hidden = !show;
  el.hintButton.hidden = !question.hintAvailable;
  el.hintButton.disabled = false;
  el.hintText.textContent = question.hint ? `💡 ${question.hint}` : "";
}

function renderHud(game) {
  el.question.textContent = `${Math.max(game.questionNumber, 1)} / ${game.totalQuestions}`;
  el.score.textContent = game.score.toLocaleString();
  const hearts = [];
  for (let i = 0; i < game.maxLives; i++) {
    hearts.push(h("span", { className: i < game.livesRemaining ? "heart" : "heart empty" }, "♥"));
  }
  el.lives.replaceChildren(...hearts);
  el.lives.setAttribute("aria-label", `${game.livesRemaining} of ${game.maxLives} lives left`);
}

function showResult(result, speedBonus) {
  const answer = result.correctAnswer;
  if (result.outcome === "correct" && result.gambled) {
    showFeedback(`🎲 Gamble won! The missing piece was ${answer}. +${result.pointsAwarded} points.`, "success");
  } else if (result.outcome === "correct") {
    let bonus = speedBonus ? ` (including a +${speedBonus} speed bonus)` : "";
    if (result.hintUsed) bonus = " (hint used)";
    showFeedback(`Correct! The missing piece was ${answer}. +${result.pointsAwarded} points${bonus}.`, "success");
  } else if (result.gambled) {
    const lives = state.game.kingdom.gamble?.livesLost ?? 1;
    showFeedback(`🎲 Gamble lost - the missing piece was ${answer}. You lost ${lives} lives.`, "error");
  } else if (result.outcome === "timeout") {
    el.timer.textContent = "0s";
    showFeedback(`Time's up! The missing piece was ${answer}. You lost a life.`, "error");
  } else {
    showFeedback(`Not quite - the missing piece was ${answer}. You lost a life.`, "error");
  }
}

function showNextButton() {
  el.next.textContent = "Next puzzle →";
  el.next.hidden = false;
  el.next.focus();
}

function resetPuzzleArea() {
  stopCountdown();
  el.card.classList.remove("correct", "wrong");
  el.next.hidden = true;
  el.image.hidden = true;
  el.loading.hidden = false;
  el.source.hidden = true;
  el.hintRow.hidden = true;
  el.gambleRow.hidden = true;
  el.gambleInput.checked = false;
  el.timerBar.hidden = true;
  el.timerBar.classList.remove("urgent");
  el.timer.classList.remove("urgent");
  if (state.game?.kingdom.timeLimitSeconds) el.timer.textContent = `${state.game.kingdom.timeLimitSeconds}s`;
  el.input.value = "";
  setFormEnabled(false);
  showFeedback("");
}

function stopCountdown() {
  state.countdown?.stop();
  state.countdown = null;
}

function setFormEnabled(enabled) {
  el.input.disabled = !enabled;
  el.submit.disabled = !enabled;
}

function showFeedback(message, kind = "") {
  el.feedback.textContent = message;
  el.feedback.className = `feedback ${kind}`.trim();
}

async function reloadGame() {
  try {
    emit(GameEvents.GAME_LOADED, await api.gameState(sessionId));
  } catch (err) {
    if (!handleSessionEnded(err)) showFeedback(err.message, "error");
  }
}

await requirePlayer();
if (!sessionId) {
  location.replace("/");
} else {
  try {
    emit(GameEvents.GAME_LOADED, await api.gameState(sessionId));
  } catch (err) {
    if (!handleSessionEnded(err)) {
      if (err.status === 404) location.replace("/");
      else showFeedback(err.message, "error");
    }
  }
}
