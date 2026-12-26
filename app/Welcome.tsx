"use client";
import { usePathname } from "next/navigation";
import { SectionLink } from "./navigation";
import { Brand, Prints, useTask } from "./shared";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { ArrowRight, Eye, EyeOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useAuth, useSignIn, useSignUp } from "@clerk/nextjs";
import { isClerkAPIResponseError } from "@clerk/nextjs/errors";
import { useForm } from "react-hook-form";
import { requestLibrary } from "./libraryClient";
export function Welcome() {
  const mode = usePathname().slice(1).replace(/\/$/, "") as Mode;
  const { isLoaded, isSignedIn } = useAuth();
  const checkedSession = useRef(false);
  useEffect(() => {
    // A browser-cached page can bypass the proxy. Only handle the initial
    // session here. A new sign-in must finish its own setup/recovery flow.
    if (!isLoaded || checkedSession.current) return;
    checkedSession.current = true;
    if (isSignedIn) location.replace("/dashboard");
  }, [isLoaded, isSignedIn]);
  return mode ? <Auth key={mode} mode={mode} /> : <Landing />;
}
function Landing() {
  return (
    <div className="frame publicPage">
      <header className="mast">
        <Brand section="guest" />
        <div className="row">
          <Button asChild variant="ghost">
            <SectionLink href="/login">Log in</SectionLink>
          </Button>
          <Button asChild variant="outline">
            <a href="/library">Library</a>
          </Button>
        </div>
      </header>
      <main className="billboard">
        <div className="pitch">
          <h1>
            Your films,
            <br />
            <span>framed.</span>
          </h1>
          <p>
            Search for a film or use your Letterboxd diary to make posters and
            monthly stories. No account required.
          </p>
          <Button className="cta" asChild>
            <a href="/create?poster=1">
              Create a poster <ArrowRight />
            </a>
          </Button>
          <a className="studioEntry" href="/dashboard">
            Open studio
          </a>
        </div>
        <Prints />
      </main>
      <section className="walk">
        {[
          ["Pick a film", "Connect your public diary or search by title."],
          [
            "Make it yours",
            "Choose artwork, set a rating and add your review.",
          ],
          [
            "Share the result",
            "Export a poster, a four-film grid or a month of stories.",
          ],
        ].map(([title, detail], i) => (
          <div key={title}>
            <span>0{i + 1}</span>
            <div>
              <h3>{title}</h3>
              <p>{detail}</p>
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}

type Mode = "login" | "signup" | "forgot-username" | "forgot-password";
type Step = "start" | "code" | "unknown" | "trust" | "new-password";
const headings = {
  login: "Welcome back",
  signup: "Create an account",
  "forgot-username": "Find your username",
  "forgot-password": "Reset your password",
};

function check({
  error,
}: {
  error: { longMessage?: string; message: string } | null;
}) {
  if (error) throw Error(error.longMessage || error.message);
}

const invalidCode =
  "That code is incorrect or expired. Check your email or request a new code.";

const minimumPasswordLength = 8;

export function Auth({ mode }: { mode: Mode }) {
  const login = mode === "login",
    signup = mode === "signup";
  const recovery = !login && !signup;
  const usernameRecovery = mode === "forgot-username";
  const [step, setStep] = useState<Step>("start");
  const [resent, setResent] = useState(false);
  const [visible, show] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  const { register, handleSubmit, resetField } = useForm<{
    name: string;
    email: string;
    password: string;
    code: string;
  }>({ shouldUnregister: true });
  const { busy, error, run } = useTask();
  const { isLoaded: ready } = useAuth();
  const { signIn } = useSignIn();
  const { signUp } = useSignUp();
  const enteringCode =
    step === "code" || step === "trust" || step === "unknown";

  async function sendCode(target: "code" | "trust") {
    if (target === "trust") check(await signIn.mfa.sendEmailCode());
    else if (signup) check(await signUp.verifications.sendEmailCode());
    else if (usernameRecovery) check(await signIn.emailCode.sendCode());
    else check(await signIn.resetPasswordEmailCode.sendCode());
    setStep(target);
  }

  async function finish() {
    if (
      !signup &&
      (signIn.status === "needs_client_trust" ||
        signIn.status === "needs_second_factor") &&
      signIn.supportedSecondFactors.some(
        (factor) => factor.strategy === "email_code",
      )
    )
      return sendCode("trust");
    const attempt = signup ? signUp : signIn;
    if (attempt.status !== "complete")
      throw Error("We couldn’t finish verification. Please start again.");
    check(
      await attempt.finalize({
        navigate: async ({ decorateUrl }) => {
          if (!signup) await requestLibrary({ action: "skipSetup" });
          const path = signup
            ? "/onboarding/profile"
            : usernameRecovery
              ? "/settings"
              : "/dashboard";
          location.replace(decorateUrl(path));
        },
      }),
    );
  }

  const submit = handleSubmit(({ name, email, password, code }) =>
    run(async () => {
      if (!ready) return;
      setResent(false);
      if (step === "start") {
        if (login) {
          check(
            await signIn.password({
              identifier: name.trim().toLowerCase(),
              password,
            }),
          );
          return finish();
        }
        const emailAddress = email.trim();
        if (signup) {
          check(
            await signUp.password({
              username: name.trim().toLowerCase(),
              emailAddress,
              password,
            }),
          );
        } else {
          const result = await signIn.create({ identifier: emailAddress });
          // Give an unknown address the same prompt as a registered one.
          if (
            result.error &&
            isClerkAPIResponseError(result.error) &&
            result.error.errors.some(
              (e) => e.code === "form_identifier_not_found",
            )
          ) {
            setStep("unknown");
            return;
          }
          check(result);
        }
        return sendCode("code");
      }
      if (step === "unknown") throw Error(invalidCode);
      if (step === "new-password") {
        check(
          await signIn.resetPasswordEmailCode.submitPassword({
            password,
            signOutOfOtherSessions: true,
          }),
        );
      } else if (step === "trust") {
        check(await signIn.mfa.verifyEmailCode({ code }));
      } else if (signup) {
        check(await signUp.verifications.verifyEmailCode({ code }));
      } else {
        const factor = usernameRecovery
          ? signIn.emailCode
          : signIn.resetPasswordEmailCode;
        const result = await factor.verifyCode({ code });
        if (result.error) throw Error(invalidCode);
        if (signIn.status === "needs_new_password") {
          setStep("new-password");
          return;
        }
      }
      await finish();
    }),
  );

  const action = enteringCode
    ? "Verify code"
    : step === "new-password"
      ? "Reset password"
      : recovery
        ? "Send code"
        : login
          ? "Log in"
          : "Create account";
  return (
    <div className="frame accessPage">
      <header className="mast">
        <Brand section="guest" />
        <SectionLink href={login ? "/signup" : "/login"}>
          {login ? "Create account" : "Log in"}
        </SectionLink>
      </header>
      <main className="split auth">
        <div className="authArt" aria-hidden="true">
          <Prints compact />
        </div>
        <form className="stack authForm" method="post" onSubmit={submit}>
          <noscript>Enable JavaScript to continue securely.</noscript>
          <h1>
            {enteringCode
              ? "Check your email"
              : step === "new-password"
                ? "Choose a new password"
                : headings[mode]}
          </h1>
          {step === "start" && !recovery && (
            <p className="authIntro">
              {login
                ? "Log in to return to your posters and drafts."
                : "Back up designs across devices and sync your public diary daily."}
            </p>
          )}
          {step === "start" && recovery && (
            <p>
              {usernameRecovery
                ? "Use your recovery email to sign in with a code and see your username in Profile."
                : "Enter your recovery email to get a password reset code."}
            </p>
          )}
          {step === "start" && !recovery && (
            <Label className="field">
              {login ? "Username or email" : "Username"}
              <Input
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                required
                pattern={login ? undefined : "[a-zA-Z0-9_\\-]{3,32}"}
                title={
                  login
                    ? undefined
                    : "3–32 letters, numbers, underscores or hyphens"
                }
                {...register("name")}
              />
            </Label>
          )}
          {step === "start" && !login && (
            <Label className="field">
              Recovery email
              <Input
                type="email"
                required
                autoComplete="email"
                autoCapitalize="none"
                spellCheck={false}
                {...register("email")}
              />
            </Label>
          )}
          {enteringCode && (
            <>
              <p role="status">
                {resent
                  ? "A new code was requested."
                  : step === "trust"
                    ? "Enter the code sent to your email to confirm this device."
                    : signup
                      ? "Enter the code we sent to verify your recovery email."
                      : "If that address is linked to an account, you’ll receive a six-digit code."}
              </p>
              <Label className="field">
                Verification code
                <Input
                  autoFocus
                  required
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  {...register("code")}
                />
              </Label>
            </>
          )}
          {((step === "start" && !recovery) || step === "new-password") && (
            <div className="field">
              <Label htmlFor="password">
                {step === "new-password" ? "New password" : "Password"}
              </Label>
              <div className="password">
                <Input
                  id="password"
                  disabled={!hydrated}
                  required
                  type={visible ? "text" : "password"}
                  autoComplete={login ? "current-password" : "new-password"}
                  minLength={login ? undefined : minimumPasswordLength}
                  {...register("password")}
                />
                <Button
                  aria-label={visible ? "Hide password" : "Show password"}
                  variant="ghost"
                  size="icon"
                  type="button"
                  onClick={() => show(!visible)}
                >
                  {visible ? <EyeOff /> : <Eye />}
                </Button>
              </div>
              {!login && (
                <small>Use at least {minimumPasswordLength} characters.</small>
              )}
            </div>
          )}
          {signup && <div id="clerk-captcha" />}
          {error}
          <Button
            type="submit"
            className="cta"
            disabled={busy || !ready}
            aria-busy={busy || !ready}
            aria-live="polite"
          >
            {!ready ? "Connecting…" : busy ? "Please wait…" : action}
            {ready && !busy && <ArrowRight />}
          </Button>
          {enteringCode && (
            <Button
              variant="outline"
              type="button"
              disabled={busy || !ready}
              onClick={() =>
                run(async () => {
                  if (step !== "unknown") await sendCode(step);
                  resetField("code");
                  setResent(true);
                })
              }
            >
              Resend code
            </Button>
          )}
          {step === "start" && login && (
            <p className="recoveryLinks">
              <SectionLink href="/forgot-username">
                Forgot username?
              </SectionLink>
              <SectionLink href="/forgot-password">
                Forgot password?
              </SectionLink>
            </p>
          )}
          {step !== "start" ? (
            <p>
              <a href={"/" + mode}>Start over</a>
            </p>
          ) : recovery ? (
            <p>
              <SectionLink href="/login">Back to log in</SectionLink>
            </p>
          ) : (
            <p className="alternateAuth">
              {login ? "New to Filmstrip? " : "Already have an account? "}
              <SectionLink href={login ? "/signup" : "/login"}>
                {login ? "Sign up" : "Log in"}
              </SectionLink>
            </p>
          )}
        </form>
      </main>
    </div>
  );
}
