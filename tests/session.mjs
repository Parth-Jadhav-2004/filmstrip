import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
export const base = process.env.BASE_URL || "http://127.0.0.1:3077";
export async function call(page, data, expected = 200) {
  const r = await page.request.post(base + "/api/library", {
    data,
    headers: { origin: base },
  });
  const body = await r.json();
  assert.equal(r.status(), expected, JSON.stringify(body));
  return body;
}
export const profile = {
  action: "profile",
  display: "Studio Test",
  avatar: "",
  credit: "",
};
export const preferences = {
  action: "preferences",
  kind: "Poster",
  look: "Cinematic",
  format: "Portrait",
};

const temporary = new Set();
export async function testAccount(page) {
  assert(["127.0.0.1", "localhost"].includes(new URL(base).hostname));
  assert(
    process.env.CLERK_SECRET_KEY?.startsWith("sk_test_"),
    "Use a Clerk development instance for browser tests.",
  );
  const publishableKey =
    process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ??
    process.env.CLERK_PUBLISHABLE_KEY;
  assert(publishableKey?.startsWith("pk_test_"));
  const { clerkSetup, setupClerkTestingToken } =
    await import("@clerk/testing/playwright");
  await clerkSetup({ dotenv: false, publishableKey });
  await setupClerkTestingToken({ page });
  const name = "fs_test_" + randomUUID().replaceAll("-", "").slice(0, 22);
  temporary.add(name);
  return {
    name,
    password: randomUUID(),
    email: name + "+clerk_test@example.com",
  };
}
export async function verifyCode(page) {
  await page.getByLabel("Verification code").fill("424242");
  await page.getByRole("button", { name: "Verify code", exact: true }).click();
}
export async function cleanup() {
  if (!temporary.size) return;
  const { createClerkClient } = await import("@clerk/backend");
  const { users } = createClerkClient({
    secretKey: process.env.CLERK_SECRET_KEY,
  });
  for (const name of temporary) {
    const { data } = await users.getUserList({ username: [name] });
    for (const user of data) {
      if (user.username === name) await users.deleteUser(user.id);
    }
    temporary.delete(name);
  }
}
export async function enter(page, cred, signup = false) {
  await page.goto(base + (signup ? "/signup" : "/login"));
  await page
    .getByLabel(signup ? "Username" : "Username or email", { exact: true })
    .fill(cred.name);
  if (signup) await page.getByLabel("Recovery email").fill(cred.email);
  await page.getByLabel("Password", { exact: true }).fill(cred.password);
  await page
    .getByRole("button", {
      name: signup ? "Create account" : "Log in",
      exact: true,
    })
    .click();
  if (signup) await verifyCode(page);
  await page.waitForURL(signup ? "**/onboarding/profile" : "**/dashboard", {
    timeout: 20000,
  });
}
export async function editor(page, letterboxd = "") {
  const cred = await testAccount(page);
  await enter(page, cred, true);
  // Remove Clerk's testing-token route before ordinary application traffic.
  await page.context().unrouteAll({ behavior: "wait" });
  await call(page, profile);
  await call(page, { action: "letterboxd", letterboxd });
  await call(page, preferences);
  await call(page, { action: "preview" });
  await page.goto(base + "/editor");
  return cred;
}
