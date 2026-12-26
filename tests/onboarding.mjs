import { chromium } from "playwright-core";
import { cleanup, testAccount, base, call, verifyCode } from "./session.mjs";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
});
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(18000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  const { name, password, email } = await testAccount(page);
  async function layout(label) {
    await page.evaluate(() => document.fonts.ready);
    for (const width of [1440, 1024, 768, 430, 390, 375, 320]) {
      await page.setViewportSize({ width, height: width === 320 ? 650 : 900 });
      await page.waitForTimeout(120);
      const size = await page.evaluate(() => document.body.scrollWidth);
      if (process.env.TEST_SCREENS)
        await page.screenshot({
          path: ".next/" + label + width + ".png",
          fullPage: true,
        });
      assert(
        size <= width + 1,
        label + " at " + width + " has content width " + size,
      );
    }
  }
  await page.goto(base + "/dashboard");
  await page.getByRole("heading", { name: "Your studio" }).waitFor();
  await page.goto(base);
  await layout("landing");
  await page.emulateMedia({ reducedMotion: "reduce" });
  const themes = new Set();
  for (const subject of ["Desert", "Monochrome", "Type study"]) {
    await page.getByText(subject, { exact: true }).waitFor();
    const colors = await page.locator(".publicPage").evaluate((page) => ({
      background: getComputedStyle(page).backgroundColor,
      button: getComputedStyle(page.querySelector(".pitch .cta"))
        .backgroundColor,
    }));
    assert.equal(colors.button, "rgb(255, 255, 255)");
    themes.add(colors.background);
    await click("Next example");
  }
  assert.equal(themes.size, 3);
  await page.getByText("Desert", { exact: true }).waitFor();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(base + "/signup");
  await page.waitForURL("**/signup");
  await page.getByLabel("Password", { exact: true }).waitFor();
  await layout("signup");
  async function checkCredentialsForm(signup = false) {
    assert.deepEqual(
      await page
        .locator(".authForm input")
        .evaluateAll((inputs) => inputs.map((input) => input.name)),
      signup ? ["name", "email", "password"] : ["name", "password"],
    );
    for (const field of ["password", "username"])
      assert.equal(
        await page.locator('a[href="/forgot-' + field + '"]').count(),
        signup ? 0 : 1,
      );
  }
  await checkCredentialsForm(true);
  await page.getByLabel("Username").fill(name);
  await page.getByLabel("Recovery email").fill(email);
  const passwordField = page.getByLabel("Password", { exact: true });
  await page.getByText("Use at least 8 characters.", { exact: true }).waitFor();
  await passwordField.pressSequentially(password.slice(0, 7));
  assert(await passwordField.evaluate((field) => field.validity.tooShort));
  await click("Create account");
  assert.equal(new URL(page.url()).pathname, "/signup");
  assert.equal(await page.getByLabel("Verification code").count(), 0);
  await passwordField.pressSequentially(password[7]);
  assert(await passwordField.evaluate((field) => field.validity.valid));
  // The Clerk development instance can enforce a stricter password policy.
  await passwordField.fill(password);
  await click("Create account");
  await verifyCode(page);
  await page.waitForURL("**/onboarding/profile");
  await call(page, { action: "preview" }, 403);
  await page.getByLabel("Display name").fill("Dakota");
  await click("Continue");
  await page.waitForURL("**/onboarding/letterboxd");
  await page.goto(base + "/dashboard");
  await page.waitForURL("**/onboarding/letterboxd");
  await page.route("**/api/diary?*", (r) =>
    r.fulfill({
      json: [{ title: "A sample", date: "2026-12-04", poster: "/film/p3.jpg" }],
    }),
  );
  await page
    .getByLabel(/Letterboxd username/)
    .fill("https://letterboxd.com/filmtest/");
  await click("Check profile");
  await page.getByText("@filmtest").waitFor();
  await click("Continue with manual film search");
  await page.waitForURL("**/onboarding/preferences");
  await layout("prefs");
  await click("Continue");
  await page.waitForURL("**/onboarding/preview");
  await page.locator("canvas").first().waitFor();
  await layout("first");
  await click("Open dashboard");
  await page.waitForURL("**/dashboard");
  await page.locator('.deckStage [data-offset="0"]').waitFor();
  await layout("home");
  const style = page.locator(".deckControls strong");
  const original = await style.innerText();
  await click("Next style");
  const selected = await style.innerText();
  assert.notEqual(original, selected);
  await click("Edit sample poster");
  await page.waitForURL("**/editor/*");
  await page.locator("canvas").first().waitFor();
  const strip = page.getByRole("group", { name: "Quick poster styles" });
  const active = strip.getByRole("button", { pressed: true });
  assert.equal(await active.innerText(), selected);
  await strip.getByRole("button", { name: original, exact: true }).click();
  assert.equal(await active.innerText(), original);
  await layout("studio");
  await click("Layout");
  await click("Done");
  await page.getByRole("link", { name: "Filmstrip dashboard" }).click();
  await page.waitForURL("**/dashboard");
  await page.getByText("Continue editing").waitFor();
  await page.goto(base + "/library");
  await click("Saved");
  await click("Open latest draft");
  await click("Project options");
  await click("Save a copy");
  await page.getByRole("dialog", { name: "Save a copy" }).waitFor();
  await click("Close");
  await page.goto(base + "/settings");
  await layout("settings");
  await page.getByText("@" + name, { exact: true }).waitFor();
  await page.getByRole("button", { name: "Manage recovery email" }).waitFor();
  await click("Letterboxd");
  await page.getByLabel(/Letterboxd username/).fill("filmtest");
  await click("Check profile");
  await click("Confirm profile");
  await page.getByText("Letterboxd · @filmtest").waitFor();
  await click("Profile");
  const linkedUsername = page.getByRole("textbox", {
    name: "Username",
    exact: true,
  });
  assert.equal(await linkedUsername.inputValue(), "@filmtest");
  assert.equal(await linkedUsername.isEditable(), false);
  await click("Sign out");
  await page.waitForURL("**/login", { timeout: 8000 });
  await checkCredentialsForm();
  for (const action of ["register", "login", "logout"])
    await call(page, { action }, 401);
  await page.getByLabel("Username").fill(name);
  await page.getByLabel("Password", { exact: true }).fill(randomUUID());
  await click("Log in");
  await page.getByRole("alert").waitFor();
  await page.getByLabel("Username").fill(name);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await click("Log in");
  await page.waitForURL("**/dashboard");
  await page.getByText("Latest · A sample").waitFor();
  assert.equal(await page.getByText("Import from Letterboxd").count(), 0);
  await click("Browse diary");
  const diary = page.getByRole("dialog", { name: "My diary" });
  await diary.getByText("A sample").waitFor();
  assert.equal(await diary.getByRole("textbox").count(), 0);
  await click("Other sources");
  await page.getByLabel("Username or review URL").waitFor();
  await click("Back to my diary");
  await diary.getByText("A sample").waitFor();
  await click("Close");
  assert.deepEqual(errors, []);
  console.log(
    "Registration, setup, redirects, draft, username login and responsive pages passed",
  );
} finally {
  await browser.close();
  await cleanup();
}
