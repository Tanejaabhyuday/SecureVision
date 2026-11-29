import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { createApp } from "./app.js";
import { makeDelivery } from "./mail.js";

process.umask(0o077);
const directory = process.env.DATA_DIR || "data";
mkdirSync(directory, { recursive: true, mode: 0o700 });
const port = Number(process.env.PORT || 3100);
const origin = new URL(process.env.APP_ORIGIN || "http://localhost:" + port);
const demo = !process.env.SMTP_URL;
if (origin.protocol !== "https:" && origin.hostname !== "localhost")
  throw new Error("Use HTTPS or localhost.");
if (demo && origin.hostname !== "localhost")
  throw new Error("Public origins require SMTP delivery.");
const app = createApp({
  path: join(directory, "trustpass.sqlite"),
  origin: origin.origin,
  demo,
  trustProxy: process.env.TRUST_PROXY === "1",
  admin: process.env.ADMIN_EMAIL?.trim().toLowerCase(),
  deliver: makeDelivery(directory, process.env.SMTP_URL, process.env.MAIL_FROM),
});
app.listen(port, process.env.BIND_HOST || "127.0.0.1", () => {
  console.log("TrustPass is running at " + origin.origin);
  if (demo)
    console.log(
      "Local delivery: use an @example.test address and run npm run inbox to read the latest code.",
    );
});
