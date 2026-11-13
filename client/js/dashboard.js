// Handles the main dashboard by displaying player stats, available kingdoms, 
// game progress, recent rounds, and achievements, while allowing players to continue or start a game.
import { api } from "./apiClient.js";
import { emit, on, GameEvents } from "./eventBus.js";
import { handleSessionEnded, requirePlayer } from "./session.js";
import { achievementBadge, formatDate, h } from "./dom.js";
import { showQuote } from "./quote.js";
import "./sound.js";

const $ = (id) => document.getElementById(id);
let activeGame = null;
let starting = false;

function renderStats(player, stats) {
  $("welcome-name").textContent = player.displayName;
  $("stat-level").textContent = player.level;
  $("stat-points").textContent = player.totalPoints.toLocaleString();
  $("stat-xp").textContent = player.totalXp.toLocaleString();
  $("stat-played").textContent = stats.gamesPlayed;
  $("stat-restored").textContent = stats.kingdomsRestored;
  $("stat-best").textContent = stats.bestScore.toLocaleString();
}

function renderContinue(game) {
  activeGame = game;
  $("continue-card").hidden = !game;
  if (!game) return;
  $("continue-title").textContent = game.kingdom.name;
  $("continue-detail").textContent =
    `Puzzle ${game.questionNumber} of ${game.totalQuestions} · ${game.livesRemaining} lives left · ${game.score} points`;
  $("continue-link").href = `/game.html?session=${game.sessionId}`;
}

function kingdomRules(kingdom) {
  const time = kingdom.timeLimitSeconds ? `${kingdom.timeLimitSeconds} s each` : "untimed";
  const parts = [`${kingdom.questions} puzzles`, time, `${kingdom.startingLives} lives`];
  if (kingdom.speedBonus) parts.push("speed bonus");
  if (kingdom.gamble) parts.push(`gamble for ${kingdom.gamble.points}`);
  return parts.join(" · ");
}

function kingdomStatus(kingdom, progress) {
  if (!kingdom.unlocked) return h("span", { className: "kingdom-lock" }, "🔒 ", kingdom.lockedReason);
  return [
    h("span", { className: "kingdom-rules" }, kingdomRules(kingdom)),
    progress?.restored ? h("span", { className: "badge badge-restored kingdom-badge" }, `✔ Restored · ${kingdom.crystal.name}`) : null,
    progress?.roundsPlayed
      ? h(
          "span",
          { className: "kingdom-best" },
          `Best ${progress.bestScore} pts · ${progress.bestCorrect}/${kingdom.questions} · ${progress.roundsPlayed} ${progress.roundsPlayed === 1 ? "round" : "rounds"}`
        )
      : null,
  ];
}

function renderKingdoms(kingdoms, progressList) {
  const progressById = new Map(progressList.map((p) => [p.kingdomId, p]));
  const grid = $("kingdom-grid");
  grid.replaceChildren(
    ...kingdoms.map((kingdom) =>
      h(
        "button",
        {
          type: "button",
          className: `kingdom-card kingdom-${kingdom.id}${kingdom.playable && !kingdom.unlocked ? " locked" : ""}`,
          disabled: !kingdom.playable || !kingdom.unlocked,
          dataset: { kingdomId: kingdom.id },
        },
        h("img", { className: "kingdom-image", src: kingdom.imageUrl, alt: "", width: 320, height: 200 }),
        h("span", { className: "kingdom-number" }, `Kingdom ${kingdom.order}`),
        h("span", { className: "kingdom-name" }, kingdom.name),
        h("span", { className: "kingdom-description" }, kingdom.description),
        kingdomStatus(kingdom, progressById.get(kingdom.id))
      )
    )
  );
  grid.removeAttribute("aria-busy");
}

const OUTCOME_LABELS = {
  restored: "Restored",
  incomplete: "Incomplete",
  "out-of-lives": "Out of lives",
  abandoned: "Abandoned",
};

function outcomeOf(game) {
  if (game.status === "failed") return "out-of-lives";
  if (game.status === "abandoned") return "abandoned";
  return game.passed ? "restored" : "incomplete";
}

function renderRecent(games) {
  $("recent-empty").hidden = games.length > 0;
  $("recent-list").replaceChildren(
    ...games.map((game) => {
      const outcome = outcomeOf(game);
      return h(
        "li",
        {},
        h(
          "a",
          { href: `/results.html?session=${game.sessionId}`, className: "recent-row" },
          h("span", { className: "recent-kingdom" }, game.kingdom.name),
          h("span", { className: "recent-date" }, formatDate(game.startedAt)),
          h("span", { className: "recent-score" }, `${game.correctCount}/${game.totalQuestions} · ${game.score} pts`),
          h("span", { className: `badge badge-${outcome}` }, OUTCOME_LABELS[outcome])
        )
      );
    })
  );
}

$("kingdom-grid").addEventListener("click", (event) => {
  const card = event.target.closest("button[data-kingdom-id]");
  if (card && !card.disabled) emit(GameEvents.KINGDOM_SELECTED, { kingdomId: card.dataset.kingdomId });
});

on(GameEvents.KINGDOM_SELECTED, async ({ kingdomId }) => {
  if (starting) return;
  if (activeGame && !confirm("Starting a new round will abandon the round in progress. Continue?")) return;
  starting = true;
  $("dashboard-error").textContent = "Summoning your first puzzle…";
  try {
    const game = await api.startGame(kingdomId);
    location.href = `/game.html?session=${game.sessionId}`;
  } catch (err) {
    if (handleSessionEnded(err)) return;
    $("dashboard-error").textContent = err.message;
    starting = false;
  }
});

const player = await requirePlayer();
try {
  const [{ kingdoms }, games, progress, { achievements }] = await Promise.all([
    api.kingdoms(),
    api.myGames(),
    api.myProgress(),
    api.myAchievements(),
  ]);
  renderStats(player, games.stats);
  renderContinue(games.activeGame);
  renderKingdoms(kingdoms, progress.kingdoms);
  renderRecent(games.recentGames);
  showQuote($("welcome-quote"));
  $("achievement-list").replaceChildren(...achievements.map((achievement) => achievementBadge(achievement)));
} catch (err) {
  if (!handleSessionEnded(err)) $("dashboard-error").textContent = err.message;
}
