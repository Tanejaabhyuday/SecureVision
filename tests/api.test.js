import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../server/app.js";

const origin = "http://localhost:3100";
async function setup(t) {
  let clock = Date.now(),
    code;
  const app = createApp({
    path: ":memory:",
    origin,
    now: () => clock,
    deliver: async (_, value) => {
      code = value;
    },
    admin: "admin@example.test",
  });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    app.locals.close();
  });
  function browser() {
    const jar = new Map();
    async function call(path, body, source = origin) {
      const response = await fetch(
        "http://127.0.0.1:" + server.address().port + "/api/" + path,
        {
          method: body === undefined ? "GET" : "POST",
          headers: {
            Origin: source,
            "Content-Type": "application/json",
            Cookie: [...jar].map(([k, v]) => k + "=" + v).join("; "),
          },
          body: JSON.stringify(body),
        },
      );
      for (const cookie of response.headers.getSetCookie()) {
        const [k, v] = cookie.split(";")[0].split("=");
        jar.set(k, v);
      }
      return { status: response.status, ...(await response.json()) };
    }
    return { call, jar };
  }
  return {
    browser,
    code: () => code,
    advance: (ms) => (clock += ms),
    store: app.locals.store,
  };
}
const email = "student@example.test";
test("verified account, scoped history, role boundary, replay and logout", async (t) => {
  const f = await setup(t),
    b = f.browser();
  assert.equal((await b.call("account")).status, 401);
  await b.call("code/start", { email });
  assert.equal(
    (await f.browser().call("code/verify", { code: f.code() })).status,
    400,
  );
  assert.equal(
    (await b.call("code/verify", { code: f.code() })).risk.score,
    25,
  );
  assert.equal((await b.call("account")).email, email);
  assert.equal((await b.call("admin/events")).status, 403);
  assert.equal((await b.call("code/verify", { code: f.code() })).status, 400);
  const old = b.jar.get("session");
  await b.call("logout", {});
  b.jar.set("session", old);
  assert.equal((await b.call("account")).status, 401);
  await b.call("code/start", { email });
  assert.equal((await b.call("code/verify", { code: f.code() })).risk.score, 0);
});
test("medium risk cannot grant a session without a separate proof", async (t) => {
  const f = await setup(t),
    b = f.browser();
  await b.call("code/start", { email });
  await b.call("code/verify", { code: "abcdef" });
  const result = await b.call("code/verify", { code: f.code() });
  assert.equal(result.outcome, "step-up");
  assert.equal(result.risk.score, 40);
  assert.equal((await b.call("account")).status, 401);
});
test("high risk blocks access and expires after the failure window", async (t) => {
  const f = await setup(t),
    b = f.browser();
  await b.call("code/start", { email });
  for (let i = 0; i < 3; i++) await b.call("code/verify", { code: "invalid" });
  const out = await b.call("code/verify", { code: f.code() });
  assert.equal(out.outcome, "denied");
  assert.equal(out.risk.score, 70);
  assert.equal((await b.call("account")).status, 401);
  f.advance(16 * 60000);
  await b.call("code/start", { email });
  assert.equal(
    (await b.call("code/verify", { code: f.code() })).outcome,
    "allowed",
  );
});
test("code expiry, delivery limits, server session expiry and origin checks", async (t) => {
  const f = await setup(t),
    b = f.browser();
  assert.equal(
    (await b.call("code/start", { email }, "https://other.test")).status,
    403,
  );
  await b.call("code/start", { email });
  f.advance(300001);
  assert.equal((await b.call("code/verify", { code: f.code() })).status, 400);
  await b.call("code/start", { email });
  await b.call("code/verify", { code: f.code() });
  for (let i = 0; i < 6; i++) await b.call("code/start", { email });
  assert.equal((await b.call("code/start", { email })).status, 429);
  f.advance(30 * 60000 + 1);
  assert.equal((await b.call("account")).status, 401);
});
test("admin can review multiple accounts while member history stays personal", async (t) => {
  const f = await setup(t),
    user = f.browser(),
    admin = f.browser();
  for (const [b, address] of [
    [user, email],
    [admin, "admin@example.test"],
  ]) {
    await b.call("code/start", { email: address });
    await b.call("code/verify", { code: f.code() });
  }
  assert.equal(
    (await admin.call("admin/events"))[0].email,
    "admin@example.test",
  );
  assert.deepEqual(
    (await user.call("account")).events.map((row) => row.email),
    [email],
  );
  assert.throws(() => f.store.run("DELETE FROM events"), /append only/);
});
