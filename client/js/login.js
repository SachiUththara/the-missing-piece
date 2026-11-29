// Handles the login and registration form, validates user input, and manages authentication events and responses.
import { api } from "./apiClient.js";
import { emit, on, GameEvents } from "./eventBus.js";

const $ = (id) => document.getElementById(id);
const el = {
  title: $("auth-title"),
  form: $("auth-form"),
  username: $("username"),
  displayNameField: $("display-name-field"),
  displayName: $("display-name"),
  password: $("password"),
  passwordHint: $("password-hint"),
  error: $("auth-error"),
  submit: $("auth-submit"),
  switchText: $("switch-text"),
  toggle: $("mode-toggle"),
  switchRow: $("auth-switch"),
  codeForm: $("code-form"),
  code: $("code"),
  codeError: $("code-error"),
  codeSubmit: $("code-submit"),
  codeCancel: $("code-cancel"),
};

let challengeToken = null;

let mode = "login";

function setMode(next) {
  mode = next;
  const registering = mode === "register";
  el.title.textContent = registering ? "Create your explorer" : "Welcome back, Explorer!";
  el.submit.textContent = registering ? "Create account" : "Enter the Kingdom";
  el.switchText.textContent = registering ? "Already have an account?" : "New explorer?";
  el.toggle.textContent = registering ? "Log in" : "Create an account";
  el.displayNameField.hidden = !registering;
  el.passwordHint.hidden = !registering;
  el.password.autocomplete = registering ? "new-password" : "current-password";
  showError("");
  el.username.focus();
}

function showError(message) {
  el.error.textContent = message;
}

function setBusy(busy) {
  el.submit.disabled = busy;
  el.toggle.disabled = busy;
}


el.toggle.addEventListener("click", () => setMode(mode === "login" ? "register" : "login"));

el.form.addEventListener("submit", (event) => {
  event.preventDefault(); 
  const details = { username: el.username.value.trim(), password: el.password.value };
  if (mode === "register") {
    details.displayName = el.displayName.value.trim();
    emit(GameEvents.REGISTER_SUBMITTED, details);
  } else {
    emit(GameEvents.LOGIN_SUBMITTED, details);
  }
});

el.codeForm.addEventListener("submit", (event) => {
  event.preventDefault();
  emit(GameEvents.TWO_FACTOR_SUBMITTED, { code: el.code.value.trim() });
});

el.code.addEventListener("input", () => {
  el.code.value = el.code.value.replace(/\D/g, "");
});

el.codeCancel.addEventListener("click", () => showPasswordStep(""));

async function authenticate(call) {
  setBusy(true);
  showError("");
  try {
    const result = await call();
    if (result.twoFactorRequired) {
      emit(GameEvents.TWO_FACTOR_REQUIRED, result);
      return;
    }
    const player = result.player;
    emit(GameEvents.AUTH_SUCCEEDED, player);
  } catch (err) {
    emit(GameEvents.AUTH_FAILED, { message: err.message });
  }
}

on(GameEvents.LOGIN_SUBMITTED, (credentials) => authenticate(() => api.login(credentials)));
on(GameEvents.REGISTER_SUBMITTED, (details) => authenticate(() => api.register(details)));

function showPasswordStep(message) {
  challengeToken = null;
  el.codeForm.hidden = true;
  el.form.hidden = false;
  el.switchRow.hidden = false;
  el.title.textContent = "Welcome back, Explorer!";
  setBusy(false);
  showError(message);
  el.password.value = "";
  el.password.focus();
}

on(GameEvents.TWO_FACTOR_REQUIRED, ({ challengeToken: token }) => {
  challengeToken = token;
  el.form.hidden = true;
  el.switchRow.hidden = true;
  el.codeForm.hidden = false;
  el.title.textContent = "Enter your code";
  el.codeError.textContent = "";
  el.code.value = "";
  el.codeSubmit.disabled = false;
  el.code.focus();
});

on(GameEvents.TWO_FACTOR_SUBMITTED, async ({ code }) => {
  if (!/^\d{6}$/.test(code)) {
    el.codeError.textContent = "Type the 6 digits from your app.";
    return;
  }
  el.codeSubmit.disabled = true;
  try {
    const { player } = await api.loginTwoFactor(challengeToken, code);
    emit(GameEvents.AUTH_SUCCEEDED, player);
  } catch (err) {
    // Expired or too many wrong codes, start again with the password.
    if (err.status === 429 || /expired/i.test(err.message)) return showPasswordStep(err.message);
    el.codeError.textContent = err.message;
    el.codeSubmit.disabled = false;
    el.code.select();
  }
});

on(GameEvents.AUTH_SUCCEEDED, () => {
  location.replace("/");
});

on(GameEvents.AUTH_FAILED, ({ message }) => {
  showError(message);
  setBusy(false);
  el.password.value = "";
  el.password.focus();
});

api.me().then(() => location.replace("/"), () => el.username.focus());
