// Provides reusable helper functions for creating HTML elements, formatting dates and times, 
// reading game session IDs, and displaying achievement badges.
export function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === "dataset") Object.assign(node.dataset, value);
    else if (key in node) node[key] = value;
    else node.setAttribute(key, value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

export function formatDate(ms) {
  return new Date(ms).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export function formatSeconds(ms) {
  return `${(ms / 1000).toFixed(1)} s`;
}

export function sessionIdFromUrl() {
  const id = new URLSearchParams(location.search).get("session");
  return id && /^\d+$/.test(id) ? id : null;
}

export function achievementBadge({ icon, name, description, unlocked = true }) {
  return h(
    "li",
    { className: unlocked ? "achievement" : "achievement locked" },
    h("span", { className: "achievement-icon", "aria-hidden": "true" }, unlocked ? icon : "🔒"),
    h("div", {}, h("strong", {}, name), h("p", {}, description))
  );
}
