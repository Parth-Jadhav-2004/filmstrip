import { chromium } from "playwright-core";
import { cleanup, base, editor } from "./session.mjs";
import assert from "node:assert/strict";

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
});
try {
  const page = await browser.newPage({ javaScriptEnabled: false });
  page.setDefaultTimeout(8000);

  let leaked = false;
  await page.route("**/*", (r) => {
    const u = new URL(r.request().url());
    if (u.searchParams.has("password")) {
      leaked = true;
      return r.abort();
    }
    return r.continue();
  });
  for (const path of ["signup", "login"]) {
    await page.goto(base + "/" + path);
    const form = page.locator("form.authForm");
    const field = form.locator("#password");
    assert(await field.isDisabled());
    assert(
      await form
        .locator('button[type="submit"], button:not([type])')
        .last()
        .isDisabled(),
    );
    assert.equal(await form.getAttribute("method"), "post");
  }
  for (const path of ["forgot-password", "forgot-username"]) {
    await page.goto(base + "/" + path);
    assert(await page.locator('.authForm button[type="submit"]').isDisabled());
    assert.equal(
      await page.locator(".authForm").getAttribute("method"),
      "post",
    );
  }
  for (const path of ["verify-email", "reset-password"]) {
    await page.goto(base + "/" + path + "?token=obsolete");
    assert.equal(page.url(), base + "/login");
  }
  const signedIn = await browser.newPage();
  await editor(signedIn);
  await signedIn.waitForFunction(() => window.Clerk?.session?.id);
  const sessionId = await signedIn.evaluate(() => window.Clerk.session.id);
  await page.context().addCookies(await signedIn.context().cookies());
  await signedIn.close();
  const endpoint = base + "/api/library";
  for (const [origin, action] of [
    ["https://invalid.example", "logout"],
    [base, "profile"],
  ]) {
    const response = await page.request.post(base + "/api/logout", {
      form: { action },
      headers: { origin },
    });
    assert.equal(response.status(), 403);
  }
  assert.equal((await page.request.get(endpoint)).status(), 200);
  await page.goto(base + "/settings");

  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL("**/login");
  assert.equal((await page.request.get(base + "/api/library")).status(), 401);
  const { createClerkClient } = await import("@clerk/backend");
  const clerk = createClerkClient({ secretKey: process.env.CLERK_SECRET_KEY });
  assert.equal((await clerk.sessions.getSession(sessionId)).status, "revoked");
  assert(!leaked);
  console.log("No-script auth and session invalidation passed");
} finally {
  await browser.close();
  await cleanup();
}
