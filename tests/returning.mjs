import { chromium } from "playwright-core";
import {
  cleanup,
  testAccount,
  enter,
  call,
  profile,
  base,
  verifyCode,
} from "./session.mjs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setupClerkTestingToken } from "@clerk/testing/playwright";

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
});
const page = await browser.newPage({ viewport: { width: 320, height: 650 } });
try {
  page.setDefaultTimeout(14000);
  const account = await testAccount(page);
  await enter(page, account, true);
  await call(page, profile);
  await page.goto(base + "/onboarding/letterboxd");
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL("**/login");
  await page
    .getByLabel("Username or email", { exact: true })
    .fill(account.name);
  await page.getByLabel("Password", { exact: true }).fill(account.password);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await page.waitForURL((url) => url.pathname !== "/login");
  assert.equal(new URL(page.url()).pathname, "/dashboard");
  assert.equal((await call(page, { action: "list" })).name, profile.display);
  console.log(
    "Returning login skips unfinished onboarding and preserves profile",
  );
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  async function signOut() {
    await page.goto(base + "/settings");
    await click("Sign out");
    await page.waitForURL("**/login");
  }
  async function recover(field, email = account.email) {
    await page.getByRole("link", { name: "Forgot " + field + "?" }).click();
    await page.getByLabel("Recovery email").fill(email);
    await click("Send code");
    await page.getByLabel("Verification code").waitFor();
    assert(
      await page.evaluate(() => document.body.scrollWidth <= innerWidth + 1),
    );
  }
  await signOut();
  await recover("username", "missing_" + account.email);
  const prompt = await page.locator(".authForm [role=status]").innerText();
  await click("Resend code");
  await page.getByText("A new code was requested.").waitFor();
  await verifyCode(page);
  await page.locator(".authForm [role=alert]").waitFor();
  await page.goto(base + "/login");
  await recover("username");
  assert.equal(
    await page.locator(".authForm [role=status]").innerText(),
    prompt,
  );
  await verifyCode(page);
  await page.waitForURL("**/settings");
  await page.getByText("@" + account.name, { exact: true }).waitFor();
  await page
    .getByText("Recovery email · " + account.email, { exact: true })
    .waitFor();
  console.log("Email code signs in and reveals the correct username");
  await signOut();
  await recover("password");
  await page.getByLabel("Verification code").fill("123456");
  await click("Verify code");
  await page.locator(".authForm [role=alert]").waitFor();
  assert.equal(await page.getByLabel("New password").count(), 0);
  await verifyCode(page);
  const password = randomUUID();
  await page.getByLabel("New password", { exact: true }).fill(password);
  await click("Reset password");
  await page.waitForURL("**/dashboard");
  await signOut();
  await enter(page, { ...account, name: account.email, password });
  assert.equal((await call(page, { action: "list" })).name, profile.display);
  console.log(
    "Password reset rejects a bad code and allows email login with the new password",
  );
  const device = await browser.newPage();
  await setupClerkTestingToken({ page: device });
  await device.goto(base + "/login");
  await device.getByLabel("Username or email").fill(account.name);
  await device.getByLabel("Password", { exact: true }).fill(password);
  await device.getByRole("button", { name: "Log in", exact: true }).click();
  await device
    .getByLabel("Verification code")
    .or(device.getByRole("navigation", { name: "Studio" }))
    .first()
    .waitFor();
  if (await device.getByLabel("Verification code").isVisible()) {
    await verifyCode(device);
    console.log("Verified new device with an email code");
  }
  await device.waitForURL("**/dashboard");
} catch (error) {
  console.error(
    new URL(page.url()).pathname,
    await page.locator(".authForm [role=alert]").allTextContents(),
  );
  throw error;
} finally {
  await browser.close();
  await cleanup();
}
