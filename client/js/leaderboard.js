// Fetches and displays leaderboard rankings with player details and error handling.
import { api } from "./apiClient.js";
import { handleSessionEnded, requirePlayer } from "./session.js";
import { h } from "./dom.js";

const $ = (id) => document.getElementById(id);
const MEDALS = { 1: "🥇", 2: "🥈", 3: "🥉" };

function render({ entries, you, rankedPlayers }) {
  $("your-rank").textContent =
    you.rank === null
      ? "Score your first points to join the leaderboard."
      : `You are ranked ${you.rank} of ${rankedPlayers} with ${you.totalPoints.toLocaleString()} points.`;
  $("board-empty").hidden = entries.length > 0;
  $("board-rows").replaceChildren(
    ...entries.map((entry) =>
      h(
        "tr",
        { className: entry.isYou ? "row-you" : "" },
        h("td", {}, MEDALS[entry.rank] ?? entry.rank),
        h("td", {}, entry.displayName, entry.isYou ? h("span", { className: "you-tag" }, " (you)") : null),
        h("td", {}, entry.level),
        h("td", {}, entry.totalPoints.toLocaleString()),
        h("td", {}, entry.kingdomsRestored),
        h("td", {}, entry.achievements)
      )
    )
  );
}

await requirePlayer();
try {
  render(await api.leaderboard());
} catch (err) {
  if (!handleSessionEnded(err)) $("board-error").textContent = err.message;
}
