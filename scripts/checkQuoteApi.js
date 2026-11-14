//  Tests the ZenQuotes API connection and validates the returned quotes, reporting the results and handling API failures.
import { cleanQuotes, fetchZenQuotes } from "../server/services/quoteService.js";
import { config } from "../server/config.js";

console.log(`Calling ${config.quotesApiUrl} ...`);
const started = Date.now();
try {
  const raw = await fetchZenQuotes();
  const quotes = cleanQuotes(raw);
  console.log(`OK in ${Date.now() - started} ms: ${Array.isArray(raw) ? raw.length : 0} received, ${quotes.length} usable.`);
  if (quotes[0]) console.log(`Example: "${quotes[0].text}" - ${quotes[0].author}`);
  if (quotes.length === 0) process.exitCode = 1;
} catch (err) {
  console.error(`FAILED: ${err.message}`);
  console.error("The game still works: it shows its built-in quotes instead.");
  process.exitCode = 1;
}
