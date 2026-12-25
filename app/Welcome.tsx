"use client";
import { Brand, Prints, useTask } from "./kit";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { ArrowRight, Eye, EyeOff } from "lucide-react";
import { useState } from "react";
import { useAuth, useSignIn, useSignUp } from "@clerk/nextjs";
import { useForm } from "react-hook-form";
export function Landing() {
  return (
    <div className="frame publicPage">
      <header className="mast">
        <Brand />
        <div className="row">
          <Button asChild variant="ghost">
            <a href="/login">Log in</a>
          </Button>
          <Button asChild variant="outline">
            <a href="/signup">Sign up</a>
          </Button>
        </div>
      </header>
      <main className="billboard">
        <div className="pitch">
          <h1>
            Your films,
            <br />
            framed.
          </h1>
          <p>
            Turn your Letterboxd diary into film posters, four-film recaps and
            monthly stories.
          </p>
          <Button className="cta" asChild>
            <a href="/signup">
              Get started <ArrowRight />
            </a>
          </Button>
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

export function Auth({ mode }: { mode: "login" | "signup" }) {
  const login = mode === "login";
  const { register, handleSubmit } = useForm<{
    name: string;
    password: string;
  }>();
  const { busy, error, run } = useTask();
  const { isLoaded: ready } = useAuth();
  const { signIn } = useSignIn();
  const { signUp } = useSignUp();
  const [visible, show] = useState(false);
  const submit = handleSubmit(({ name, password }) =>
    run(async () => {
      const username = name.trim().toLowerCase();
      const { error } = login
        ? await signIn.password({ identifier: username, password })
        : await signUp.password({ username, password });
      if (error) throw Error(error.longMessage || error.message);
      const attempt = login ? signIn : signUp;
      if (attempt.status !== "complete")
        throw Error("Account setup is incomplete. Please contact support.");
      const result = await attempt.finalize({
        navigate: ({ decorateUrl }) => {
          location.replace(decorateUrl("/dashboard"));
        },
      });
      if (result.error) throw Error(result.error.message);
    }),
  );
  return (
    <div className="frame">
      <header className="mast">
        <Brand />
        <a href={login ? "/signup" : "/login"}>
          {login ? "Create account" : "Log in"}
        </a>
      </header>
      <main className="split auth">
        <div className="authArt">
          <Prints compact />
        </div>
        <form className="stack authForm" method="post" onSubmit={submit}>
          <noscript>Enable JavaScript to continue securely.</noscript>
          <h1>{login ? "Welcome back" : "Create an account"}</h1>
          <Label className="field">
            Username
            <Input
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              required
              pattern={"[a-zA-Z0-9_\\-]{3,32}"}
              title="3–32 letters, numbers, underscores or hyphens"
              {...register("name")}
            />
          </Label>
          <div className="field">
            <Label htmlFor="password">Password</Label>
            <div className="password">
              <Input
                id="password"
                disabled={!ready}
                required
                type={visible ? "text" : "password"}
                autoComplete={login ? "current-password" : "new-password"}
                minLength={login ? undefined : 15}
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
              <small>
                Use at least 15 characters. Save your password somewhere safe.
                There’s no password reset.
              </small>
            )}
          </div>
          {!login && <div id="clerk-captcha" />}
          {error}
          <Button type="submit" className="cta" disabled={busy || !ready}>
            {busy ? "Please wait…" : login ? "Log in" : "Create account"}
            <ArrowRight />
          </Button>
          <p>
            {login ? "New to Filmstrip? " : "Already have an account? "}
            <a href={login ? "/signup" : "/login"}>
              {login ? "Sign up" : "Log in"}
            </a>
          </p>
        </form>
      </main>
    </div>
  );
}
