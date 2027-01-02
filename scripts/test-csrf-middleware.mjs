import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { isCsrfRequestAllowed } from "@tanstack/start-client-core";

const options = { filter: (ctx) => ctx.handlerType === "serverFn" };
const sameOrigin = await isCsrfRequestAllowed(options, {
  request: new Request("https://schoolrise.example/_serverFn/test", {
    headers: {
      origin: "https://schoolrise.example",
      "sec-fetch-site": "same-origin",
    },
  }),
});
const crossSite = await isCsrfRequestAllowed(options, {
  request: new Request("https://schoolrise.example/_serverFn/test", {
    headers: {
      origin: "https://attacker.example",
      "sec-fetch-site": "cross-site",
    },
  }),
});
assert.equal(sameOrigin, true, "legitimate same-origin server calls remain available");
assert.equal(crossSite, false, "cross-site server calls are rejected");

const start = await readFile(new URL("../src/start.ts", import.meta.url), "utf8");
assert.match(start, /createCsrfMiddleware\(/, "global request middleware creates CSRF protection");
assert.match(start, /filter: \(ctx\) => ctx\.handlerType === "serverFn"/);
assert.match(start, /requestMiddleware: \[errorMiddleware, csrfMiddleware\]/);
console.log("PASS: same-origin server calls remain allowed; cross-site calls are blocked and globally wired.");
