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
};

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

async function authenticate(call) {
  setBusy(true);
  showError("");
  try {
    const { player } = await call();
    emit(GameEvents.AUTH_SUCCEEDED, player);
  } catch (err) {
    emit(GameEvents.AUTH_FAILED, { message: err.message });
  }
}

on(GameEvents.LOGIN_SUBMITTED, (credentials) => authenticate(() => api.login(credentials)));
on(GameEvents.REGISTER_SUBMITTED, (details) => authenticate(() => api.register(details)));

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
