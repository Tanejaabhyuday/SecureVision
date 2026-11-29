# TrustPass

A B.Tech cybersecurity capstone on passwordless authentication and risk-based access. A user proves control of an email address or a passkey. The server then checks the context and decides whether to issue a 30-minute session, request a different proof, or deny the attempt.

## Run it on your laptop

Use Node.js 24 or newer and npm. Run these commands in the project folder.

```sh
npm ci
npm start
```

Open **http://localhost:3100** in Chrome or another passkey-capable browser. Use this exact hostname throughout. Pick **Use an email code**, enter **student@example.test**, and click **Send code**. In a second terminal in this folder, run:

```sh
npm run inbox
```

Enter the six digits in the browser. The first successful sign-in creates the account. The local mailbox is a teaching substitute for email delivery. Anyone with access to the project data directory can read its latest message. The browser has no mailbox endpoint. Each new message replaces the previous message in this local inbox.

On **Your workspace**, choose **Add a passkey** and follow your browser's prompt. Sign out, select **Sign in with passkey**, and unlock the authenticator. The email-code demonstration also works on laptops without a passkey authenticator. The Selenium demonstration uses a virtual authenticator.

## Five-minute presentation

| Time | Show | Explain in your own words |
| --- | --- | --- |
| 0:00 | Access console | “My project answers two questions. Who is signing in, and should we allow this particular sign-in?” |
| 0:30 | Sign in with an email code | A first-time browser adds 25 points. With no earlier address and no recent failures, the total is 25, below the step-up threshold. |
| 1:30 | Add a passkey, sign out, sign back in | The device creates a key pair. It signs a fresh server challenge after the user unlocks it. TrustPass stores the public key and verifies the signature. |
| 2:30 | Expand a sign-in under Recent activity | A returning browser on the same network has zero points when there are no recent failures. Expand the event to show each contribution. |
| 3:00 | Sign out and click the three Risk explorer scenarios | Familiar scores 0. Unfamiliar scores 45. High risk scores 90. These are sample inputs to the same function that evaluates live sign-ins. |
| 4:00 | Open the risk function and show your test run | Point to the two thresholds. Run the browser walkthrough to demonstrate actual step-up and denial with an isolated database. |

### Demonstrate a real step-up by hand

1. Enroll a passkey for the demo account before starting. Keep the original browser profile and passkey.
2. Sign out. In Chrome's site-data settings, clear the cookies for localhost. This removes the browser recognition cookie. Keep the passkey in your authenticator.
3. Request a code for the same account. Enter one incorrect six-digit code, then the correct code. The server scores **25 + 15 = 40** and asks for the enrolled passkey. Completing it opens the workspace.
4. For a denial, sign out and clear the cookies again within 15 minutes. Request a fresh code, enter two more incorrect codes, then the correct one. The three failures and new browser give **25 + 45 = 70**. Access stays closed. The account becomes eligible again as failures age out.

The exact scores assume the same client IP and no other failures in the previous 15 minutes. The automated browser test starts fresh on every run. If a medium-risk account has no enrolled passkey, TrustPass withholds the session. A recognized browser or expiry of the failure window may lower the score.

## Follow one request through the code

| File | Responsibility |
| --- | --- |
| `client/main.jsx` | React screens, WebAuthn browser calls and risk explorer. |
| `server/app.js` | Issues challenges, verifies proofs, calculates server-side signals, enforces decisions and checks permissions. Start with the functions `context`, `decide` and `grant`. |
| `server/risk.js` | Adds the three weights and returns a score, outcome and explanation. |
| `server/store.js` | Defines SQLite tables and keeps session creation, device recognition and the allowed event in one transaction. |
| `server/mail.js` | Delivers a one-time code to the local mailbox or through a configured SMTP provider. |
| `tests/browser.js` | Runs a browser through registration, sign-in, both step-up paths and denial. |

```text
Browser → Express API → Verify email code or signed passkey challenge
                             ↓
                     Look up context in SQLite
                             ↓
                      Apply three risk rules
                             ↓
          Allow             Step-up                 Deny
        New session     Different proof needed    Record decision
                        Recheck risk on return    Withhold session
```

### The access policy

| Signal | Points | Source |
| --- | ---: | --- |
| Unrecognized browser | 25 | The browser presents a random HTTP-only cookie. Its digest must match an unexpired device record for this account. Recognition lasts 30 days from successful access. |
| Changed network | 20 | Compare an HMAC of the current client IP with the address recorded on the last successful sign-in. Skip this check on first use. |
| Recent failed proofs | 15 each, up to 75 | Count failed verification events associated with this account during the past 15 minutes. |
| Total | Capped at 100 | 0–39 allows, 40–69 requests a different proof, 70–100 denies. |

