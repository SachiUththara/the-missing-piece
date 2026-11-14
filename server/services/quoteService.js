// Provides quote retrieval, validation, caching, and offline fallback quotes using the ZenQuotes API.
import { config } from "../config.js";

export const QUOTE_CREDIT = Object.freeze({
  text: "Inspirational quotes provided by ZenQuotes API",
  url: "https://zenquotes.io/",
});

export const FALLBACK_QUOTES = Object.freeze([
  { text: "It always seems impossible until it's done.", author: "Nelson Mandela" },
  { text: "Do what you can, with what you have, where you are.", author: "Theodore Roosevelt" },
  { text: "It does not matter how slowly you go as long as you do not stop.", author: "Confucius" },
  { text: "The expert in anything was once a beginner.", author: "Helen Hayes" },
  { text: "Believe you can and you're halfway there.", author: "Theodore Roosevelt" },
  { text: "Energy and persistence conquer all things.", author: "Benjamin Franklin" },
  { text: "A journey of a thousand miles begins with a single step.", author: "Lao Tzu" },
  { text: "Fall seven times, stand up eight.", author: "Japanese proverb" },
].map(Object.freeze));

export class QuoteApiError extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = "QuoteApiError";
  }
}

export async function fetchZenQuotes({ url = config.quotesApiUrl, timeoutMs = config.quotesTimeoutMs } = {}) {
  let response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), headers: { accept: "application/json" } });
  } catch (err) {
    throw new QuoteApiError(`Quote API could not be reached: ${err.message}`, { cause: err });
  }
  if (!response.ok) throw new QuoteApiError(`Quote API answered HTTP ${response.status}`);
  try {
    return JSON.parse(await response.text());
  } catch (err) {
    throw new QuoteApiError("Quote API did not return JSON", { cause: err });
  }
}

export function cleanQuotes(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item) => item && typeof item.q === "string" && typeof item.a === "string")
    .map((item) => ({ text: item.q.trim(), author: item.a.trim() }))
    .filter(({ text, author }) => text.length >= 10 && text.length <= 160 && author.length >= 1 && author.length <= 60)
    .filter(({ author }) => !/zenquotes/i.test(author));
}

export function createQuoteService({
  fetchQuotes = fetchZenQuotes,
  now = Date.now,
  random = Math.random,
  cacheMs = config.quoteCacheHours * 60 * 60 * 1000,
  retryMs = 5 * 60 * 1000, // after a failure, wait before asking ZenQuotes again
} = {}) {
  let cache = null; // { quotes, fetchedAt }
  let failedAt = null;
  let inFlight = null;

  async function refresh() {
    try {
      const quotes = cleanQuotes(await fetchQuotes());
      if (quotes.length === 0) throw new QuoteApiError("Quote API returned no usable quotes");
      cache = { quotes, fetchedAt: now() };
      failedAt = null;
    } catch (err) {
      failedAt = now();
      console.warn(`Quotes: ${err.message} - using ${cache ? "cached" : "built-in"} quotes`);
    }
  }

  async function ensureLoaded() {
    const fresh = cache && now() - cache.fetchedAt < cacheMs;
    const recentlyFailed = failedAt !== null && now() - failedAt < retryMs;
    if (fresh || recentlyFailed) return;
    inFlight ??= refresh().finally(() => (inFlight = null)); // one request at a time
    await inFlight;
  }

  async function randomQuote() {
    await ensureLoaded();
    const pool = cache ? cache.quotes : FALLBACK_QUOTES;
    const { text, author } = pool[Math.floor(random() * pool.length)];
    const source = cache ? "zenquotes" : "offline";
    return { text, author, source, credit: source === "zenquotes" ? QUOTE_CREDIT : null };
  }

  return { randomQuote };
}
