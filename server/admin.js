// A browser ID is the digest of a random HTTP-only cookie. It is safe to display.
export function browserName(agent = "") {
  const browser = /Edg[AiOS]*\//i.test(agent)
    ? "Edge"
    : /Firefox|FxiOS/.test(agent)
      ? "Firefox"
      : /Chrome|CriOS/.test(agent)
        ? "Chrome"
        : /Safari/.test(agent)
          ? "Safari"
          : "Browser";
  const os = /iPhone|iPad/.test(agent)
    ? "iOS"
    : /Android/.test(agent)
      ? "Android"
      : /Macintosh/.test(agent)
        ? "macOS"
        : /Windows/.test(agent)
          ? "Windows"
          : /Linux/.test(agent)
            ? "Linux"
            : "";
  return os ? browser + " on " + os : browser;
}

export function adminRoutes(
  app,
  { store, admin, signedIn, now, log, shareUrl, demo, currentRun },
) {
  app.use("/api/admin", signedIn, (req, res, next) =>
    req.session.email === admin
      ? next()
      : res.status(403).json({ error: "Administrator access required." }),
  );
  app.get("/api/admin/browsers", (req, res) => {
    const browsers = store.all(
      `SELECT b.*,
      (SELECT count(*) FROM sessions s WHERE s.browser=b.id AND s.expires>?) AS sessions,
      (SELECT e.email FROM events e WHERE e.browser=b.id AND e.email IS NOT NULL
         AND e.id>=? AND e.method!='administrator' ORDER BY e.id DESC LIMIT 1) AS email
      FROM browsers b ORDER BY b.last_seen DESC, b.id`,
      now(),
      req.run,
    );
    res.json({
      run: req.run,
      browsers,
      current: req.device,
      shareUrl: shareUrl?.() || null,
    });
  });
  app.post("/api/admin/simulation/reset", (req, res) => {
    if (!demo)
      return res
        .status(403)
        .json({ error: "Simulation reset is available in demo mode." });
    const run = store.transaction(() => {
      if (req.body?.run !== currentRun()) return null;
      store.run("DELETE FROM sessions WHERE digest<>?", req.session.digest);
      store.run(
        "DELETE FROM devices WHERE NOT (email=? AND digest=?)",
        req.session.email,
        req.device,
      );
      store.run("DELETE FROM browsers WHERE id<>?", req.device);
      store.run(
        "UPDATE accounts SET network=NULL WHERE email<>?",
        req.session.email,
      );
      return Number(
        log(
          req.session.email,
          "administrator",
          "simulation reset",
          null,
          req.device,
        ).lastInsertRowid,
      );
    });
    if (run === null)
      return res
        .status(409)
        .json({ error: "The simulation changed. Refresh and try again." });
    res.json({ run });
  });
  app.get("/api/admin/events", (req, res) => {
    const { browser, before, account } = req.query;
    if (
      account !== undefined &&
      (typeof account !== "string" || account.length > 254)
    )
      return res.status(400).json({ error: "Invalid account filter." });
    if (
      (before !== undefined && !/^[1-9]\d{0,14}$/.test(String(before))) ||
      (browser !== undefined && !/^[0-9a-f]{64}$/.test(String(browser)))
    )
      return res.status(400).json({ error: "Invalid log filter." });
    const rows = store.all(
      `SELECT * FROM events WHERE id < ? AND (? IS NULL OR browser=?)
      AND (? IS NULL OR email=?) AND id>=? ORDER BY id DESC LIMIT 100`,
      before ? Number(before) : Number.MAX_SAFE_INTEGER,
      browser ?? null,
      browser ?? null,
      account ?? null,
      account ?? null,
      req.query.scope === "current" ? req.run : 0,
    );
    res.json(rows.map((e) => ({ ...e, risk: JSON.parse(e.risk) })));
  });
  app.post("/api/admin/browsers/:id/signout", (req, res) => {
    const id = req.params.id;
    if (id === req.device)
      return res
        .status(409)
        .json({ error: "Use Sign out to end your own session." });
    if (!store.one("SELECT 1 FROM browsers WHERE id=?", id))
      return res.status(404).json({ error: "Browser not found." });
    store.transaction(() => {
      revoke(id);
      store.run("UPDATE browsers SET revision=revision+1 WHERE id=?", id);
      log(req.session.email, "administrator", "sessions ended", null, id);
    });
    res.json({ outcome: "sessions ended" });
  });
  function revoke(id) {
    store.run(
      "DELETE FROM sessions WHERE browser=? OR (browser IS NULL AND email IN (SELECT email FROM devices WHERE digest=?))",
      id,
      id,
    );
  }
  app.post("/api/admin/browsers/:id", (req, res) => {
    const id = req.params.id,
      blocked = req.body?.blocked;
    if (typeof blocked !== "boolean")
      return res.status(400).json({ error: "Choose block or unblock." });
    if (id === req.device && blocked)
      return res
        .status(409)
        .json({ error: "This browser is running your administrator session." });
    const browser = store.one("SELECT * FROM browsers WHERE id=?", id);
    if (!browser) return res.status(404).json({ error: "Browser not found." });
    if (Boolean(browser.blocked) !== blocked)
      store.transaction(() => {
        store.run(
          "UPDATE browsers SET blocked=?, revision=revision+1 WHERE id=?",
          Number(blocked),
          id,
        );
        if (blocked) revoke(id);
        log(
          req.session.email,
          "administrator",
          blocked ? "browser blocked" : "browser unblocked",
          null,
          id,
        );
      });
    res.json({ blocked });
  });
}
