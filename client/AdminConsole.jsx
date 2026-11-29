import QRCode from "qrcode";
import React, { useEffect, useState } from "react";
import {
  Activity,
  Ban,
  ChevronLeft,
  ChevronRight,
  MonitorSmartphone,
  Radio,
  ShieldCheck,
} from "lucide-react";

function DeviceLink({ url }) {
  const [open, setOpen] = useState(false);
  const [image, setImage] = useState("");
  useEffect(() => {
    let active = true;
    if (open)
      QRCode.toDataURL(url, { width: 192, margin: 4 })
        .then((value) => {
          if (active) setImage(value);
        })
        .catch(() => {
          if (active) setImage("");
        });
    return () => {
      active = false;
    };
  }, [open, url]);
  return (
    <div className="share-link">
      <Radio size={17} />
      <strong>Sign in on another device</strong>
      <a href={url} target="_blank" rel="noreferrer">
        {url}
      </a>
      <button aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        {open ? "Hide QR code" : "Show QR code"}
      </button>
      {open && (
        <div className="phone-qr">
          {image && (
            <img
              src={image}
              width="192"
              height="192"
              alt="Scan to open TrustPass sign-in on your phone"
            />
          )}
          <span>Scan with your phone camera to open the sign-in page.</span>
        </div>
      )}
    </div>
  );
}

