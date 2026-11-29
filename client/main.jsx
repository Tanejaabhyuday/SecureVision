import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  startAuthentication,
  startRegistration,
} from "@simplewebauthn/browser";
import {
  Activity,
  BookOpen,
  Check,
  ChevronRight,
  CircleCheck,
  CircleX,
  Fingerprint,
  KeyRound,
  Layers3,
  LockKeyhole,
  LogOut,
  Mail,
  Monitor,
  Network,
  ScanLine,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import AdminConsole from "./AdminConsole.jsx";
import DeviceLink from "./DeviceLink.jsx";
import { scoreRisk } from "../server/risk.js";

async function api(path, data) {
  const response = await fetch(
    "/api/" + path,
    data === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        },
  );
  const body = await response.json();
  if (!response.ok)
    throw Object.assign(new Error(body.error || "Request failed."), { body });
  return body;
}
const policies = [
  {
    id: "allow",
    name: "Allow",
    range: "00–39",
    text: "Issue a session",
    icon: CircleCheck,
  },
  {
    id: "step-up",
    name: "Step-up",
    range: "40–69",
    text: "Ask for a second proof",
    icon: ScanLine,
  },
  {
    id: "deny",
    name: "Deny",
    range: "70–100",
    text: "Block this sign-in",
    icon: CircleX,
  },
];
const scenarios = [
  {
    name: "Familiar",
    newDevice: false,
    changedNetwork: false,
    failures: 0,
    text: "A recognized browser returns on the same network.",
  },
  {
    name: "Unfamiliar",
    newDevice: true,
    changedNetwork: true,
    failures: 0,
    text: "A new browser signs in from a different network.",
  },
  {
    name: "High risk",
    newDevice: true,
    changedNetwork: true,
    failures: 3,
    text: "A new browser and network follow three failed proofs.",
  },
];
function Brand() {
  return (
    <span className="brand">
      <span className="brandmark">
        <Fingerprint size={26} />
      </span>
      TrustPass
    </span>
  );
}
function Explorer() {
  const [index, select] = useState(1);
  const scenario = scenarios[index],
    risk = scoreRisk(scenario),
    policy = policies.find((p) => p.id === risk.decision);
  const icons = [Monitor, Network, Activity];
  return (
    <section
      className="explorer"
      id="explorer"
      tabIndex="-1"
      aria-labelledby="explorer-title"
    >
      <div className="explorer-top">
        <span className="kicker pale">
          <SlidersHorizontal size={15} /> Policy simulator
        </span>
        <span className="version">RULESET 1.0</span>
      </div>
      <h2 id="explorer-title">Risk explorer</h2>
      <p>Choose a sample sign-in to inspect its score.</p>
      <div className="segments">
        {scenarios.map((s, i) => (
          <button
            key={s.name}
            aria-pressed={index === i}
            onClick={() => select(i)}
          >
            {s.name}
          </button>
        ))}
      </div>
      <div className="reading" aria-live="polite">
        <svg
          className="gauge"
          viewBox="0 0 180 110"
          role="img"
          aria-label={"Risk score " + risk.score + " of 100"}
        >
          <path
            d="M17 88 A73 73 0 0 1 163 88"
            pathLength="100"
            fill="none"
            stroke="#3b574d"
            strokeWidth="10"
            strokeDasharray="1.45 1"
          />
          <path
            d="M17 88 A73 73 0 0 1 163 88"
            pathLength="100"
            fill="none"
            stroke="var(--accent)"
            strokeWidth="10"
            strokeDasharray={risk.score + " 100"}
            mask="url(#ticks)"
          />
          <defs>
            <mask id="ticks">
              <path
                d="M17 88 A73 73 0 0 1 163 88"
                pathLength="100"
                fill="none"
                stroke="white"
                strokeWidth="12"
                strokeDasharray="1.45 1"
              />
            </mask>
          </defs>
          <text x="90" y="78" textAnchor="middle" className="score">
            {String(risk.score).padStart(2, "0")}
          </text>
          <text x="90" y="98" textAnchor="middle" className="gauge-label">
            RISK / 100
          </text>
        </svg>
        <div>
          <span className={"decision " + risk.decision}>
            <policy.icon size={15} />
            {policy.name}
          </span>
          <p>{scenario.text}</p>
        </div>
      </div>
      <div className="signals">
        {risk.signals.map((s, i) => {
          const Icon = icons[i];
          return (
            <div key={s.label}>
              <Icon size={15} />
              <span>{s.label}</span>
              <b>+{s.points}</b>
            </div>
          );
        })}
      </div>
    </section>
  );
}
function Policy() {
  return (
    <section className="policy">
      <div className="policy-title">
        <span className="section-icon">
          <Layers3 size={18} />
        </span>
        <h2>Decision policy</h2>
      </div>
      <div className="bands">
        {policies.map((p) => (
          <div key={p.id} className={"band " + p.id}>
            <span className="band-icon">
              <p.icon size={18} />
            </span>
            <div>
              <strong>{p.name}</strong>
              <p>{p.text}</p>
            </div>
            <code>{p.range}</code>
          </div>
        ))}
      </div>
    </section>
  );
}

