// Displays a kingdom restoration dialog with rewards, unlocks, and a quote.
import { on, GameEvents } from "./eventBus.js";
import { h } from "./dom.js";
import { showQuote } from "./quote.js";

function buildDialog({ kingdom, unlockedKingdoms, resultsUrl }) {
  const quote = h("figure", { className: "quote", hidden: true });
  const close = h("button", { type: "button", className: "ghost-button" }, "Close");
  const results = h("a", { className: "primary-button", href: resultsUrl }, "See results →");

  const dialog = h(
    "dialog",
    { className: `restore-dialog restore-${kingdom.id}`, "aria-labelledby": "restore-title" },
    h("img", { className: "restore-image", src: kingdom.imageUrl, alt: `${kingdom.name}, restored`, width: 640, height: 400 }),
    h(
      "div",
      { className: "restore-body" },
      h("p", { className: "eyebrow" }, "✦ Kingdom restored ✦"),
      h("h2", { id: "restore-title" }, `${kingdom.name} is restored!`),
      h(
        "p",
        {},
        `You found ${kingdom.correctCount} of ${kingdom.totalQuestions} missing pieces and recovered the `,
        h("strong", {}, kingdom.crystal),
        "."
      ),
      kingdom.crystalBonus > 0
        ? h("p", { className: "restore-bonus" }, `💎 Crystal reward: +${kingdom.crystalBonus} bonus points (round score ${kingdom.score})`)
        : null,
      unlockedKingdoms.map(({ name }) => h("p", { className: "restore-unlock" }, `🔓 ${name} is now unlocked!`)),
      quote,
      h("div", { className: "actions" }, close, results)
    )
  );

  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => dialog.remove());
  // A click on the dark backdrop (outside the box) also closes it.
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  return { dialog, quote, results };
}

on(GameEvents.KINGDOM_RESTORED, (detail) => {
  const { dialog, quote, results } = buildDialog(detail);
  document.body.append(dialog);
  dialog.showModal();
  results.focus();
  showQuote(quote);
});
