// Test cases to check whether the Banana API response is handled correctly,
// including reading puzzle details and handling different errors.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BananaApiError,
  fetchBananaPuzzle,
  parseBananaResponse,
} from "../server/services/bananaService.js";

const SAMPLE =
  '{ "question" : "https://www.sanfoh.com/uob/banana/data/example.png" , "solution" : 5 }';

function fakeFetch({ status = 200, body = SAMPLE, fail } = {}) {
  return async () => {
    if (fail) throw new Error(fail);
    return new Response(body, { status, headers: { "content-type": "text/html" } });
  };
}

test("parses the real Banana API response format", () => {
  assert.deepEqual(parseBananaResponse(SAMPLE), {
    imageUrl: "https://www.sanfoh.com/uob/banana/data/example.png",
    solution: 5,
  });
});

test("rejects malformed JSON", () => {
  assert.throws(() => parseBananaResponse("<html>oops</html>"), BananaApiError);
});

test("rejects missing or non-integer solution", () => {
  assert.throws(() => parseBananaResponse('{"question":"https://x.test/a.png"}'), BananaApiError);
  assert.throws(
    () => parseBananaResponse('{"question":"https://x.test/a.png","solution":"5"}'),
    BananaApiError
  );
});

test("rejects non-HTTP question URLs", () => {
  assert.throws(
    () => parseBananaResponse('{"question":"file:///etc/passwd","solution":1}'),
    BananaApiError
  );
});

test("fetchBananaPuzzle returns a puzzle even though content-type is text/html", async () => {
  const puzzle = await fetchBananaPuzzle({ fetchImpl: fakeFetch() });
  assert.equal(puzzle.solution, 5);
});

test("fetchBananaPuzzle wraps HTTP errors", async () => {
  await assert.rejects(fetchBananaPuzzle({ fetchImpl: fakeFetch({ status: 503 }) }), BananaApiError);
});

test("fetchBananaPuzzle wraps network failures", async () => {
  await assert.rejects(
    fetchBananaPuzzle({ fetchImpl: fakeFetch({ fail: "ECONNREFUSED" }) }),
    /unreachable/
  );
});
