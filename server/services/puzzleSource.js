// Handles getting puzzles from the Banana API and uses a fallback puzzle if the API is not available.
import { config } from "../config.js";
import { BananaApiError, fetchBananaPuzzle, fetchPuzzleImage } from "./bananaService.js";
import { createFallbackPuzzle } from "./fallbackPuzzles.js";

export function createPuzzleSource({
  fetchPuzzle = fetchBananaPuzzle,
  fetchImage = fetchPuzzleImage,
  allowFallback = config.allowFallbackPuzzles,
} = {}) {
  async function next() {
    try {
      const { imageUrl, solution } = await fetchPuzzle();
      const { contentType, body } = await fetchImage(imageUrl);
      return { source: "banana", imageUrl, imageType: contentType, imageData: body, solution };
    } catch (err) {
      if (!allowFallback || !(err instanceof BananaApiError)) throw err;
      console.warn(`Using fallback puzzle: ${err.message}`);
      const { svg, solution } = createFallbackPuzzle();
      return {
        source: "fallback",
        imageUrl: null,
        imageType: "image/svg+xml",
        imageData: Buffer.from(svg),
        solution,
      };
    }
  }

  return { next };
}