An email-code sign-in that needs step-up requires an enrolled passkey. A passkey sign-in that needs step-up requires the registered mailbox. Location changes, VPNs and deleted cookies can increase friction for legitimate users. These weights illustrate a policy and have no claim to statistically measured accuracy.

### Questions for the viva

- **What is the difference between authentication and authorization?** The passkey or code establishes an identity. The access decision controls session creation. A second authorization check restricts the cross-account audit route to the configured administrator.
- **What happens to a fingerprint scan?** The authenticator performs local user verification. A fingerprint, device PIN or another supported unlock method can authorize a signature. The server sees the WebAuthn response and public key.
- **Can someone choose “Familiar” to get access?** The preview updates a React component. The login endpoints compute their own context from server records and cookies. They never accept a score from the browser.
- **Why does a correct code sometimes fail to open the workspace?** A valid code proves access to a mailbox. Recent failures or changes in context can still require another factor or cause a temporary denial.
- **Why SQLite and fixed rules?** A single local service makes the whole path reproducible in a lab. The rules can be checked by hand. A multi-instance deployment would need shared challenge and rate-limit storage.

## Verification

```sh
npm test
npm run test:browser
```

The first command runs unit and API tests with Node's built-in test runner. The second builds the client and runs headless Chrome through Selenium. Install Chrome. Selenium Manager normally obtains its matching driver on the first run, which can require internet access. To use a downloaded driver, set `CHROMEDRIVER` to its executable path. Both suites use temporary in-memory databases. Browser screenshots go into the ignored `test-results/` folder.

## Faculty demonstration tools

| Tool | How to demonstrate it |
| --- | --- |
| Git and GitHub | Use `git status`, `git diff` and `git log --oneline -5` in the project repository. Push your reviewed branch to your GitHub project when ready. |
| Jira | Import `docs/jira-backlog.csv` using Jira's CSV importer. Map Summary, Issue Type and Description. Move tasks as you complete and verify them. |
| Jenkins and webhooks | Create a Pipeline from SCM pointing to your GitHub branch and the root Jenkinsfile. The agent needs Node 24+, npm, Chrome, a usable ChromeDriver and Docker. With Jenkins' GitHub plugin enabled, configure your GitHub push webhook to your Jenkins HTTPS URL at `/github-webhook/`. The pipeline installs, runs both suites and builds an image. |
| Docker | Run `docker compose up --build`, then visit localhost:3100. Stop the native Node server first if using the same port. Read the container mailbox with `docker compose exec trustpass node server/inbox.js`. A named volume holds SQLite data. |
| Swagger | Open `/api-docs/` on the running app. The interactive reference uses `docs/openapi.json`. |
| Postman | Import `docs/TrustPass.postman_collection.json`. Run Request code, read the mailbox, set the collection's code variable, then run Verify code and Read my activity. Keep Postman's cookie jar enabled. |
| NGINX, HTTPS and cloud | The deployment example below uses a single Linux VM, a real mailbox and one application replica. |

### Configuration and deployment example

The default local server listens on 127.0.0.1. To demonstrate the administrator view, start it with `ADMIN_EMAIL=reviewer@example.test npm start`, verify that account, then click **View all accounts**. Authorization is checked by the server on each admin request.

For an external host, provision a VM with Docker and NGINX, point a DNS name at the VM, and obtain its TLS certificate. Configure the Compose environment with `APP_ORIGIN=https://your-domain`, `SMTP_URL` (an `smtps://` URL), `MAIL_FROM` and optionally `ADMIN_EMAIL`. Store credentials outside Git. Set `TRUST_PROXY=1` only behind the single trusted reverse proxy, keep the app port on loopback, and expose HTTPS. Adapt `ops/nginx.conf.example` to your domain and certificate paths. It overwrites the forwarded client address. Start Compose and test a code and passkey at the final hostname. Passkeys are scoped to the hostname where they were registered.

## Project scope

The supplied SRS and SDD describe a larger IAM platform. This build implements the passwordless sign-in, adaptive decision, session, role and audit workflow in React, Express and SQLite. It uses email codes and passkeys. SQLite triggers block application-level changes to audit rows. A database administrator with filesystem access remains trusted. Process-local challenges and rate counters reset on restart. Existing sessions reside in SQLite.

The documents also propose MongoDB, Redis, a separate ML risk service, OIDC federation, magic links, SMS, recovery codes, advanced administration and multi-replica Kubernetes deployment. Those remain extensions. Docker, Jenkins, Jira, the webhook and the cloud proxy have setup artifacts; the verified execution in this project was local. The implementation report is in `docs/TrustPass_Project_Report.docx`.
