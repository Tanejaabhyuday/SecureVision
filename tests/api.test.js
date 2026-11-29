import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../server/app.js";

const origin = "http://localhost:3100";
async function setup(t, options = {}) {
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
    ...options,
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
    [...new Set((await user.call("account")).events.map((row) => row.email))],
    [email],
  );
  assert.throws(() => f.store.run("DELETE FROM events"), /append only/);
});

test("operator can block, restore and end sessions on one profile across two accounts", async (t) => {
  const f = await setup(t),
    user = f.browser(),
    operator = f.browser(),
    sibling = f.browser();
  async function login(b, address) {
    await b.call("code/start", { email: address });
    return b.call("code/verify", { code: f.code() });
  }
  await login(user, email);
  await login(sibling, email);
  await login(operator, "admin@example.test");
  const all = await operator.call("admin/browsers");
  assert.equal(all.browsers.length, 3);
  const target = all.browsers.find(
    (b) =>
      b.id ===
      f.store.one(
        "SELECT browser FROM events WHERE email=? ORDER BY id LIMIT 1",
        email,
      ).browser,
  );
  const path = "admin/browsers/" + target.id;
  assert.equal((await user.call(path, { blocked: true })).status, 403);
  assert.equal((await f.browser().call("admin/browsers")).status, 401);
  assert.equal(
    (await operator.call("admin/browsers/" + all.current, { blocked: true }))
      .status,
    409,
  );
  await user.call("code/start", { email });
  const pendingCode = f.code();
  assert.equal((await operator.call(path, { blocked: true })).status, 200);
  assert.equal((await user.call("account")).status, 403);
  assert.equal((await user.call("state")).blocked, true);
  assert.equal((await user.call("passkeys/login/options", {})).status, 403);
  assert.equal((await user.call("code/start", { email })).status, 403);
  assert.equal((await sibling.call("account")).status, 200);
  assert.equal((await operator.call(path, { blocked: false })).status, 200);
  assert.equal(
    (await user.call("code/verify", { code: pendingCode })).status,
    400,
  );
  assert.equal((await user.call("account")).status, 401);
  await login(user, email);
  assert.equal((await operator.call(path + "/signout", {})).status, 200);
  assert.equal((await user.call("account")).status, 401);
  assert.equal((await login(user, email)).outcome, "allowed");
  const history = await operator.call("admin/events?browser=" + target.id);
  for (const outcome of [
    "browser blocked",
    "browser unblocked",
    "sessions ended",
    "blocked attempt",
  ])
    assert.ok(Object.values(history).some((row) => row.outcome === outcome));
});

test("operator can page past the latest hundred events and select an account", async (t) => {
  const f = await setup(t),
    b = f.browser();
  await b.call("code/start", { email: "admin@example.test" });
  await b.call("code/verify", { code: f.code() });
  for (let i = 0; i < 105; i++)
    f.store.run(
      "INSERT INTO events(email,time,method,outcome) VALUES (?,?,?,?)",
      email,
      Date.now(),
      "email code",
      "failed",
    );
  const first = await b.call("admin/events?account=" + email);
  assert.ok(first[99]);
  assert.equal(first[100], undefined);
  const next = await b.call(
    "admin/events?account=" + email + "&before=" + first[99].id,
  );
  assert.ok(next[4]);
  assert.equal(next[5], undefined);
});

test("a demo reset starts a fresh run on both app instances while preserving credentials and audit history", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "trustpass-reset-"));
  try {
    const path = join(dir, "test.sqlite");
    await t.test("reset across laptop and phone", async (tt) => {
      const laptop = await setup(tt, { path }),
        phone = await setup(tt, { path });
      const member = phone.browser(),
        admin = laptop.browser(),
        blocked = phone.browser();
      const reset = "admin/simulation/reset";
      async function login(app, b, email) {
        await b.call("code/start", { email });
        return b.call("code/verify", { code: app.code() });
      }
      await login(laptop, admin, "admin@example.test");
      await login(phone, member, email);
      assert.equal((await member.call(reset, { run: 0 })).status, 403);
      const oldSession = member.jar.get("session");
      const memberId = laptop.store.one(
        "SELECT browser FROM sessions WHERE email=?",
        email,
      ).browser;
      await login(phone, blocked, "blocked@example.test");
      const blockedId = laptop.store.one(
        "SELECT browser FROM sessions WHERE email=?",
        "blocked@example.test",
      ).browser;
      await admin.call("admin/browsers/" + blockedId, { blocked: true });
      await member.call("code/start", { email });
      await member.call("code/verify", { code: "invalid" });
      for (let i = 0; i < 6; i++) await member.call("code/start", { email });
      const oldCode = phone.code();
      assert.equal((await member.call("code/start", { email })).status, 429);
      const result = await admin.call(reset, { run: 0 });
      assert.ok(result.run > 0);
      assert.equal((await admin.call(reset, { run: 0 })).status, 409);
      assert.equal((await admin.call("account")).status, 200);
      assert.equal((await admin.call("admin/browsers")).browsers.length, 1);
      assert.equal((await blocked.call("state")).blocked, undefined);
      assert.equal(
        (await admin.call("admin/events?scope=current"))[0].outcome,
        "simulation reset",
      );
      assert.equal(
        (await admin.call("admin/events?scope=current"))[1],
        undefined,
      );
      assert.ok((await admin.call("admin/events?browser=" + memberId))[0]);
      member.jar.set("session", oldSession);
      assert.equal((await member.call("account")).status, 401);
      assert.equal(
        (await member.call("code/verify", { code: oldCode })).status,
        400,
      );
      const fresh = await login(phone, member, email);
      assert.equal(fresh.risk.score, 25);
      assert.equal(fresh.outcome, "allowed");
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("simulation reset is unavailable with live email delivery", async (t) => {
  const f = await setup(t, { demo: false }),
    b = f.browser();
  await b.call("code/start", { email: "admin@example.test" });
  await b.call("code/verify", { code: f.code() });
  assert.equal(
    (await b.call("admin/simulation/reset", { run: 0 })).status,
    403,
  );
});
