import nodemailer from "nodemailer";
import { writeFileSync, renameSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";

export function makeDelivery(directory, smtp, from) {
  if (smtp) {
    if (!smtp.startsWith("smtps://") || !from)
      throw new Error("Set an smtps:// SMTP_URL and MAIL_FROM.");
    const transport = nodemailer.createTransport(smtp);
    return (to, code) =>
      transport.sendMail({
        from,
        to: { address: to, name: "" },
        subject: "Your TrustPass code",
        text: "Your one-time code is " + code + ". It expires in five minutes.",
      });
  }
  return async (email, code) => {
    const temp = join(directory, randomUUID() + ".tmp");
    writeFileSync(
      temp,
      JSON.stringify({ email, code, expires: Date.now() + 300000 }),
      { mode: 0o600 },
    );
    renameSync(temp, join(directory, "latest-mail.json"));
  };
}
