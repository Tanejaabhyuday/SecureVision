import express from "express";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import {
  randomBytes,
  randomInt,
  createHash,
  createHmac,
  timingSafeEqual,
} from "node:crypto";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import swagger from "swagger-ui-express";
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from "@simplewebauthn/server";
import { adminRoutes, browserName } from "./admin.js";
import { openStore } from "./store.js";
import { scoreRisk } from "./risk.js";

const minute = 60000;
const day = 24 * 60 * minute;
const token = () => randomBytes(32).toString("base64url");
const digest = (value) => createHash("sha256").update(value).digest("hex");
const fail = (status, message) => {
  throw Object.assign(new Error(message), { status });
};

export function createApp({
  path,
  origin,
  deliver,
  demo = true,
  codespacesDemo = false,
  admin,
  now = Date.now,
  trustProxy = false,
  shareUrl,
}) {
  const app = express();
  const store = openStore(path);
  const rp = new URL(origin);
  const cookie = {
    httpOnly: true,
    secure: rp.protocol === "https:",
    sameSite: "strict",
    path: "/",
  };
  // Both the laptop and tunnel read the same durable reset marker.
  const currentRun = () =>
    store.one(
      "SELECT COALESCE(MAX(id),0) AS run FROM events WHERE outcome='simulation reset'",
    ).run;
  let memoryRun = currentRun();
  function verifyRun(req) {
    if (req.run !== currentRun())
      fail(409, "The simulation restarted. Please start a new sign-in.");
  }
  const flows = new Map();
  const limits = new Map();
  store.db.exec(
    "CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY,value TEXT)",
  );
  store.run(
    "INSERT OR IGNORE INTO settings VALUES (?,?)",
    "networkKey",
    token(),
  );
  const key = store.one(
    "SELECT value FROM settings WHERE name=?",
    "networkKey",
  ).value;
  const mac = (value) => createHmac("sha256", key).update(value).digest("hex");
  app.locals.store = store;
  if (trustProxy) app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          "upgrade-insecure-requests": rp.protocol === "https:" ? [] : null,
        },
      },
      strictTransportSecurity: rp.protocol === "https:" ? undefined : false,
    }),
  );
  app.use(express.json({ limit: "32kb" }), cookieParser());
  app.use("/api", (req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (
      req.method === "POST" &&
      (req.get("origin") !== origin || !req.is("application/json"))
    )
      return res
        .status(403)
        .json({ error: "Use the configured TrustPass origin and JSON." });
    req.run = currentRun();
    if (req.run !== memoryRun) {
      flows.clear();
      limits.clear();
      memoryRun = req.run;
    }
    let device = req.cookies.device;
    if (!/^[\w-]{43}$/.test(device || "")) {
      device = token();
      res.cookie("device", device, { ...cookie, maxAge: 30 * day });
    }
    req.device = digest(device);
    req.network = mac(req.ip || req.socket.remoteAddress);
    const browser = store.one(
      "SELECT blocked,revision FROM browsers WHERE id=?",
      req.device,
    );
    req.browserRevision = browser?.revision ?? 0;
    req.session = store.one(
      "SELECT * FROM sessions WHERE digest=? AND expires>? AND (browser=? OR browser IS NULL) AND (origin=? OR origin IS NULL)",
      digest(req.cookies.session || ""),
      now(),
      req.device,
      origin,
    );
    if (browser?.blocked) {
      req.session = null;
      if (req.path === "/state")
        return res.json({ demo, email: null, admin: false, blocked: true });
      if (req.path !== "/health" && req.path !== "/logout") {
        if (req.method === "POST") {
          limit("blocked:" + req.network, 30, 15 * minute);
          log(null, "access policy", "blocked attempt", null, req.device);
        }
        return res
          .status(403)
          .json({ error: "This browser is blocked by the administrator." });
      }
    }
    if (req.session && !req.session.browser) {
      // Old sessions predate browser binding. Adopt them only on a recognized profile.
      if (
        store.one(
          "SELECT 1 FROM devices WHERE email=? AND digest=? AND expires>?",
          req.session.email,
          req.device,
          now(),
        )
      )
        store.run(
          "UPDATE sessions SET browser=?,origin=? WHERE digest=?",
          req.device,
          origin,
          req.session.digest,
        );
      else req.session = null;
    }
    next();
  });

  function limit(name, max, window) {
    const item = limits.get(name);
    if (!item || item.until <= now())
      limits.set(name, { count: 1, until: now() + window });
    else if (++item.count > max)
      fail(429, "Too many requests. Try again after the 15-minute window.");
  }
  // Short-lived state is intentionally process-local for the single-instance prototype.
  const sweep = setInterval(() => {
    for (const [id, flow] of flows) if (flow.until <= now()) flows.delete(id);
    for (const [id, bucket] of limits)
      if (bucket.until <= now()) limits.delete(id);
    store.run("DELETE FROM sessions WHERE expires<=?", now());
    store.run("DELETE FROM devices WHERE expires<=?", now());
  }, minute).unref();
  app.locals.close = () => {
    clearInterval(sweep);
    store.db.close();
  };

  function begin(req, res, data) {
    verifyRun(req);
    flows.delete(req.cookies.flow);
    const id = token();
    flows.set(id, {
      ...data,
      until: now() + 5 * minute,
      device: req.device,
      revision: req.browserRevision,
      network: req.network,
    });
    res.cookie("flow", id, { ...cookie, maxAge: 5 * minute });
    return flows.get(id);
  }
  function pending(req, kind, consume = false) {
    const f = flows.get(req.cookies.flow);
    if (
      !f ||
      f.kind !== kind ||
      f.until <= now() ||
      f.device !== req.device ||
      f.revision !== req.browserRevision ||
      f.network !== req.network
    )
      fail(400, "This verification expired or changed browser. Start again.");
    if (consume) flows.delete(req.cookies.flow);
    return f;
  }
  function log(email, method, outcome, risk = null, browser = null) {
    return store.run(
      "INSERT INTO events(email,time,method,outcome,risk,browser) VALUES (?,?,?,?,?,?)",
      email,
      now(),
      method,
      outcome,
      risk ? JSON.stringify(risk) : null,
      browser,
    );
  }
  function observe(req) {
    store.run(
      `INSERT INTO browsers(id,label,last_seen) VALUES (?,?,?)
      ON CONFLICT(id) DO UPDATE SET label=excluded.label,last_seen=excluded.last_seen`,
      req.device,
      browserName(req.get("user-agent")),
      now(),
    );
  }
  function verifyBrowser(req) {
    verifyRun(req);
    const row = store.one(
      "SELECT blocked,revision FROM browsers WHERE id=?",
      req.device,
    );
    if (row?.blocked || (row?.revision ?? 0) !== req.browserRevision)
      fail(403, "The browser access policy changed. Start a new sign-in.");
  }
  function context(req, email) {
    const account = store.one(
      "SELECT network FROM accounts WHERE email=?",
      email,
    );
    return scoreRisk({
      newDevice: !store.one(
        "SELECT 1 FROM devices WHERE email=? AND digest=? AND expires>?",
        email,
        req.device,
        now(),
      ),
      changedNetwork: Boolean(
        account?.network && account.network !== req.network,
      ),
      failures: store.one(
        "SELECT COUNT(*) AS n FROM events WHERE email=? AND outcome='failed' AND time>? AND id>?",
        email,
        now() - 15 * minute,
        req.run,
      ).n,
    });
  }
  function grant(req, res, email, method, risk) {
    const session = token();
    store.transaction(() => {
      store.run(
        "INSERT INTO accounts VALUES (?,?,?) ON CONFLICT(email) DO UPDATE SET network=excluded.network",
        email,
        token(),
        req.network,
      );
      store.run(
        "INSERT OR REPLACE INTO devices VALUES (?,?,?)",
        email,
        req.device,
        now() + 30 * day,
      );
      store.run(
        "DELETE FROM sessions WHERE digest=?",
        digest(req.cookies.session || ""),
      );
      store.run(
        "INSERT INTO sessions(digest,email,expires,method,browser,origin) VALUES (?,?,?,?,?,?)",
        digest(session),
        email,
        now() + 30 * minute,
        method,
        req.device,
        origin,
      );
      log(email, method, "allowed", risk, req.device);
    });
    res.cookie("session", session, { ...cookie, maxAge: 30 * minute });
    res.clearCookie("flow", cookie);
    res.json({ outcome: "allowed", risk });
  }
  async function sendCode(req, res, email, step = false) {
    limit("mail:" + email, 8, 15 * minute);
    const code = String(randomInt(0, 1000000)).padStart(6, "0");
    const flow = begin(req, res, {
      kind: "code",
      email,
      hash: mac(code),
      tries: 0,
      step,
    });
    try {
      await deliver(email, code);
    } catch {
      flow.until = 0;
      fail(503, "Code delivery is unavailable. Try again later.");
    }
  }
  async function decide(req, res, email, method, second = false) {
    verifyBrowser(req);
    const risk = context(req, email);
    if (risk.decision === "deny") {
      log(email, method, "denied", risk, req.device);
      return res.status(403).json({
        outcome: "denied",
        risk,
        error:
          "Access denied by the risk policy. Try again after the failure window clears.",
      });
    }
    if (risk.decision === "allow" || second)
      return grant(req, res, email, method, risk);
    log(email, method, "step-up", risk, req.device);
    if (method === "passkey") {
      await sendCode(req, res, email, true);
      return res.json({ outcome: "step-up", next: "code", risk });
    }
    if (!store.one("SELECT 1 FROM passkeys WHERE email=?", email))
      return res.status(403).json({
        error:
          "This sign-in needs an enrolled passkey. Use a recognized browser or retry after the failure window clears.",
        outcome: "step-up",
        risk,
      });
    begin(req, res, { kind: "step-key", email });
    res.json({ outcome: "step-up", next: "passkey", risk });
  }
  const signedIn = (req, res, next) =>
    req.session
      ? next()
      : res.status(401).json({ error: "Sign in to continue." });
  app.get("/api/health", (req, res) => res.json({ status: "ok" }));
  app.get("/api/state", (req, res) =>
    res.json({
      demo,
      codespacesDemo,
      email: req.session?.email || null,
      admin: Boolean(req.session && req.session.email === admin),
      demoAdmin: demo && rp.hostname === "localhost" ? admin : undefined,
    }),
  );
  app.post("/api/code/start", async (req, res) => {
    limit("start:" + req.network, 30, 15 * minute);
    const email =
      typeof req.body?.email === "string"
        ? req.body.email.trim().toLowerCase()
        : "";
    if (
      email.length > 254 ||
      !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)
    )
      fail(400, "Enter a valid email address.");
    if (demo && !email.endsWith("@example.test"))
      fail(400, "Use an @example.test address for local delivery.");
    observe(req);
    await sendCode(req, res, email);
    verifyRun(req);
    log(email, "email code", "code requested", null, req.device);
    res.json({ outcome: "code-sent" });
  });
  app.post("/api/code/verify", async (req, res) => {
    const f = pending(req, "code");
    const value = req.body?.code;
    if (
      typeof value !== "string" ||
      !/^\d{6}$/.test(value) ||
      !timingSafeEqual(Buffer.from(mac(value)), Buffer.from(f.hash))
    ) {
      if (++f.tries >= 5) flows.delete(req.cookies.flow);
      log(f.email, "email code", "failed", null, req.device);
      fail(400, "Incorrect code. Check the latest message.");
    }
    flows.delete(req.cookies.flow);
    await decide(
      req,
      res,
      f.email,
      f.step ? "passkey + email code" : "email code",
      f.step,
    );
  });

  app.post("/api/passkeys/enroll/options", signedIn, async (req, res) => {
    const email = req.session.email;
    const keys = store.all("SELECT id FROM passkeys WHERE email=?", email);
    if (keys.length >= 10) fail(400, "The account already has ten passkeys.");
    const options = await generateRegistrationOptions({
      rpName: "TrustPass",
      rpID: rp.hostname,
      userName: email,
      userID: Buffer.from(
        store.one("SELECT handle FROM accounts WHERE email=?", email).handle,
        "base64url",
      ),
      attestationType: "none",
      excludeCredentials: keys,
      authenticatorSelection: {
        residentKey: "required",
        userVerification: "required",
      },
    });
    begin(req, res, {
      kind: "enroll",
      challenge: options.challenge,
      email,
      session: req.session.digest,
    });
    res.json(options);
  });
  app.post("/api/passkeys/enroll/verify", signedIn, async (req, res) => {
    const f = pending(req, "enroll", true);
    if (req.session.digest !== f.session)
      fail(403, "Restart enrollment in this session.");
    const result = await verifyRegistrationResponse({
      response: req.body,
      expectedChallenge: f.challenge,
      expectedOrigin: origin,
      expectedRPID: rp.hostname,
      requireUserVerification: true,
    }).catch(() => null);
    if (!result?.verified)
      fail(400, "Passkey enrollment could not be verified.");
    verifyBrowser(req);
    const c = result.registrationInfo.credential;
    if (
      store.one("SELECT COUNT(*) n FROM passkeys WHERE email=?", f.email).n >=
        10 ||
      store.one("SELECT 1 FROM passkeys WHERE id=?", c.id)
    )
      fail(409, "Passkey limit reached or key already enrolled.");
    store.transaction(() => {
      store.run(
        "INSERT INTO passkeys VALUES (?,?,?,?)",
        c.id,
        f.email,
        c.publicKey,
        c.counter,
      );
      log(f.email, "passkey", "enrolled", null, req.device);
    });
    res.json({ outcome: "enrolled" });
  });
  app.post("/api/passkeys/login/options", async (req, res) => {
    limit("pk:" + req.network, 45, 15 * minute);
    observe(req);
    const step = req.body?.step === true;
    const email = step ? pending(req, "step-key", true).email : null;
    const options = await generateAuthenticationOptions({
      rpID: rp.hostname,
      userVerification: "required",
      allowCredentials: step
        ? store.all("SELECT id FROM passkeys WHERE email=?", email)
        : [],
    });
    begin(req, res, { kind: "assert", challenge: options.challenge, email });
    res.json(options);
  });
  app.post("/api/passkeys/login/verify", async (req, res) => {
    const f = pending(req, "assert", true);
    const c =
      typeof req.body?.id === "string" &&
      store.one("SELECT * FROM passkeys WHERE id=?", req.body.id);
    if (!c || (f.email && c.email !== f.email)) {
      log(f.email, "passkey", "failed", null, req.device);
      fail(400, "Passkey could not be verified.");
    }
    const result = await verifyAuthenticationResponse({
      response: req.body,
      expectedChallenge: f.challenge,
      expectedOrigin: origin,
      expectedRPID: rp.hostname,
      requireUserVerification: true,
      credential: { id: c.id, publicKey: c.key, counter: c.counter },
    }).catch(() => null);
    verifyRun(req);
    if (!result?.verified) {
      log(c.email, "passkey", "failed", null, req.device);
      fail(400, "Passkey could not be verified.");
    }
    const updated = store.run(
      "UPDATE passkeys SET counter=? WHERE id=? AND counter=?",
      result.authenticationInfo.newCounter,
      c.id,
      c.counter,
    );
    if (!updated.changes) fail(409, "Passkey changed. Start a new sign-in.");
    await decide(
      req,
      res,
      c.email,
      f.email ? "email code + passkey" : "passkey",
      Boolean(f.email),
    );
  });

  function events(email, run) {
    const rows = store.all(
      "SELECT * FROM events WHERE email=? AND id>=? ORDER BY id DESC LIMIT 30",
      email,
      run,
    );
    return rows.map((row) => ({ ...row, risk: JSON.parse(row.risk) }));
  }
  app.get("/api/account", signedIn, (req, res) => {
    const { email, expires, method } = req.session;
    res.json({
      email,
      expires,
      method,
      passkeys: store.one(
        "SELECT COUNT(*) n FROM passkeys WHERE email=?",
        email,
      ).n,
      events: events(email, req.run),
    });
  });
  adminRoutes(app, {
    store,
    admin,
    signedIn,
    now,
    log,
    shareUrl,
    demo,
    currentRun,
  });
  app.post("/api/logout", (req, res) => {
    if (req.session) {
      store.run("DELETE FROM sessions WHERE digest=?", req.session.digest);
      log(
        req.session.email,
        req.session.method,
        "signed out",
        null,
        req.device,
      );
    }
    flows.delete(req.cookies.flow);
    res
      .clearCookie("session", cookie)
      .clearCookie("flow", cookie)
      .json({ outcome: "signed out" });
  });
  const spec = JSON.parse(
    readFileSync(new URL("../docs/openapi.json", import.meta.url)),
  );
  app.get("/openapi.json", (req, res) => res.json(spec));
  app.use("/api-docs", swagger.serve, swagger.setup(spec));
  app.use(express.static(fileURLToPath(new URL("../public", import.meta.url))));
  app.use((error, req, res, next) => {
    if (!error.status) console.error("TrustPass request failed:", error.name);
    res.status(error.status || 500).json({
      error: error.status
        ? error.message
        : "The request could not be completed.",
    });
  });
  return app;
}