export default function AdminConsole({ api, demo }) {
  const [inventory, setInventory] = useState({ browsers: [] }),
    [events, setEvents] = useState([]);
  const [browser, setBrowser] = useState(""),
    [pages, setPages] = useState([]),
    [nonce, reload] = useState(0);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [pending, setPending] = useState("");
  const [allRuns, setAllRuns] = useState(false);
  const [confirmRun, setConfirmRun] = useState(null);
  const [notice, setNotice] = useState("");
  const [updated, setUpdated] = useState(0);
  const [query, setQuery] = useState(""),
    [accountFilter, setAccountFilter] = useState("");
  const before = pages.at(-1) || "";
  useEffect(() => {
    let active = true,
      timer;
    async function load() {
      const q = new URLSearchParams();
      if (!allRuns) q.set("scope", "current");
      if (accountFilter) q.set("account", accountFilter);
      if (browser) q.set("browser", browser);
      if (before) q.set("before", before);
      try {
        const [list, rows] = await Promise.all([
          api("admin/browsers"),
          api("admin/events?" + q),
        ]);
        if (active) {
          setInventory(list);
          setEvents(rows);
          setUpdated(Date.now());
          setError("");
        }
      } catch (e) {
        if (active) setError(e.message);
      } finally {
        if (active) timer = setTimeout(load, 3500);
      }
    }
    load();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [api, browser, before, nonce, accountFilter, allRuns]);
  function filter(id) {
    setBrowser(id);
    setPages([]);
    setEvents([]);
    setQuery("");
    setAccountFilter("");
  }
  async function toggle(row) {
    setBusy(true);
    try {
      await api("admin/browsers/" + row.id, { blocked: !row.blocked });
      setPending("");
      reload((v) => v + 1);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function signout(id) {
    setBusy(true);
    try {
      await api("admin/browsers/" + id + "/signout", {});
      reload((n) => n + 1);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function resetSimulation() {
    setBusy(true);
    try {
      await api("admin/simulation/reset", { run: confirmRun });
      filter("");
      setAllRuns(false);
      setPending("");
      setNotice("New simulation started.");
      reload((n) => n + 1);
    } catch (e) {
      setError(e.message);
    } finally {
      setConfirmRun(null);
      setBusy(false);
    }
  }
  const blocked = inventory.browsers.filter((b) => b.blocked).length;
  const sessions = inventory.browsers.reduce((n, b) => n + b.sessions, 0);
  return (
    <div className="admin-console">
      {demo && (
        <div className="simulation-reset">
          {confirmRun === null ? (
            <>
              <span role="status">{notice}</span>
              <button
                disabled={busy || inventory.run === undefined}
                onClick={() => {
                  setConfirmRun(inventory.run);
                  setNotice("");
                }}
              >
                Reset simulation
              </button>
            </>
          ) : (
            <>
              <p>
                Start a fresh run? This signs out other sessions and clears
                browser blocks, device recognition, pending codes and risk
                history for the demo. Your admin session stays open. Earlier
                logs are available under All runs.
              </p>
              <button disabled={busy} onClick={() => setConfirmRun(null)}>
                Cancel
              </button>
              <button disabled={busy} onClick={resetSimulation}>
                Confirm reset
              </button>
            </>
          )}
        </div>
      )}
      <div className="admin-metrics">
        {[
          [MonitorSmartphone, "Known browsers", inventory.browsers.length],
          [Ban, "Blocked browsers", blocked],
          [ShieldCheck, "Active sessions", sessions],
        ].map(([Icon, label, value]) => (
          <div key={label}>
            <Icon size={19} />
            <span>{label}</span>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      {inventory.shareUrl && <DeviceLink url={inventory.shareUrl} />}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className="monitor-grid">
        <section className="card monitor-panel">
          <div className="monitor-heading">
            <MonitorSmartphone size={22} />
            <h2>Browser controls</h2>
          </div>
          <p className="monitor-hint">
            Blocking a profile ends its sessions. Clearing its cookies creates a
            new browser identity.
          </p>
          <div className="device-list">
            {inventory.browsers.map((row) => (
              <article className="device-entry" key={row.id}>
                <div className="device-line">
                  <strong>{row.label}</strong>
                  <span className={row.blocked ? "flag blocked" : "flag"}>
                    {row.blocked ? "Blocked" : "Permitted"}
                  </span>
                </div>
                <span className="mono">
                  #{row.id.slice(0, 8)}
                  {row.id === inventory.current ? " · This browser" : ""}
                </span>
                <small>
                  {row.email || "No linked account"} · {row.sessions} active{" "}
                  {row.sessions === 1 ? "session" : "sessions"}
                </small>
                <div className="device-actions">
                  <button onClick={() => filter(row.id)}>View logs</button>
                  {row.sessions > 0 && row.id !== inventory.current && (
                    <button disabled={busy} onClick={() => signout(row.id)}>
                      End sessions
                    </button>
                  )}
                  {row.id !== inventory.current &&
                    (pending === row.id ? (
                      <>
                        <button
                          className="danger"
                          disabled={busy}
                          onClick={() => toggle(row)}
                        >
                          Confirm block
                        </button>
                        <button onClick={() => setPending("")}>Cancel</button>
                      </>
                    ) : (
                      <button
                        className={row.blocked ? "" : "danger"}
                        disabled={busy}
                        onClick={() =>
                          row.blocked ? toggle(row) : setPending(row.id)
                        }
                      >
                        {row.blocked ? "Unblock browser" : "Block browser"}
                      </button>
                    ))}
                </div>
              </article>
            ))}
          </div>
        </section>
        <section className="card monitor-panel">
          <div className="monitor-heading">
            <Activity size={22} />
            <h2>Audit log</h2>
          </div>
          {demo && inventory.run > 0 && (
            <div className="run-scope">
              <label htmlFor="audit-scope">Audit history</label>
              <select
                id="audit-scope"
                value={allRuns ? "all" : "current"}
                onChange={(e) => {
                  setAllRuns(e.target.value === "all");
                  setPages([]);
                  setEvents([]);
                }}
              >
                <option value="current">Current run</option>
                <option value="all">All runs</option>
              </select>
            </div>
          )}
          <div className="log-tools">
            <span>
              {browser
                ? "Browser #" + browser.slice(0, 8)
                : "All browsers and accounts"}
            </span>
            {browser && (
              <button onClick={() => filter("")}>Clear filter</button>
            )}
          </div>
          <form
            className="log-search"
            onSubmit={(e) => {
              e.preventDefault();
              setAccountFilter(query.trim().toLowerCase());
              setPages([]);
              setEvents([]);
            }}
          >
            <label htmlFor="log-account">Filter by account</label>
            <div>
              <input
                id="log-account"
                type="search"
                placeholder="Email address"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <button>Apply</button>
              {accountFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setAccountFilter("");
                    setPages([]);
                    setEvents([]);
                  }}
                >
                  Reset
                </button>
              )}
            </div>
          </form>
          <div className="log-stream">
            {events.map((e) => (
              <details key={e.id}>
                <summary>
                  <span>
                    <strong>{e.outcome}</strong>
                    <small>
                      {e.email || "Unverified browser"} ·{" "}
                      {new Date(e.time).toLocaleString()}
                    </small>
                  </span>
                  <code>{e.risk ? e.risk.score + "/100" : "#" + e.id}</code>
                </summary>
                <div className="event-detail">
                  <p>
                    Method <b>{e.method}</b>
                  </p>
                  <p>
                    Browser{" "}
                    <b>
                      {e.browser ? "#" + e.browser.slice(0, 8) : "Unrecorded"}
                    </b>
                  </p>
                  {e.risk?.signals.map((s) => (
                    <p key={s.label}>
                      {s.label}
                      <b>+{s.points}</b>
                    </p>
                  ))}
                </div>
              </details>
            ))}
            {updated > 0 && !events.length && <p>No events on this page.</p>}
          </div>
          <div className="log-footer">
            <span>
              {updated
                ? "Updated " + new Date(updated).toLocaleTimeString()
                : "Loading…"}
            </span>
            <button
              disabled={!pages.length}
              onClick={() => {
                setEvents([]);
                setPages((p) => p.slice(0, -1));
              }}
            >
              <ChevronLeft size={14} />
              Newer
            </button>
            <button
              disabled={events.length < 100}
              onClick={() => {
                setPages((p) => [...p, events.at(-1).id]);
                setEvents([]);
              }}
            >
              Older
              <ChevronRight size={14} />
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
