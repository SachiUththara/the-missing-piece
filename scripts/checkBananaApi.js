// Checks the Banana API is working and can fetch the puzzle image.
// Displays the puzzle details and responce time.
import { fetchBananaPuzzle, fetchPuzzleImage } from "../server/services/bananaService.js";

try {
  const started = Date.now();
  const puzzle = await fetchBananaPuzzle();
  const image = await fetchPuzzleImage(puzzle.imageUrl);
  console.log("Banana API reachable");
  console.log(`  image URL : ${puzzle.imageUrl}`);
  console.log(`  image     : ${image.contentType}, ${image.body.length} bytes`);
  console.log(`  solution  : ${puzzle.solution}`);
  console.log(`  round trip: ${Date.now() - started} ms`);
} catch (err) {
  console.error(`Banana API check failed: ${err.message}`);
  process.exitCode = 1;
}
