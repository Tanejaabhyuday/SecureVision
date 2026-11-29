import { readFileSync } from "node:fs";
import { join } from "node:path";
try {
  const mail = JSON.parse(
    readFileSync(join(process.env.DATA_DIR || "data", "latest-mail.json")),
  );
  console.log(
    mail.expires > Date.now()
      ? mail.email + "   " + mail.code
      : "The last code expired. Request another.",
  );
} catch {
  console.log(
    "Your local inbox is empty. Request an email code in the browser first.",
  );
}
