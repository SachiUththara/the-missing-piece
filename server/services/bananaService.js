// Handles communication with the Banana API, including puzzle validation,
import { config } from "../config.js";

export class BananaApiError extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = "BananaApiError";
  }
}

// Validates the row response body and returns a normalised puzzle.
export function parseBananaResponse(body) {
  let data;
  try {
    data = JSON.parse(body);
  } catch (err) {
    throw new BananaApiError("Banana API returned malformed JSON", { cause: err });
  }

  if (typeof data?.question !== "string" || !Number.isInteger(data?.solution)) {
    throw new BananaApiError("Banana API response is missing question or solution");
  }

  let imageUrl;
  try {
    imageUrl = new URL(data.question);
  } catch (err) {
    throw new BananaApiError("Banana API question is not a valid URL", { cause: err });
  }
  if (imageUrl.protocol !== "https:" && imageUrl.protocol !== "http:") {
    throw new BananaApiError("Banana API question URL must use HTTP(S)");
  }

  return { imageUrl: imageUrl.href, solution: data.solution };
}

// Requests a new puzzle from the live Banana API.
export async function fetchBananaPuzzle({
  fetchImpl = fetch,
  url = config.bananaApiUrl,
  timeoutMs = config.bananaTimeoutMs,
} = {}) {
  let response;
  try {
    response = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    throw new BananaApiError(`Banana API is unreachable (${err.message})`, { cause: err });
  }

  if (!response.ok) {
    throw new BananaApiError(`Banana API responded with HTTP ${response.status}`);
  }

  return parseBananaResponse(await response.text());
}

// Downloads a puzzle image so our server can proxy it to the browser.
export async function fetchPuzzleImage(
  imageUrl,
  { fetchImpl = fetch, timeoutMs = config.bananaTimeoutMs } = {}
) {
  let response;
  try {
    response = await fetchImpl(imageUrl, { signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    throw new BananaApiError(`Puzzle image is unreachable (${err.message})`, { cause: err });
  }

  const contentType = response.headers.get("content-type") || "";
  if (!response.ok || !contentType.startsWith("image/")) {
    throw new BananaApiError(`Puzzle image request failed (HTTP ${response.status})`);
  }

  return { contentType, body: Buffer.from(await response.arrayBuffer()) };
}
