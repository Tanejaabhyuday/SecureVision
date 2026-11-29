// The browser owns the virtual authenticator. The server still verifies every signature.
import assert from "node:assert/strict";
import http from "node:http";
import { mkdirSync, writeFileSync } from "node:fs";
import { Builder, By, until } from "selenium-webdriver";
import chrome from "selenium-webdriver/chrome.js";
import { createApp } from "../server/app.js";

const server = http.createServer();
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = "http://localhost:" + server.address().port;
let mail;
const app = createApp({
  path: ":memory:",
  origin,
  admin: "reviewer@example.test",
  shareUrl: () => "https://trustpass.example.test",
  deliver: async (email, code) => {
    mail = code;
  },
});
server.on("request", app);
let driver;
try {
  const options = new chrome.Options().addArguments(
    "--headless=new",
    "--no-sandbox",
    "--window-size=1380,1000",
    "--disable-dev-shm-usage",
  );
  const builder = new Builder().forBrowser("chrome").setChromeOptions(options);
  if (process.env.CHROMEDRIVER)
    builder.setChromeService(
      new chrome.ServiceBuilder(process.env.CHROMEDRIVER),
    );
  driver = await builder.build();
  await driver.sendDevToolsCommand("WebAuthn.enable");
  await driver.sendAndGetDevToolsCommand("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  const byButton = (label) =>
    By.xpath('//button[normalize-space(.)="' + label + '"]');
  const find = (by) => driver.wait(until.elementLocated(by), 10000);
  const click = async (label) => {
    const el = await find(byButton(label));
    await driver.wait(until.elementIsEnabled(el), 10000);
    await el.click();
  };
  const heading = (text) =>
    find(By.xpath('//h2[normalize-space(.)="' + text + '"]'));
  const visit = async () => {
    await driver.get(origin);
    await heading("Sign in");
  };
  async function emailLogin(wrong = 0) {
    await click("Use an email code");
    await (await find(By.id("email"))).sendKeys("student@example.test");
    await click("Send code");
    const field = await find(By.id("code"));
    for (let i = 0; i < wrong; i++) {
      await field.clear();
      await field.sendKeys(mail === "000000" ? "111111" : "000000");
      await click("Verify code");
      await find(By.css("[role=alert]"));
    }
    await field.clear();
    await field.sendKeys(mail);
    await click("Verify code");
  }
  async function freshBrowser() {
    await click("Sign out");
    await heading("Sign in");
    await driver.manage().deleteAllCookies();
    await visit();
  }
  await visit();
  mkdirSync("test-results", { recursive: true });
  await writeFileShot("console");
  for (const [scenario, expected] of [
    ["Familiar", "00"],
    ["High risk", "90"],
    ["Unfamiliar", "45"],
  ]) {
    await click(scenario);
    assert.equal(await (await find(By.css(".score"))).getText(), expected);
  }
  await driver.manage().window().setRect({ width: 390, height: 844 });
  assert.ok(
    await driver.executeScript(
      "return document.documentElement.scrollWidth <= innerWidth",
    ),
  );
  await writeFileShot("mobile");
  await driver.manage().window().setRect({ width: 1380, height: 1000 });
  await emailLogin();
  await heading("Your workspace");
  await click("Add a passkey");
  await find(By.xpath('//summary//strong[text()="enrolled"]'));
  await writeFileShot("account");
  await click("Sign out");
  await heading("Sign in");
  await click("Sign in with passkey");
  await heading("Your workspace");
  await find(By.xpath('//dd[text()="passkey"]'));
  await freshBrowser();
  await emailLogin(1);
  await heading("Verify your passkey");
  await click("Verify with passkey");
  await heading("Your workspace");
  await find(By.xpath('//dd[text()="email code + passkey"]'));
  await freshBrowser();
  await click("Sign in with passkey");
  await heading("Enter your code");
  await (await find(By.id("code"))).sendKeys(mail);
  await click("Verify code");
  await heading("Your workspace");
  await find(By.xpath('//dd[text()="passkey + email code"]'));
  await freshBrowser();
  await emailLogin(2);
  await heading("Access on hold");
  await find(By.css("[role=alert]"));
  assert.match(await (await find(By.css(".risk-note"))).getText(), /70\/100/);
  await driver.manage().deleteAllCookies();
  await visit();
  await click("Administrator sign-in");
  assert.equal(
    await (await find(By.id("email"))).getAttribute("value"),
    "reviewer@example.test",
  );
  await click("Send code");
  await (await find(By.id("code"))).sendKeys(mail);
  await click("Verify code");
  await heading("Browser controls");
  await heading("Audit log");
  const qr = By.css('.phone-qr img[src^="data:image/png"]');
  assert.ok(await (await find(qr)).isDisplayed());
  await click("Hide QR code");
  assert.equal((await driver.findElements(qr)).length, 0);
  await click("Show QR code");
  assert.ok(await (await find(qr)).isDisplayed());
  await click("Block browser");
  await click("Confirm block");
  await find(byButton("Unblock browser"));
  await click("Unblock browser");
  await find(By.xpath('//summary//strong[text()="browser unblocked"]'));
  await writeFileShot("admin-dashboard");
  await click("Reset simulation");
  await click("Cancel");
  await find(By.xpath('//summary//strong[text()="browser unblocked"]'));
  await click("Reset simulation");
  await click("Confirm reset");
  await find(By.xpath('//summary//strong[text()="simulation reset"]'));
  assert.equal((await driver.findElements(By.css(".device-entry"))).length, 1);
  await (await find(By.css('#audit-scope option[value="all"]'))).click();
  await find(By.xpath('//summary//strong[text()="browser unblocked"]'));
  await driver.manage().window().setRect({ width: 390, height: 844 });
  assert.ok(
    await driver.executeScript(
      "return document.documentElement.scrollWidth <= innerWidth",
    ),
  );
  await driver.manage().window().setRect({ width: 1380, height: 1000 });
  await driver.get(origin + "/api-docs/");
  await find(By.css(".swagger-ui .info .title"));
  console.log(
    "Selenium passed: responsive console, three previews, email login, passkey enrollment, both step-up paths, denial, logout, administrator block/unblock, audit history and API reference.",
  );
  async function writeFileShot(name) {
    writeFileSync(
      "test-results/" + name + ".png",
      Buffer.from(await driver.takeScreenshot(), "base64"),
    );
  }
} finally {
  await driver?.quit();
  await new Promise((resolve) => server.close(resolve));
  app.locals.close();
}
