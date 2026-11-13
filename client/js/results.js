// Handles the results page by displaying round performance, scores, achievements, and 
// unlocked kingdoms, while allowing players to replay or start a new kingdom.
import { api } from "./apiClient.js";
import { emit, on, GameEvents } from "./eventBus.js";
import { handleSessionEnded, requirePlayer } from "./session.js";
import { achievementBadge, formatSeconds, h, sessionIdFromUrl } from "./dom.js";
import { showQuote } from "./quote.js";

const $ = (id) => document.getElementById(id);
const sessionId = sessionIdFromUrl();
let kingdomId = null;

const OUTCOMES = {
  restored: { icon: "🏆", title: "Kingdom restored!", message: (r) => `You recovered ${r.correctCount} of ${r.totalQuestions} missing pieces and the ${r.kingdom.crystal} shines again.` },
  incomplete: { icon: "🧩", title: "Round complete", message: (r) => `You found ${r.correctCount} of ${r.totalQuestions}. You need ${r.passMark} to restore the kingdom - try again!` },
  "out-of-lives": { icon: "💔", title: "Out of lives", message: (r) => `The darkness won this time after ${r.questions.length} puzzles. Every attempt makes you stronger.` },
  abandoned: { icon: "⏸", title: "Round abandoned", message: () => "This round was left unfinished when a new one was started." },
};

const RESULT_LABELS = { correct: "✔ Correct", wrong: "✖ Wrong", timeout: "⏱ Time's up" };

function render(results) {
  kingdomId = results.kingdom.id;
  const view = OUTCOMES[results.outcome];
  $("result-hero").className = `result-hero result-${results.outcome}`;
  $("result-icon").textContent = view.icon;
  $("result-kingdom").textContent = results.kingdom.name;
  $("result-title").textContent = view.title;
  $("result-message").textContent = view.message(results);

  const image = $("result-image");
  image.src = results.kingdom.imageUrl;
  image.alt = results.passed ? `${results.kingdom.name}, restored` : `${results.kingdom.name}, still in shadow`;
  image.hidden = false;
  if (results.passed) {
    const bonus = results.crystalBonus > 0 ? ` · +${results.crystalBonus} crystal bonus points (included in the score)` : "";
    $("result-crystal").textContent = `💎 ${results.kingdom.crystal} recovered${bonus}`;
    $("result-crystal").hidden = false;
  }
  showQuote($("result-quote"));

  $("result-correct").textContent = `${results.correctCount} / ${results.totalQuestions}`;
  $("result-score").textContent = results.score.toLocaleString();
  $("result-xp").textContent = `+${results.xp}`;
  $("result-lives").textContent = results.livesRemaining;

  $("result-rows").replaceChildren(
    ...results.questions.map((q) =>
      h(
        "tr",
        { className: `row-${q.outcome}` },
        h("td", {}, q.questionNumber),
        h("td", {}, q.submittedAnswer ?? "–"),
        h("td", {}, q.correctAnswer),
        h("td", {}, RESULT_LABELS[q.outcome], q.gambled ? " · 🎲 gamble" : ""),
        h("td", {}, q.timeTakenMs === null ? "–" : formatSeconds(q.timeTakenMs)),
        h("td", {}, q.pointsAwarded)
      )
    )
  );

  for (const kingdom of results.unlockedKingdoms ?? []) emit(GameEvents.KINGDOM_UNLOCKED, kingdom);

  const earned = results.achievements ?? [];
  $("earned").hidden = earned.length === 0;
  $("earned-list").replaceChildren(...earned.map((achievement) => achievementBadge(achievement)));
}

$("play-again").addEventListener("click", () => {
  if (kingdomId) emit(GameEvents.KINGDOM_SELECTED, { kingdomId });
});

$("play-unlocked").addEventListener("click", (event) => {
  emit(GameEvents.KINGDOM_SELECTED, { kingdomId: event.currentTarget.dataset.kingdomId });
});

on(GameEvents.KINGDOM_UNLOCKED, ({ id, name }) => {
  $("unlock-title").textContent = `${name} unlocked!`;
  $("play-unlocked").dataset.kingdomId = id;
  $("unlock-banner").hidden = false;
});

on(GameEvents.KINGDOM_SELECTED, async ({ kingdomId: id }) => {
  $("play-again").disabled = true;
  $("play-unlocked").disabled = true;
  $("results-error").textContent = "Summoning your first puzzle…";
  try {
    const game = await api.startGame(id);
    location.href = `/game.html?session=${game.sessionId}`;
  } catch (err) {
    if (handleSessionEnded(err)) return;
    $("results-error").textContent = err.message;
    $("play-again").disabled = false;
    $("play-unlocked").disabled = false;
  }
});

await requirePlayer();
if (!sessionId) {
  location.replace("/");
} else {
  try {
    render(await api.results(sessionId));
  } catch (err) {
    if (handleSessionEnded(err)) {
      // redirected to login
    } else if (err.status === 409) {
      location.replace(`/game.html?session=${sessionId}`); // still being played
    } else if (err.status === 404) {
      location.replace("/");
    } else {
      $("results-error").textContent = err.message;
    }
  }
}
