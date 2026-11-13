// Displays temporary toast notifications, including achievement-unlocked alerts, using the game event system.
import { on, GameEvents } from "./eventBus.js";
import { h } from "./dom.js";

function container() {
  let box = document.getElementById("toasts");
  if (!box) {
    box = h("div", { id: "toasts", className: "toasts", role: "status", "aria-live": "polite" });
    document.body.append(box);
  }
  
  if (box.showPopover) {
    box.popover = "manual";
    if (box.matches(":popover-open")) box.hidePopover();
    box.showPopover(); // reopening puts it on top of anything opened before
  }
  return box;
}

export function showToast({ icon, title, text }) {
  const toast = h(
    "div",
    { className: "toast" },
    h("span", { className: "toast-icon", "aria-hidden": "true" }, icon),
    h("div", {}, h("strong", {}, title), h("p", {}, text))
  );
  container().append(toast);
  setTimeout(() => toast.classList.add("leaving"), 5000);
  setTimeout(() => toast.remove(), 5600);
}

on(GameEvents.ACHIEVEMENT_UNLOCKED, ({ icon, name, description }) => {
  showToast({ icon, title: `Achievement unlocked: ${name}`, text: description });
});
