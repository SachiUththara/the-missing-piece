# The Missing Piece

## About the Game

The Missing Piece is a web-based maths puzzle adventure game. Players
visit magical kingdoms and solve puzzles to restore their energy
crystals.

The game has three kingdoms:

-   **Enchanted Forest** -- the first kingdom. Players answer five
    puzzles and start with three lives.
-   **Frozen Peaks** -- players answer puzzles against a timer. They can
    also earn extra points for answering quickly.
-   **Desert of Secrets** -- players answer two puzzles. They have two
    lives and can choose to gamble for extra points.

Players get 100 points and 10 XP for each correct answer. A wrong answer
or a timeout costs one life. Players need to complete the required
number of puzzles correctly to restore a kingdom and unlock the next
one.

Players can create an account and log in. Their scores and game progress
are saved. The game also includes achievements, a leaderboard,
motivational quotes and sound effects.

The game can adjust the time and hints based on the player's recent
answers. This helps make the challenges easier or harder depending on
the player's performance.

## APIs Used

### 1. Banana API

The game uses the University of Bedfordshire Banana API to get maths
puzzles.

API documentation: https://marcconrad.com/uob/banana/doc.php

The server sends a request to the Banana API and receives the puzzle
image and its answer. The puzzle is shown to the player. The correct
answer stays on the server, and the server checks the answer submitted
by the player.

### 2. ZenQuotes API

The game uses the ZenQuotes API to get motivational quotes.

Website: https://zenquotes.io/

The quotes are shown in the game to encourage players. The server keeps
a cache of quotes and can show built-in quotes if the API is not
available.

### Browser Web Audio API

The game also uses the browser's Web Audio API to play simple sound
effects. This is a built-in browser feature, not an external website
API.

## Technologies Used

-   HTML
-   CSS
-   JavaScript
-   Node.js
-   Express
-   SQLite

## How to Run the Game

1.  Install Node.js version 22.13 or newer.
2.  Open the project folder in a terminal.
3.  Run `npm install`.
4.  Run `npm start`.
5.  Open http://localhost:3000 in your browser.
