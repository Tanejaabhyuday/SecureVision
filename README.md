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

## Laptop administrator and phone demonstration

Run `npm run share` in place of `npm start` to serve TrustPass on localhost and through ngrok HTTPS at the same time. Stop an earlier copy on port 3100 first. The command uses the locally installed, authenticated ngrok v3 CLI. For a fresh computer, install ngrok and configure your account token using the [official ngrok setup](https://dashboard.ngrok.com/get-started/setup). Keep that credential in ngrok's configuration. The two entrances share one SQLite database. The laptop reads demo codes with `npm run inbox`. With SMTP configured, use the recipient's real mailbox and set `ADMIN_EMAIL` explicitly.

1. On the laptop open **http://localhost:3100**, choose **Administrator sign-in**, and verify the prefilled demo account **reviewer@example.test**. The **Security dashboard** opens. **My account** still lets you enroll a passkey and manage your own sign-in.
2. On the laptop scan the QR code under **Sign in on another device** with the phone camera. You can also open the **HTTPS URL** printed under **Other devices** or displayed on the dashboard. If ngrok shows a first-visit screen, choose **Visit Site**. Sign in with a fresh demo address such as **phone01@example.test**. Read the code on the laptop and enter it on the phone. Finish one code request before starting the next one because the local inbox displays the latest message.
3. Watch the laptop dashboard refresh every few seconds. Identify the phone by its account, browser label and short ID. **View logs** filters its events. Expand an event to see the method, time and available risk signals. The right panel can filter by account and page through all recorded events. Older entries created before browser tracking have an unrecorded browser.
4. Choose **Block browser**, then **Confirm block**. The server revokes sessions for that browser and rejects new authentication requests. The signed-in phone shows the blocked screen after its next status check. **Unblock browser** permits a fresh login. **End sessions** signs a browser out while leaving it permitted to sign in again. Operator actions appear in the audit log.
5. For another demonstration, choose **Reset simulation** and then **Confirm reset** on the admin dashboard. Your admin session stays open. Other sessions end, all other browsers start as unfamiliar, and blocks, previous failures, pending challenges and rate limits stop affecting the next run. Accounts and enrolled passkeys carry over. Choose **All runs** in the audit log to review earlier demonstrations.
6. To end sharing, stop the command with Ctrl+C. The laptop server and ngrok tunnel both stop. Run `npm start` whenever you want a laptop-only demonstration.

The browser identifier is a random cookie scoped to the site. Clearing site data, using another profile, or changing hostname creates a different identifier. Blocking operates across all accounts using that browser ID. The displayed browser and operating-system label comes from the browser's self-reported user agent. Passkeys are hostname-specific. Enroll a passkey while visiting the HTTPS address to use it there. An existing account arriving on a new browser and network can trigger step-up, so use a fresh phone demo account for its first enrollment.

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

The default local server listens on 127.0.0.1. In local-mailbox mode the administrator defaults to reviewer@example.test. Set ADMIN_EMAIL to select another account. Every administrator API request checks the verified session.

### Free cloud presentation with GitHub Codespaces

Use a **personal** GitHub Codespace within its included quota for an on-demand presentation. Before creating it, verify that the account has no payment method or an enforced $0 Codespaces budget that stops usage. Check remaining compute **and** storage. A running two-core machine uses two core-hours per hour. A stopped codespace still uses storage. [Billing and quotas](https://docs.github.com/en/billing/concepts/product-billing/github-codespaces)

1. Open a two-core codespace on the project branch with the current files. Run this command in the **codespace terminal**, from the repository root:

   ```sh
   docker compose -f ops/compose.codespaces.yaml up -d --build
   curl --fail http://127.0.0.1:8080/api/health
   ```

2. In **Ports**, forward port **8080**, leave its upstream protocol as HTTP, and select **Port Visibility → Public** for phone access. GitHub supplies the browser-facing HTTPS URL and certificate. Open the forwarded URL on both devices. The request travels through GitHub's HTTPS endpoint, the NGINX container, and the TrustPass container. [Port forwarding](https://docs.github.com/en/codespaces/developing-in-a-codespace/forwarding-ports-in-your-codespace)

3. On the laptop, choose **Use an email code** for **reviewer@example.test**. Read codes in the private codespace terminal:

   ```sh
   docker compose -f ops/compose.codespaces.yaml exec -T trustpass node server/inbox.js
   ```

   Scan the QR code under **Sign in on another device** on the cloud sign-in page or administrator dashboard. If you previously collapsed it, select **Show QR code**. Use a fresh member address ending in @example.test. Enroll passkeys at the codespace hostname. This mode uses synthetic accounts and a terminal mailbox; it requires no paid email service. The proxy can see a shared upstream address, so a switch between phone networks may not produce the network-change signal. Browser recognition, failures and operator blocks work independently of that signal.

4. Verify the public health URL on mobile data, sign in, block the phone from the dashboard, and show `docker compose -f ops/compose.codespaces.yaml ps`. The cloud demo uses its own SQLite volume. Stop the codespace after presenting to end compute use. Delete it after saving anything you need to stop storage use as well. Deleting it removes its demo database. The public site is available while the codespace is running.

### Deploy TrustPass on an Ubuntu cloud VM with HTTPS

The existing ngrok setup sends phone traffic to the laptop. In this deployment, the VM runs both NGINX and the TrustPass container. Use one app instance so its in-memory challenges and SQLite database stay together.

1. **Choose a host and hostname.** An Ubuntu 24.04 VM on AWS Lightsail is one option. Check the plan cost before provisioning. Attach a static IPv4 address. In your domain's DNS settings, add an A record for a hostname you control (for example, `auth.yourdomain.com`) pointing to that address. Allow inbound TCP 80 and 443. Restrict SSH on 22 to your administration IP. Keep port 3100 private. [Lightsail static IP](https://docs.aws.amazon.com/lightsail/latest/userguide/lightsail-create-static-ip.html) · [Firewall rules](https://docs.aws.amazon.com/lightsail/latest/userguide/understanding-firewall-and-port-mappings-in-amazon-lightsail.html)

2. **Install the tools on the VM.** SSH into the VM, install Docker Engine with the Compose plugin using the [Docker Ubuntu instructions](https://docs.docker.com/engine/install/ubuntu/), then install NGINX with `sudo apt update && sudo apt install -y nginx`. Install Certbot with its NGINX support using the [Certbot instructions](https://certbot.eff.org/instructions?ws=nginx&os=snap). Copy the current project source to the VM or clone the Git branch containing your latest changes. Start from the project directory for the commands below.

3. **Configure TrustPass.** Create a private `.env` file on the VM with `(umask 077 && touch .env) && chmod 600 .env`, then edit it locally on the VM. Replace every example value. Use your provider's implicit-TLS SMTP endpoint, URL-encode special characters in the username and password, and set a sender the provider authorizes. The administrator needs a real inbox that can receive sign-in codes. Git and the Docker build context exclude `.env`.

   ```dotenv
   APP_ORIGIN=https://auth.yourdomain.com
   TRUST_PROXY=1
   ADMIN_EMAIL=your-real-inbox@yourdomain.com
   SMTP_URL='smtps://SMTP_USER:SMTP_PASSWORD@smtp.your-provider.com:465'
   MAIL_FROM=signin@yourdomain.com
   ```

4. **Start the app.** Compose exposes the app on the VM's loopback address and mounts a named volume at `/app/data` for SQLite. This deployment starts with its own accounts. The following health check should return `{"status":"ok"}`.

   ```sh
   sudo docker compose up -d --build
   sudo docker compose ps
   curl --fail http://127.0.0.1:3100/api/health
   ```

5. **Connect NGINX, then issue the certificate.** Set `DOMAIN` to the hostname from step 1. On a fresh Ubuntu VM, install the HTTP configuration below once. Verify DNS resolves to the VM and the HTTP health check succeeds before running Certbot. Certbot edits the installed NGINX configuration to add TLS and redirect HTTP to HTTPS. Keep its generated configuration for subsequent app updates.

   ```sh
   DOMAIN=auth.yourdomain.com
   sed "s/auth.example.org/$DOMAIN/g" ops/nginx.conf.example | sudo tee /etc/nginx/sites-available/trustpass >/dev/null
   sudo ln -s /etc/nginx/sites-available/trustpass /etc/nginx/sites-enabled/trustpass
   sudo nginx -t && sudo systemctl reload nginx
   curl --fail "http://$DOMAIN/api/health"
   sudo certbot --nginx --redirect -d "$DOMAIN"
   sudo certbot renew --dry-run
   ```

6. **Verify from your phone.** Open the public hostname on mobile data. Confirm HTTP redirects to HTTPS, request an email code, sign in, enroll a passkey at this hostname, then sign out and use the passkey. On a second browser, use the normal email sign-in with the address in `ADMIN_EMAIL` to see the first browser in the dashboard. The simulator reset and terminal mailbox are local-demo features. To demonstrate cloud hosting, stop the laptop copy of TrustPass and repeat the phone sign-in.

   ```sh
   curl -I "http://$DOMAIN/api/health"
   curl --fail "https://$DOMAIN/api/health"
   ```

If NGINX returns a 502, repeat the loopback health check and inspect `sudo docker compose logs --tail=50 trustpass`. If the health check succeeds but code delivery fails, check the SMTP endpoint, credentials and sender authorization. For a source update, copy or pull the new code and rerun `sudo docker compose up -d --build` in the same directory. Keep the named volume when recreating the container.

## Project scope

The supplied SRS and SDD describe a larger IAM platform. This build implements the passwordless sign-in, adaptive decision, session, role and audit workflow in React, Express and SQLite. It uses email codes and passkeys. SQLite triggers block application-level changes to audit rows. A database administrator with filesystem access remains trusted. Process-local challenges and rate counters reset on restart. Existing sessions reside in SQLite.

The documents also propose MongoDB, Redis, a separate ML risk service, OIDC federation, magic links, SMS, recovery codes, advanced administration and multi-replica Kubernetes deployment. Those remain extensions. Docker, Jenkins, Jira, the webhook and the cloud proxy have setup artifacts; the verified execution in this project was local. The implementation report is in `docs/TrustPass_Project_Report.docx`.
