# TrustPass

**Passwordless sign-in with risk-based access control.**
Capstone Project II, B.Tech CSE (Cybersecurity), NIIT University, 2026-27. Team 22.

TrustPass lets a user sign in without a password, using either a one-time email code or a passkey (fingerprint, face unlock or device PIN). After the proof is checked, the server looks at the context of the attempt and scores it. A low score gets a session, a medium score has to pass a second factor, and a high score is denied. Every decision is written to an audit log that an administrator can review.

![Access console](docs/images/access-console.png)

## Features

- **Email one-time codes.** 6 digits, valid for 5 minutes, hashed before storage, limited attempts.
- **Passkeys (WebAuthn).** Enrol a passkey from the workspace and use it to sign in next time.
- **Risk scoring.** Three signals are combined into a score from 0 to 100 (see [Risk policy](#risk-policy)).
- **Step-up.** A medium-risk email sign-in must also pass the passkey, and a medium-risk passkey sign-in must also pass an email code.
- **Sessions.** 30-minute server-side sessions in HTTP-only cookies. Recognised browsers are remembered for 30 days.
- **Admin dashboard.** See every browser that has signed in, block or unblock it, end its sessions, and page through the audit log.
- **Append-only audit log.** SQLite triggers reject any UPDATE or DELETE on the events table.
- **Risk explorer.** A preview panel that runs three sample scenarios through the same scoring function used by the server.
- **Phone demo.** `npm run share` exposes the app over HTTPS through ngrok and shows a QR code, so a phone can sign in while the laptop watches the dashboard.
- **Hardening.** Helmet security headers, origin and JSON checks on every API call, and rate limits on code requests and passkey attempts.

## Tech stack

| Layer | Tools |
| --- | --- |
| Frontend | React 19, esbuild, `@simplewebauthn/browser`, lucide-react |
| Backend | Node.js 24, Express 5, `@simplewebauthn/server`, Helmet, Nodemailer |
| Database | SQLite (`node:sqlite`) |
| Testing | Node test runner (unit + API), Selenium WebDriver with headless Chrome |
| DevOps | Git/GitHub, Jenkins, Docker, Docker Compose, Kubernetes (Docker Desktop), NGINX |
| API docs | OpenAPI 3, Swagger UI, Postman collection |
| Planning | Jira |

## Architecture

![Architecture](docs/images/architecture.png)

The React client talks to one Express server. The server verifies the email code or the passkey signature, builds the context from its own records (it never trusts a score sent by the browser), runs the risk function, and then creates a session, asks for step-up, or denies.

![Sign-in and risk decision flow](docs/images/sign-in-flow.png)

### Risk policy

| Signal | Points |
| --- | ---: |
| Browser not recognised for this account | 25 |
| Network changed since the last successful sign-in | 20 |
| Each failed proof in the last 15 minutes | 15 (max 75) |

| Score | Decision |
| --- | --- |
| 0 to 39 | Allow |
| 40 to 69 | Step-up (second factor required) |
| 70 to 100 | Deny |

The weights are a simple rule set that can be checked by hand. They are not trained or statistically tuned. The logic is in [`server/risk.js`](server/risk.js).

### Database

![Database tables](docs/images/database.png)

### Project structure

```text
client/        React screens (access console, workspace, admin console, device QR link)
server/
  app.js       API routes, challenges, session handling, risk context
  risk.js      scoring function
  store.js     SQLite tables and triggers
  admin.js     admin routes (browsers, blocking, audit log, demo reset)
  mail.js      email delivery (local demo inbox or SMTP)
  inbox.js     prints the latest demo code
  tunnel.js    ngrok tunnel for npm run share
tests/         API tests, risk tests, Selenium browser test
docs/          OpenAPI spec, Postman collection, Jira backlog, project report
k8s/           Kubernetes manifest
ops/           NGINX and Codespaces configs
```

## Screenshots

| Email code | Workspace |
| --- | --- |
| ![Email code entry](docs/images/email-code.png) | ![Member workspace](docs/images/workspace.png) |

| Risk explorer (high risk, denied) | Step-up on a phone |
| --- | --- |
| ![Risk explorer](docs/images/risk-explorer.png) | <img src="docs/images/phone-step-up.png" alt="Step-up on phone" width="260"> |

**Admin security dashboard**

![Admin dashboard](docs/images/admin-dashboard.png)

## Getting started

You need **Node.js 24+** and npm. Use Chrome or another browser that supports passkeys.

```sh
npm ci
npm start
```

Open **http://localhost:3100** (use exactly this address, passkeys are tied to the hostname).

1. Choose **Use an email code**, enter `student@example.test`, and click **Send code**.
2. In a second terminal run `npm run inbox` to read the code. In demo mode no real email is sent.
3. Enter the code. The first sign-in creates the account.
4. In the workspace click **Add a passkey**, then sign out and sign back in with it.

For the admin view, choose **Administrator sign-in** and use `reviewer@example.test` (or set `ADMIN_EMAIL`).

### Phone demo

```sh
npm run share
```

This needs the ngrok CLI installed and logged in. Scan the QR code on the laptop with your phone, sign in on the phone with a new address like `phone01@example.test`, and watch it appear on the admin dashboard. From there you can block the browser, end its sessions, or reset the simulation.

### Docker

```sh
docker compose up --build
```

The app runs on http://localhost:3100 and the database is kept in a named volume. Read demo codes with:

```sh
docker compose exec trustpass node server/inbox.js
```

### Kubernetes (Docker Desktop)

Enable Kubernetes in Docker Desktop settings first.

```sh
docker build -t trustpass:latest .
kubectl apply -f k8s/trustpass.yaml
kubectl get pods
```

Open http://localhost:3100. The manifest has a ConfigMap, a 1 Gi PersistentVolumeClaim for SQLite, a single-replica Deployment with health probes, and a LoadBalancer Service. It runs one pod on purpose because SQLite has a single writer. Stop Docker Compose first since both use port 3100.

![Kubernetes objects](docs/images/kubernetes.png)

Useful commands:

```sh
kubectl exec deploy/trustpass -- cat data/latest-mail.json   # read the demo code
kubectl delete pod -l app=trustpass                          # pod is recreated, data is kept
kubectl delete -f k8s/trustpass.yaml                         # remove everything
```

### Configuration

| Variable | Purpose |
| --- | --- |
| `APP_ORIGIN` | Public URL of the app (default `http://localhost:3100`) |
| `ADMIN_EMAIL` | Administrator account (default `reviewer@example.test` in demo mode) |
| `SMTP_URL`, `MAIL_FROM` | Real email delivery. Leave empty for the local demo inbox |
| `TRUST_PROXY` | Set to `1` when running behind NGINX |

An example NGINX + HTTPS setup is in [`ops/nginx.conf.example`](ops/nginx.conf.example).

## Testing

```sh
npm test               # unit and API tests (Node test runner)
npm run test:browser   # end-to-end test in headless Chrome with Selenium
```

The API tests cover account creation, session expiry, origin checks, replayed codes, step-up, denial, admin vs member access, browser blocking and the demo reset. The Selenium test goes through email sign-in, passkey enrolment (with a virtual authenticator), both step-up paths, denial, logout, admin block/unblock and the API docs page. Both suites use a temporary in-memory database.

## CI/CD

![CI/CD pipeline](docs/images/ci-cd-pipeline.png)

The [`Jenkinsfile`](Jenkinsfile) is triggered by a GitHub push webhook and runs four stages: **Install** (`npm ci`), **Unit and API tests**, **Selenium**, and **Container** (`docker build -t trustpass:$BUILD_NUMBER .`). The Jenkins agent needs Node 24+, Chrome and Docker. Deploying to Kubernetes is done with `kubectl apply` after the image is built.

## API documentation

With the app running, open **http://localhost:3100/api-docs/** for Swagger UI. The spec is in [`docs/openapi.json`](docs/openapi.json) and a Postman collection is in [`docs/TrustPass.postman_collection.json`](docs/TrustPass.postman_collection.json).

![Swagger UI](docs/images/swagger.png)

| Method | Endpoint | Description |
| --- | --- | --- |
| GET | `/api/health` | Health check |
| GET | `/api/state` | Delivery mode and current user |
| POST | `/api/code/start` | Request an email code |
| POST | `/api/code/verify` | Verify the code and evaluate risk |
| POST | `/api/passkeys/enroll/options` | Start passkey registration |
| POST | `/api/passkeys/enroll/verify` | Finish passkey registration |
| POST | `/api/passkeys/login/options` | Start passkey sign-in |
| POST | `/api/passkeys/login/verify` | Finish passkey sign-in and evaluate risk |
| GET | `/api/account` | Your own sign-in history |
| POST | `/api/logout` | End this session |
| GET | `/api/admin/events` | Audit log (admin) |
| GET | `/api/admin/browsers` | Browsers, block status, active sessions (admin) |
| POST | `/api/admin/browsers/{id}` | Block or unblock a browser (admin) |
| POST | `/api/admin/browsers/{id}/signout` | End a browser's sessions (admin) |
| POST | `/api/admin/simulation/reset` | Reset the demo (admin, demo mode only) |

## Scope and future work

Our SRS and SDD describe a full IAM platform. This prototype builds the core of it: passwordless sign-in, the risk decision, sessions, admin roles and the audit log, all in a single Node service with SQLite so it is easy to run and check in a lab.

Not built yet, planned as future work:

- MongoDB for accounts and events, and Redis for challenges and rate limits
- A separate machine-learning risk service in place of the fixed rules
- OIDC so other apps can use TrustPass as their login provider
- Magic links, SMS codes and recovery codes
- Multi-replica Kubernetes deployment (needs shared storage first)

Known limits: challenges and rate-limit counters are kept in memory, so they reset when the server restarts. Docker, Jenkins and Kubernetes were tested locally on Docker Desktop.

The full write-up is in [`docs/TrustPass_Project_Report.docx`](docs/TrustPass_Project_Report.docx).

## Team

**Team 22**, NIIT University

| Name | Enrolment No. |
| --- | --- |
| Mayur Vasisth | BT23GCS139 |
| Abhyuday Taneja | BT23GCS117 |
| Aryan Kaushik | BT23GCS201 |
| Abhijay Nehra | BT23GCS118 |

Faculty mentor: Mr. Manish Hurkat
