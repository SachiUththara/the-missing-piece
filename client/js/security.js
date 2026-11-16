// Security page: switch two-factor login (authenticator app codes) on and off.
// The server creates the secret and checks every code; this page only shows the key and sends codes.

import { api } from "./apiClient.js";
import { handleSessionEnded, requirePlayer } from "./session.js";

const $ = (id) => document.getElementById(id);
const el = {
  status: $("status-line"),
  offCard: $("off-card"),
  setupCard: $("setup-card"),
  onCard: $("on-card"),
  startSetup: $("start-setup"),
  key: $("setup-key"),
  link: $("setup-link"),
  enableForm: $("enable-form"),
  enableCode: $("enable-code"),
  disableForm: $("disable-form"),
  disablePassword: $("disable-password"),
  disableCode: $("disable-code"),
  error: $("security-error"),
};

function show(state) {
  el.offCard.hidden = state !== "off";
  el.setupCard.hidden = state !== "setup";
  el.onCard.hidden = state !== "on";
  el.status.textContent = state === "on" ? "✔ Two-factor login is ON for your account." : "Two-factor login is off.";
  el.status.classList.toggle("status-on", state === "on");
}

async function run(work) {
  el.error.textContent = "";
  try {
    await work();
  } catch (err) {
    if (!handleSessionEnded(err)) el.error.textContent = err.message;
  }
}

el.startSetup.addEventListener("click", () =>
  run(async () => {
    const { secret, otpauthUrl } = await api.twoFactorSetup();
    el.key.textContent = secret.match(/.{1,4}/g).join(" "); // groups of 4: easier to type
    el.link.href = otpauthUrl;
    show("setup");
    el.enableCode.focus();
  })
);

el.enableForm.addEventListener("submit", (event) => {
  event.preventDefault();
  run(async () => {
    await api.twoFactorEnable(el.enableCode.value.trim());
    el.enableCode.value = "";
    show("on");
  });
});

el.disableForm.addEventListener("submit", (event) => {
  event.preventDefault();
  run(async () => {
    await api.twoFactorDisable(el.disablePassword.value, el.disableCode.value.trim());
    el.disablePassword.value = "";
    el.disableCode.value = "";
    show("off");
  });
});

for (const input of [el.enableCode, el.disableCode]) {
  input.addEventListener("input", () => (input.value = input.value.replace(/\D/g, "")));
}

const player = await requirePlayer();
show(player.twoFactorEnabled ? "on" : "off");
