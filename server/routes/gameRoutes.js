// Defines the authenticated game routes for starting games, retrieving game states, submitting answers, 
// handling timeouts and hints, moving to the next question, and retrieving question images and results.
import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { HttpError } from "../utils/httpError.js";

function questionNumberFrom(value) {
  const number = typeof value === "string" ? Number(value) : value;
  if (!Number.isInteger(number) || number < 1 || number > 99) {
    throw new HttpError(400, "questionNumber must be a whole number");
  }
  return number;
}

export function createGameRouter(gameService) {
  const router = Router();
  router.use(requireAuth);

  router.post("/start", async (req, res) => {
    const kingdomId = req.body?.kingdomId;
    if (typeof kingdomId !== "string") throw new HttpError(400, "kingdomId is required");
    res.status(201).json(await gameService.startGame(req.player.id, kingdomId));
  });

  router.get("/:id/current", (req, res) => {
    res.json(gameService.getState(req.player.id, req.params.id));
  });

  router.post("/:id/answer", (req, res) => {
    const questionNumber = questionNumberFrom(req.body?.questionNumber);
    const answer = req.body?.answer;
    if (!Number.isInteger(answer) || answer < 0 || answer > 999) {
      throw new HttpError(400, "Answer must be a whole number");
    }
    
    const gamble = req.body?.gamble ?? false;
    if (typeof gamble !== "boolean") throw new HttpError(400, "gamble must be true or false");
    res.json(gameService.submitAnswer(req.player.id, req.params.id, questionNumber, answer, { gamble }));
  });

  router.post("/:id/timeout", (req, res) => {
    const questionNumber = questionNumberFrom(req.body?.questionNumber);
    res.json(gameService.expireQuestion(req.player.id, req.params.id, questionNumber));
  });

  router.post("/:id/hint", (req, res) => {
    const questionNumber = questionNumberFrom(req.body?.questionNumber);
    res.json(gameService.requestHint(req.player.id, req.params.id, questionNumber));
  });

  router.post("/:id/next", async (req, res) => {
    res.status(201).json(await gameService.nextQuestion(req.player.id, req.params.id));
  });

  router.get("/:id/questions/:n/image", (req, res) => {
    const { contentType, body } = gameService.getQuestionImage(
      req.player.id,
      req.params.id,
      questionNumberFrom(req.params.n)
    );
    res.set("Cache-Control", "private, max-age=3600").type(contentType).send(body);
  });

  router.get("/:id/results", (req, res) => {
    res.json(gameService.getResults(req.player.id, req.params.id));
  });

  return router;
}
