// Tests the quote service, API handling, caching, and offline functionality.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import {
  FALLBACK_QUOTES, QUOTE_CREDIT, QuoteApiError, cleanQuotes, createQuoteService, fetchZenQuotes,
} from "../server/services/quoteService.js";
import { registeredClient, startTestServer } from "./helpers.js";

const zen = (q, a) => ({ q, a, h: `<blockquote>${q}</blockquote>` });
const sample = [zen("Keep going, the missing piece is near.", "A. Explorer"), zen("Every puzzle teaches something.", "B. Solver")];

test("cleanQuotes keeps plain text and drops malformed, too long and rate-limit entries", () => {
  const cleaned = cleanQuotes([
    zen("  Small steps every day.  ", " Anon "),
    { q: 42, a: "Bad" },
    null,
    zen("x".repeat(200), "Too Long"),
    zen("Too many requests. Obtain an auth key for unlimited access.", "zenquotes.io"),
    zen("Short", "Tiny"),
  ]);
  assert.deepEqual(cleaned, [{ text: "Small steps every day.", author: "Anon" }]);
  assert.deepEqual(cleanQuotes({ not: "an array" }), []);
});

test("one batch is fetched and cached; a new batch after the cache time", async () => {
  const clock = { time: 0 };
  let calls = 0;
  const service = createQuoteService({
    fetchQuotes: async () => (calls++, sample),
    now: () => clock.time,
    random: () => 0,
    cacheMs: 1000,
  });
  const quote = await service.randomQuote();
  assert.deepEqual(quote, { text: sample[0].q, author: sample[0].a, source: "zenquotes", credit: QUOTE_CREDIT });
  await service.randomQuote();
  assert.equal(calls, 1, "served from the cache");
  clock.time = 1500;
  await service.randomQuote();
  assert.equal(calls, 2, "refreshed after the cache time");
});

test("simultaneous requests share a single call to ZenQuotes", async () => {
  let calls = 0;
  const service = createQuoteService({ fetchQuotes: async () => (calls++, sample) });
  await Promise.all([service.randomQuote(), service.randomQuote(), service.randomQuote()]);
  assert.equal(calls, 1);
});

test("when ZenQuotes fails, built-in quotes are used and the retry waits", async () => {
  const clock = { time: 0 };
  let calls = 0;
  const service = createQuoteService({
    fetchQuotes: async () => {
      calls++;
      throw new QuoteApiError("down");
    },
    now: () => clock.time,
    retryMs: 1000,
  });
  const quote = await service.randomQuote();
  assert.equal(quote.source, "offline");
  assert.equal(quote.credit, null, "no ZenQuotes credit for our own quotes");
  assert.ok(FALLBACK_QUOTES.some((q) => q.text === quote.text));
  await service.randomQuote();
  assert.equal(calls, 1, "no retry straight away");
  clock.time = 1500;
  await service.randomQuote();
  assert.equal(calls, 2);
});

test("a failed refresh keeps the quotes already cached", async () => {
  const clock = { time: 0 };
  let up = true;
  const service = createQuoteService({
    fetchQuotes: async () => {
      if (!up) throw new QuoteApiError("down");
      return sample;
    },
    now: () => clock.time,
    cacheMs: 1000,
  });
  await service.randomQuote();
  up = false;
  clock.time = 5000;
  assert.equal((await service.randomQuote()).source, "zenquotes");
});

test("fetchZenQuotes turns HTTP errors and non-JSON into QuoteApiError", async () => {
  const server = http.createServer((req, res) => {
    if (req.url === "/ok") return res.end(JSON.stringify(sample));
    if (req.url === "/html") return res.end("<html>oops</html>");
    res.statusCode = 500;
    res.end();
  });
  await new Promise((resolve) => server.listen(0, resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.deepEqual(await fetchZenQuotes({ url: `${base}/ok`, timeoutMs: 2000 }), sample);
    await assert.rejects(fetchZenQuotes({ url: `${base}/html`, timeoutMs: 2000 }), QuoteApiError);
    await assert.rejects(fetchZenQuotes({ url: `${base}/fail`, timeoutMs: 2000 }), /HTTP 500/);
    await assert.rejects(fetchZenQuotes({ url: "http://127.0.0.1:1/none", timeoutMs: 2000 }), QuoteApiError);
  } finally {
    server.close();
  }
});

test("GET /api/quotes/random needs a login and returns a quote with its credit", async () => {
  const ctx = await startTestServer({ fetchQuotes: async () => sample });
  try {
    assert.equal((await fetch(`${ctx.base}/api/quotes/random`)).status, 401);
    const p = await registeredClient(ctx, "reader");
    const res = await p.get("/api/quotes/random");
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "no-store");
    const { quote } = await res.json();
    assert.ok(sample.some((s) => s.q === quote.text && s.a === quote.author));
    assert.deepEqual(quote.credit, QUOTE_CREDIT);
    assert.equal(JSON.stringify(quote).includes("<blockquote>"), false, "the HTML field is never passed on");
  } finally {
    ctx.close();
  }
});

test("the endpoint still answers when ZenQuotes is offline", async () => {
  const ctx = await startTestServer(); // helpers default: no network
  try {
    const p = await registeredClient(ctx, "offline");
    const { quote } = await (await p.get("/api/quotes/random")).json();
    assert.equal(quote.source, "offline");
  } finally {
    ctx.close();
  }
});
