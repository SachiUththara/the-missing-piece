// Sets up a temporary test server and provides helper functions for creating test clients and registering test users.
import { createApp } from "../server/app.js";
import { openDatabase } from "../server/database/connection.js";

export async function startTestServer(options = {}) {
  const db = options.db ?? openDatabase(":memory:");
  
  const offlineQuotes = async () => {
    throw new Error("no network in tests");
  };
  const app = createApp({ db, fetchQuotes: offlineQuotes, ...options });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  function newClient() {
    let cookie = "";
    async function send(method, path, body) {
      const headers = {};
      if (cookie) headers.cookie = cookie;
      if (method !== "GET") headers["content-type"] = "application/json";
      const res = await fetch(base + path, {
        method,
        headers,
        body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
      });
      for (const setCookie of res.headers.getSetCookie()) {
        const pair = setCookie.split(";")[0];
        cookie = /=$/.test(pair) || /Expires=Thu, 01 Jan 1970/i.test(setCookie) ? "" : pair;
      }
      return res;
    }
    return {
      get: (path) => send("GET", path),
      post: (path, body) => send("POST", path, body),
      cookie: () => cookie,
      setCookie: (value) => (cookie = value),
    };
  }

  return { base, db, app, server, newClient, close: () => server.close() };
}

export async function registeredClient(ctx, username = "nova", password = "correct-horse") {
  const client = ctx.newClient();
  const res = await client.post("/api/auth/register", { username, password, displayName: `Explorer ${username}` });
  if (res.status !== 201) throw new Error(`register failed: ${res.status} ${await res.text()}`);
  return client;
}
