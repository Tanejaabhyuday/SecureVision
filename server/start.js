import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { createApp } from "./app.js";
import { openTunnel } from "./tunnel.js";
import { makeDelivery } from "./mail.js";

process.umask(0o077);
const directory = process.env.DATA_DIR || "data";
mkdirSync(directory, { recursive: true, mode: 0o700 });
const port = Number(process.env.PORT || 3100);
const codespacesDemo = process.argv.includes("--codespaces-demo");
let appOrigin = process.env.APP_ORIGIN || "http://localhost:" + port;
if (codespacesDemo) {
  const name = process.env.CODESPACE_NAME || "";
  if (!/^[a-z0-9](?:[a-z0-9-]{0,56}[a-z0-9])?$/.test(name))
    throw new Error("Set CODESPACE_NAME to the GitHub Codespaces name.");
  appOrigin = `https://${name}-8080.app.github.dev`;
}
const origin = new URL(appOrigin);
const demo = !process.env.SMTP_URL;
if (origin.protocol !== "https:" && origin.hostname !== "localhost")
  throw new Error("Use HTTPS or localhost.");
if (demo && origin.hostname !== "localhost" && !codespacesDemo)
  throw new Error("Public origins require SMTP delivery.");
let tunnel;
const sharing = process.argv.includes("--share");
const admin =
  process.env.ADMIN_EMAIL?.trim().toLowerCase() ||
  (demo ? "reviewer@example.test" : undefined);
const config = {
  path: join(directory, "trustpass.sqlite"),
  demo,
  codespacesDemo,
  admin,
  deliver: makeDelivery(directory, process.env.SMTP_URL, process.env.MAIL_FROM),
  shareUrl: () => codespacesDemo ? origin.origin : tunnel?.origin,
};
const app = createApp({
  ...config,
  origin: origin.origin,
  trustProxy: process.env.TRUST_PROXY === "1",
});
const server = app.listen(
  port,
  process.env.BIND_HOST || "127.0.0.1",
  async () => {
    console.log((codespacesDemo ? "Cloud demo: " : "Laptop: ") + origin.origin);
    if (demo)
      console.log(
        "Demo administrator: " +
          admin +
          (codespacesDemo
            ? " — use the Codespaces terminal mailbox."
            : " — read verification codes with npm run inbox."),
      );
    if (sharing) {
      try {
        tunnel = await openTunnel(
          (url) => createApp({ ...config, origin: url, trustProxy: true }),
          () => {
            tunnel = undefined;
            console.error(
              "The public tunnel closed. Local access is still available.",
            );
          },
        );
        console.log("Other devices: " + tunnel.origin);
      } catch (e) {
        console.error(e.message + " Local access is still available.");
      }
    }
  },
);
function stop() {
  tunnel?.stop();
  server.close(() => {
    app.locals.close();
    process.exit(0);
  });
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
