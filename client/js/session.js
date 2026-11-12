// Manages player sessions, checks authentication status, displays player details, and handles logout and session expiry.
import { api } from "./apiClient.js";
import { emit, on, GameEvents } from "./eventBus.js";

const LOGIN_PAGE = "/login.html";

export function goToLogin() {
  location.replace(LOGIN_PAGE);
}

export function handleSessionEnded(err) {
  if (err?.status === 401) {
    goToLogin();
    return true;
  }
  return false;
}

export async function requirePlayer() {
  try {
    const { player } = await api.me();
    renderPlayerBar(player);
    return player;
  } catch (err) {
    if (handleSessionEnded(err)) return new Promise(() => {}); 
    throw err;
  }
}

function renderPlayerBar(player) {
  const bar = document.getElementById("player-bar");
  if (!bar) return;
  document.getElementById("player-name").textContent = player.displayName;
  bar.hidden = false;
  document.getElementById("logout-button").addEventListener("click", () => {
    emit(GameEvents.LOGOUT_REQUESTED);
  });
}

on(GameEvents.LOGOUT_REQUESTED, async () => {
  try {
    await api.logout(); 
  } finally {
    goToLogin();
  }
});