function Login({ demo, demoAdmin, codespacesDemo, onSuccess }) {
  const [screen, setScreen] = useState("start"),
    [email, setEmail] = useState(""),
    [code, setCode] = useState("");
  const [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [risk, setRisk] = useState(null);
  function reset() {
    setScreen("start");
    setMessage("");
    setRisk(null);
    setCode("");
  }
  async function run(action) {
    setBusy(true);
    setMessage("");
    try {
      const result = await action();
      if (result.outcome === "allowed") await onSuccess();
      else if (result.outcome === "code-sent") {
        setScreen("code");
        setCode("");
      } else if (result.outcome === "step-up") {
        setRisk(result.risk);
        setScreen(result.next === "code" ? "code" : "step-key");
        setCode("");
      }
    } catch (e) {
      if (e.body?.risk) {
        setRisk(e.body.risk);
        setScreen("blocked");
      }
      setMessage(
        e.name === "NotAllowedError"
          ? "Passkey request cancelled or unavailable. Try again or use an email code."
          : e.message,
      );
    } finally {
      setBusy(false);
    }
  }
  async function passkey(step) {
    const options = await api("passkeys/login/options", { step });
    const assertion = await startAuthentication({ optionsJSON: options });
    return api("passkeys/login/verify", assertion);
  }
  const chooseEmail = () => {
    setMessage("");
    setScreen("email");
  };
  const title = {
    start: "Sign in",
    email: "Use an email code",
    code: "Enter your code",
    "step-key": "Verify your passkey",
    blocked: "Access on hold",
  }[screen];
  return (
    <section className="login card">
      <span className="kicker">
        <ShieldCheck size={16} /> Identity verification
      </span>
      <div className="login-content">
        <div className="keytile">
          {screen === "code" || screen === "email" ? (
            <Mail size={30} />
          ) : (
            <Fingerprint size={35} />
          )}
        </div>
        <h2>{title}</h2>
        <p>
          {screen === "start"
            ? "Use a passkey or a one-time email code to access your workspace."
            : screen === "email"
              ? "Your first verified code also creates your account."
              : screen === "code"
                ? risk
                  ? "This sign-in needs a second proof. Enter the code sent to your registered address."
                  : "Enter the six-digit code sent to " + email + "."
                : screen === "step-key"
                  ? "The risk score requires a second proof. Use a passkey already registered to this account."
                  : "Review the decision below before starting again."}
        </p>
        {risk && (
          <div className="risk-note">
            Score {risk.score}/100 · {risk.decision}
          </div>
        )}
        {screen === "start" && (
          <>
            <button
              className="primary"
              disabled={busy}
              onClick={() => run(() => passkey(false))}
            >
              <KeyRound size={17} />
              Sign in with passkey
            </button>
            <div className="divider">or</div>
            <button className="secondary" disabled={busy} onClick={chooseEmail}>
              <Mail size={17} />
              Use an email code
            </button>
            {demoAdmin && (
              <button
                className="text-btn"
                onClick={() => {
                  setEmail(demoAdmin);
                  chooseEmail();
                }}
              >
                Administrator sign-in
              </button>
            )}
          </>
        )}
        {screen === "email" && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(() => api("code/start", { email }));
            }}
          >
            <label htmlFor="email">Email address</label>
            <input
              autoFocus
              id="email"
              type="email"
              required
              placeholder={demo ? "student@example.test" : "you@college.edu"}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            {demo && <small>Demo accounts use @example.test.</small>}
            <button className="primary" disabled={busy}>
              <Mail size={17} />
              Send code
            </button>
          </form>
        )}
        {screen === "code" && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(() => api("code/verify", { code }));
            }}
          >
            <label htmlFor="code">One-time code</label>
            <input
              autoFocus
              id="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength="6"
              placeholder="000000"
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
            {demo && (
              <small>
                {codespacesDemo ? "In the Codespaces terminal, run " : "In the project terminal, run "}
                <code>{codespacesDemo ? "docker compose -f ops/compose.codespaces.yaml exec -T trustpass node server/inbox.js" : "npm run inbox"}</code>.
              </small>
            )}
            <button className="primary" disabled={busy}>
              <ShieldCheck size={17} />
              Verify code
            </button>
          </form>
        )}
        {screen === "step-key" && (
          <button
            className="primary"
            disabled={busy}
            onClick={() => run(() => passkey(true))}
          >
            <Fingerprint size={17} />
            Verify with passkey
          </button>
        )}
        {screen !== "start" && (
          <button className="text-btn" disabled={busy} onClick={reset}>
            Back to sign in
          </button>
        )}
        {message && (
          <div role="alert" className="error">
            {message}
          </div>
        )}
      </div>
      {screen === "start" && (
        <div className="card-foot">
          <LockKeyhole size={15} />
          <span>First visit? Start with an email code.</span>
        </div>
      )}
    </section>
  );
}
function Account({ state, refresh }) {
  const [account, setAccount] = useState(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const load = () => api("account").then(setAccount);
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, []);
  async function handle(fn) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function enroll() {
    const options = await api("passkeys/enroll/options", {});
    const attestation = await startRegistration({ optionsJSON: options });
    await api("passkeys/enroll/verify", attestation);
    await load();
  }
  return (
    <div className="account-grid">
      <section className="card account">
        <span className="kicker">
          <ShieldCheck size={16} /> Authenticated session
        </span>
        <h2>Your workspace</h2>
        <p>{state.email}</p>
        {account && (
          <>
            <dl>
              <div>
                <dt>Verified with</dt>
                <dd>{account.method}</dd>
              </div>
              <div>
                <dt>Enrolled passkeys</dt>
                <dd>{account.passkeys}</dd>
              </div>
              <div>
                <dt>Session expires</dt>
                <dd>{new Date(account.expires).toLocaleTimeString()}</dd>
              </div>
              <div>
                <dt>Access role</dt>
                <dd>{state.admin ? "Administrator" : "Member"}</dd>
              </div>
            </dl>
            <button
              className="primary"
              disabled={busy}
              onClick={() => handle(enroll)}
            >
              <Fingerprint size={17} />
              Add a passkey
            </button>
          </>
        )}
        <button
          className="secondary"
          disabled={busy}
          onClick={() =>
            handle(async () => {
              await api("logout", {});
              await refresh();
            })
          }
        >
          <LogOut size={16} />
          Sign out
        </button>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </section>
      <section className="card audit">
        <div className="policy-title">
          <Activity size={20} />
          <h2>Recent activity</h2>
        </div>
        {(account?.events || []).map((e) => (
          <details key={e.id}>
            <summary>
              <span>
                <strong>{e.outcome}</strong>
                <small>
                  {e.method} · {new Date(e.time).toLocaleString()}
                </small>
              </span>
              <b>{e.risk ? e.risk.score + "/100" : "—"}</b>
            </summary>
            <div className="event-detail">
              {e.risk ? (
                e.risk.signals.map((s) => (
                  <p key={s.label}>
                    {s.label} <b>+{s.points}</b>
                  </p>
                ))
              ) : (
                <p>Account activity without a risk decision.</p>
              )}
            </div>
          </details>
        ))}
      </section>
    </div>
  );
}
function App() {
  const [personal, setPersonal] = useState(false);
  const [state, setState] = useState(null),
    [error, setError] = useState("");
  const refresh = () => api("state").then(setState);
  useEffect(() => {
    refresh().catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    if (!state?.email && !state?.blocked) return;
    const id = setInterval(() => refresh().catch(() => {}), 3500);
    return () => clearInterval(id);
  }, [state?.email, state?.blocked]);
  return (
    <>
      <header>
        <div className="nav-inner">
          <a href="/" aria-label="TrustPass home">
            <Brand />
          </a>
          <nav>
            <a href="#console" className="active">
              <Shield size={15} />
              Access console
            </a>
            <a href="/api-docs/">
              <BookOpen size={15} />
              API reference
            </a>
          </nav>
          <span className="mode">
            <i />
            {state?.codespacesDemo ? "Cloud demo" : state?.demo ? "Local demo" : state ? "Connected" : "Connecting"}
          </span>
        </div>
      </header>
      <main id="console">
        <div className="crumb">
          Workspace <ChevronRight size={13} /> Authentication
        </div>
        <div className="heading">
          <div>
            <h1>
              {state?.admin && !personal
                ? "Security dashboard"
                : "Access console"}
            </h1>
            <p>
              {state?.admin && !personal
                ? "Monitor sign-ins and manage browser access."
                : "Passwordless sign-in with risk-based access decisions."}
            </p>
          </div>
          <span className="workspace-tag">
            <span className="mini-grid" /> IAM workspace
          </span>
        </div>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {state?.admin && (
          <div className="admin-nav">
            <button aria-pressed={!personal} onClick={() => setPersonal(false)}>
              Security dashboard
            </button>
            <button aria-pressed={personal} onClick={() => setPersonal(true)}>
              My account
            </button>
            <button
              onClick={async () => {
                try {
                  await api("logout", {});
                  setPersonal(false);
                  await refresh();
                } catch (e) {
                  setError(e.message);
                }
              }}
            >
              Sign out
            </button>
          </div>
        )}
        {state?.blocked ? (
          <section className="card login" role="alert">
            <h2>Browser blocked</h2>
            <p>
              An administrator blocked this browser profile. Ask them to unblock
              it to sign in again.
            </p>
            <button
              className="text-btn"
              onClick={() => refresh().catch((e) => setError(e.message))}
            >
              Check access again
            </button>
          </section>
        ) : state?.admin && !personal ? (
          <AdminConsole api={api} demo={state.demo} />
        ) : state?.email ? (
          <Account state={state} refresh={refresh} />
        ) : (
          <div className="work-grid">
            {state ? (
              <Login
                demo={state.demo}
                demoAdmin={state.demoAdmin}
                codespacesDemo={state.codespacesDemo}
                onSuccess={refresh}
              />
            ) : (
              <section className="card login">
                {error
                  ? "Unable to reach TrustPass."
                  : "Connecting to TrustPass…"}
              </section>
            )}
            <Explorer />
          </div>
        )}
        {state?.codespacesDemo && !state.email && !state.blocked && (
          <DeviceLink url={window.location.origin} />
        )}
        {(!state?.admin || personal) && <Policy />}
      </main>
      <footer>
        <span>
          <Fingerprint size={16} /> TrustPass
        </span>
        <span>Identity &amp; access management</span>
      </footer>
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
