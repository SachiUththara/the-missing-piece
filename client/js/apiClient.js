// Handles communication with the backend API, including authentication, player progress, kingdoms, and game related requests.
export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function request(path, { method = "GET", body } = {}) {
  const isWrite = method !== "GET";
  const response = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: isWrite ? { "Content-Type": "application/json" } : {},
    body: isWrite ? JSON.stringify(body ?? {}) : undefined,
  });
  if (response.status === 204) return null;

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(data.error || `Request failed (HTTP ${response.status})`, response.status);
  }
  return data;
}

const game = (id) => `/api/games/${encodeURIComponent(id)}`;

export const api = {
  
  me: () => request("/api/auth/me"),
  register: (details) => request("/api/auth/register", { method: "POST", body: details }),
  login: (credentials) => request("/api/auth/login", { method: "POST", body: credentials }),
  logout: () => request("/api/auth/logout", { method: "POST" }),

  loginTwoFactor: (challengeToken, code) => request("/api/auth/login/2fa", { method: "POST", body: { challengeToken, code } }),
  twoFactorSetup: () => request("/api/auth/2fa/setup", { method: "POST" }),
  twoFactorEnable: (code) => request("/api/auth/2fa/enable", { method: "POST", body: { code } }),
  twoFactorDisable: (password, code) => request("/api/auth/2fa/disable", { method: "POST", body: { password, code } }),

  kingdoms: () => request("/api/kingdoms"),
  myGames: () => request("/api/players/me/games"),
  myProgress: () => request("/api/players/me/progress"),
  myAchievements: () => request("/api/players/me/achievements"),
  leaderboard: () => request("/api/leaderboard"),
  randomQuote: () => request("/api/quotes/random"),

  startGame: (kingdomId) => request("/api/games/start", { method: "POST", body: { kingdomId } }),
  gameState: (sessionId) => request(`${game(sessionId)}/current`),
  nextQuestion: (sessionId) => request(`${game(sessionId)}/next`, { method: "POST" }),
  submitAnswer: (sessionId, questionNumber, answer, gamble = false) =>
    request(`${game(sessionId)}/answer`, { method: "POST", body: { questionNumber, answer, gamble } }),
  timeOut: (sessionId, questionNumber) =>
    request(`${game(sessionId)}/timeout`, { method: "POST", body: { questionNumber } }),
  results: (sessionId) => request(`${game(sessionId)}/results`),
  hint: (sessionId, questionNumber) =>
    request(`${game(sessionId)}/hint`, { method: "POST", body: { questionNumber } }),
};
