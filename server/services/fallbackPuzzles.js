// Simple random math puzzles to use when the Banana API is unavailable.
function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

export function createFallbackPuzzle() {
  const solution = randomInt(0, 9);
  const other = randomInt(1, 9);
  const total = solution + other;
  const solutionFirst = Math.random() < 0.5;
  const equation = solutionFirst ? `? + ${other} = ${total}` : `${other} + ? = ${total}`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="240" viewBox="0 0 480 240">
  <rect width="480" height="240" rx="18" fill="#fffaf0"/>
  <text x="240" y="62" text-anchor="middle" font-family="Georgia, serif" font-size="22" fill="#7a5c1e">Offline practice puzzle</text>
  <text x="240" y="150" text-anchor="middle" font-family="Georgia, serif" font-size="64" font-weight="bold" fill="#2b1d4f">${equation}</text>
  <text x="240" y="205" text-anchor="middle" font-family="Georgia, serif" font-size="18" fill="#7a5c1e">Find the missing piece</text>
</svg>`;

  return { svg, solution };
}
