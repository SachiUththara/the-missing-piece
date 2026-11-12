// validate requests are sent in JSON format.
import { HttpError } from "../utils/httpError.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function requireJsonForWrites(req, res, next) {
  const type = req.headers["content-type"] || "";
  if (!SAFE_METHODS.has(req.method) && !type.startsWith("application/json")) {
    throw new HttpError(415, "Requests must be sent as JSON");
  }
  next();
}
