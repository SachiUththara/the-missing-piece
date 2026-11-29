// Defines the game's custom events and provides functions
const bus = new EventTarget();

export const GameEvents = Object.freeze({
  
  LOGIN_SUBMITTED: "loginSubmitted",
  REGISTER_SUBMITTED: "registerSubmitted",
  AUTH_SUCCEEDED: "authSucceeded",
  AUTH_FAILED: "authFailed",
  LOGOUT_REQUESTED: "logoutRequested",
  TWO_FACTOR_REQUIRED: "twoFactorRequired", 
  TWO_FACTOR_SUBMITTED: "twoFactorSubmitted", 

  KINGDOM_SELECTED: "kingdomSelected",

  KINGDOM_UNLOCKED: "kingdomUnlocked",

  HINT_REQUESTED: "hintRequested",
  HINT_RECEIVED: "hintReceived",
  ACHIEVEMENT_UNLOCKED: "achievementUnlocked",

  KINGDOM_RESTORED: "kingdomRestored",
  SOUND_TOGGLED: "soundToggled",

  GAME_LOADED: "gameLoaded",
  QUESTION_REQUESTED: "questionRequested",
  QUESTION_LOADED: "questionLoaded",
  QUESTION_FAILED: "questionFailed",
  ANSWER_SUBMITTED: "answerSubmitted",
  ANSWER_VALIDATED: "answerValidated",
  TIMER_STARTED: "timerStarted",
  TIMER_TICK: "timerTick",
  TIMER_EXPIRED: "timerExpired",
  LIFE_LOST: "lifeLost",
  SCORE_CHANGED: "scoreChanged",
  GAME_COMPLETED: "gameCompleted",
});

export function emit(name, detail) {
  bus.dispatchEvent(new CustomEvent(name, { detail }));
}

export function on(name, handler) {
  const listener = (event) => handler(event.detail);
  bus.addEventListener(name, listener);
  return () => bus.removeEventListener(name, listener);
}
