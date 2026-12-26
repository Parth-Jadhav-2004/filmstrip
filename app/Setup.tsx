"use client";
import { useEffect, useRef, useState } from "react";
import { UserButton, useClerk, useUser } from "@clerk/nextjs";
import dynamic from "next/dynamic";
import type Konva from "konva";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Progress } from "./ui/progress";
import { Select } from "./ui/editor";
import {
  Brand,
  Bar,
  Portrait,
  SignOut,
  saveDraft,
  useConfirmation,
  useTask,
} from "./kit";
import {
  ArrowRight,
  ArrowLeft,
  Search,
  Upload,
  UserRound,
  SlidersHorizontal,
  BookOpen,
  Check,
  ChevronRight,
} from "lucide-react";
import { AccountAction } from "./AccountAction";
import { navigate, warmEditor } from "./navigation";
import {
  type Member,
  guestOwner,
  steps,
  compose,
  designUsername,
  looks,
} from "./profile";
import {
  type Project,
  type Film,
  art,
  demo,
  letterboxdMark,
  sizes,
} from "./model";
import { enrich, getDiary } from "./diary";
import { requestLibrary } from "./libraryClient";
import { identity, preferences } from "./profileSchemas";
import { Source } from "./Source";
const Poster = dynamic(() => import("./Poster"), { ssr: false });
const sections = [
  ["Profile", UserRound],
  ["Style", SlidersHorizontal],
  ["Letterboxd", BookOpen],
] as const;
const headings = [
  "Your profile",
  "Your Letterboxd",
  "Your style",
  "Your first poster",
];
const notes = [
  "Choose how your name appears on your designs.",
  "Connect your public diary for monthly recaps, or skip this step and search by title.",
  "Choose your starting point. You can change every detail in the editor.",
  "Start with this design or choose another film.",
];
function Preview({ project }: { project: Project }) {
  const el = useRef<HTMLDivElement>(null),
    stage = useRef<Konva.Stage>(null);
  const [w, h] = sizes[project.style.size],
    [scale, fit] = useState(0);
  useEffect(() => {
    const box = el.current!;
    const ro = new ResizeObserver(() =>
      fit(Math.min(box.clientWidth / w, box.clientHeight / h)),
    );
    ro.observe(box);
    return () => ro.disconnect();
  }, [w, h]);
  return (
    <div className="firstPreview" ref={el}>
      <div style={{ width: w * scale, height: h * scale, overflow: "hidden" }}>
        <div
          style={{
            width: w,
            height: h,
            transform: "scale(" + scale + ")",
            transformOrigin: "top left",
          }}
        >
          <Poster
            project={project}
            stageRef={stage}
            change={() => {}}
            onState={() => {}}
          />
        </div>
      </div>
    </div>
  );
}
async function avatar(file: File) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 8000000)
    throw Error("Choose a JPG, PNG or WebP up to 8 MB.");
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 180;
  const side = Math.min(bitmap.width, bitmap.height);
  canvas
    .getContext("2d")!
    .drawImage(
      bitmap,
      (bitmap.width - side) / 2,
      (bitmap.height - side) / 2,
      side,
      side,
      0,
      0,
      180,
      180,
    );
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.84);
}
export function Setup({
  member,
  index,
  admin,
  onboarding,
  onSettings,
}: {
  member: Member;
  index: number;
  admin?: boolean;
  onSettings?: (m: Member) => void;
  onboarding?: {
    advance: (next: Member, entries?: Film[]) => void;
    done: (id: string | null) => Promise<void>;
    retry: () => void;
    saving: boolean;
    failure: string;
    entries?: Film[];
    suggestedHandle?: string;
  };
}) {
  const { user } = useUser();
  const { openUserProfile } = useClerk();
  const guest = member.owner === guestOwner;
  const { confirm, prompt } = useConfirmation();
  const settings = index === -1;
  const [section, setSection] =
    useState<(typeof sections)[number][0]>("Profile");
  useEffect(() => {
    if (settings && location.hash === "#letterboxd") setSection("Letterboxd");
  }, [settings]);
  const [m, set] = useState(() => ({
      ...member,
      display: guest && member.display === "Guest" ? "" : member.display,
      handle: onboarding?.suggestedHandle ?? member.handle,
    })),
    [found, show] = useState<Film[] | null>(null),
    [film, choose] = useState(demo),
    [search, open] = useState(false),
    [loading, load] = useState(index === 3 && !!m.handle);
  const [status, say] = useState("");
  const selected = useRef(false);
  const draft = useRef<{ film: Film; id: string } | null>(null);
  const entries = onboarding?.entries;
  const { busy, run, error, fail } = useTask();
  const handle = m.handle
    .trim()
    .replace(/^(?:https?:\/\/)?(?:www\.)?letterboxd\.com\//i, "")
    .replace(/^@/, "")
    .replace(/\/$/, "");
  const patch = (data: Partial<Member>) => {
    say("");
    fail("");
    set((current) => ({ ...current, ...data }));
  };
  function selectSection(next: typeof section) {
    say("");
    fail("");
    setSection(next);
    if (location.hash === "#letterboxd" && next !== "Letterboxd")
      history.replaceState(
        history.state,
        "",
        location.pathname + location.search,
      );
  }
  function settingsIdentity() {
    const result = identity.safeParse(
      guest && !m.display.trim() ? { ...m, display: "Guest" } : m,
    );
    if (!result.success) {
      setSection("Profile");
      throw Error("Check your display name, username and photo.");
    }
    return result.data;
  }
  useEffect(() => {
    if (index === 2) void import("./Poster").catch(() => {});
    if (index !== 3 || !member.handle) return;
    let live = true;
    (entries ? Promise.resolve(entries) : getDiary(member.handle))
      .then(async (entries) => {
        if (live && !selected.current && entries[0]) {
          const latest = await enrich(entries[0], true);
          if (live && !selected.current) choose(latest);
        }
      })
      .catch(() => {
        if (live)
          say("Couldn’t load your latest film. Try a title search instead.");
      })
      .finally(() => {
        if (live) load(false);
      });
    return () => {
      live = false;
    };
  }, [index, member.handle, entries]);
  const project = compose(m, film);
  const check = () =>
    run(async () => {
      if (!/^[\w-]{1,40}$/.test(handle))
        throw Error("Enter a Letterboxd username or profile URL.");
      const entries = await getDiary(handle);
      show(entries);
      patch({ handle });
    });
  function connect(user: string) {
    return run(async () => {
      if (
        !guest &&
        member.handle &&
        member.handle.toLowerCase() !== user.toLowerCase() &&
        !(await confirm(
          "Change Letterboxd profile?",
          "Changing this profile clears the saved diary archive for @" +
            member.handle +
            ". Continue?",
        ))
      )
        return;
      if (onboarding)
        return onboarding.advance(
          { ...m, handle: user },
          user ? (found ?? undefined) : undefined,
        );
      const updated = { ...m, ...settingsIdentity(), handle: user };
      if (!guest) {
        await requestLibrary({ ...m, action: "settings" });
        await requestLibrary({
          owner: m.owner,
          action: "letterboxd",
          letterboxd: user,
        });
      }
      set({ ...m, handle: user });
      onSettings?.(updated);
      show(null);
      say("Changes saved.");
    });
  }
  function save(edit = false) {
    if (index === 1 || (settings && section === "Letterboxd"))
      return found ? connect(handle) : check();
    return run(async () => {
      if (onboarding && index < 3) {
        if (index === 0 && !identity.safeParse(m).success)
          throw Error("Check your display name, username and photo.");
        return onboarding.advance(m);
      }
      if (onboarding) {
        if (edit) warmEditor();
        if ((edit || film !== demo) && draft.current?.film !== film)
          draft.current = { film, id: await saveDraft(m, project) };
        return onboarding.done(edit ? draft.current!.id : null);
      }
      const details = settingsIdentity();
      if (!guest) await requestLibrary({ ...m, action: "settings" });
      onSettings?.({
        ...member,
        ...details,
        ...preferences.parse(m),
      });
      say("Changes saved.");
    });
  }
  const photo = useRef<HTMLInputElement>(null);
  const profile = (
    <div className="stack" id="poster-profile">
      <div className="photoRow">
        {settings && (
          <img
            className="photoBackdrop"
            src={
              "/previews/" +
              {
                Minimal: "p3-640",
                Cinematic: "b0-640",
                Editorial: "b2-640",
                "Art focused": "p4",
                Typography: "b5",
              }[m.look] +
              ".webp"
            }
            alt=""
          />
        )}
        <Portrait m={m} />
        <Input
          ref={photo}
          hidden
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) run(async () => patch({ avatar: await avatar(file) }));
            e.target.value = "";
          }}
        />
        <Button
          type="button"
          variant="outline"
          onClick={() => photo.current?.click()}
        >
          <Upload />
          {m.avatar && settings ? "Change photo" : "Add photo"}
        </Button>
        {m.avatar && (
          <Button
            type="button"
            variant="ghost"
            onClick={() => patch({ avatar: "" })}
          >
            Remove
          </Button>
        )}
      </div>
      <Label className="field">
        Display name
        <Input
          required={!guest}
          placeholder={guest ? "Your name" : undefined}
          onInvalid={() => setSection("Profile")}
          maxLength={48}
          value={m.display}
          onChange={(e) => patch({ display: e.target.value })}
        />
      </Label>
      <Label className="field">
        Username
        <Input
          autoCapitalize="none"
          placeholder="@username"
          maxLength={48}
          readOnly={!!member.handle}
          value={member.handle ? designUsername(member) : m.credit}
          onChange={(e) => patch({ credit: e.target.value })}
        />
      </Label>
      {settings ? (
        <div className="profileUsernameNote">
          <p>
            {member.handle
              ? "New designs use your Letterboxd username."
              : "This username appears on new designs."}
          </p>
          <Button
            type="button"
            variant="ghost"
            size="bare"
            onClick={() => selectSection("Letterboxd")}
          >
            {member.handle ? "Change" : "Use Letterboxd"} <ChevronRight />
          </Button>
        </div>
      ) : (
        member.handle && <p>New designs use your linked Letterboxd username.</p>
      )}
    </div>
  );
  const diary = (
    <div className="stack">
      <Label className="field">
        Letterboxd username or profile URL
        <Input
          autoCapitalize="none"
          placeholder="@username"
          disabled={!settings && busy}
          readOnly={settings && busy}
          value={m.handle}
          onChange={(e) => {
            show(null);
            patch({ handle: e.target.value });
          }}
        />
      </Label>
      {found && (
        <div className="connection">
          <h3>@{handle}</h3>
          <p>
            {found.length
              ? found.length +
                (found.length === 1
                  ? " recent diary entry"
                  : " recent diary entries")
              : "Public profile found. No recent watches."}
          </p>
          <div className="miniFilms">
            {found
              .slice(0, 4)
              .map((f, i) =>
                f.poster ? (
                  <img key={i} src={art(f.poster)} alt={f.title} />
                ) : (
                  <small key={i}>{f.title}</small>
                ),
              )}
          </div>
        </div>
      )}
      <p>
        {guest
          ? "Use a public profile to pick recent watches and add your username to new designs."
          : "Filmstrip saves dated public entries daily. We don’t verify ownership or read private logs. Changing or unlinking a profile clears its saved diary archive."}
      </p>
      {settings && (
        <div className="actions">
          <Button type="submit" disabled={busy || !handle}>
            {busy
              ? found
                ? "Saving…"
                : "Checking…"
              : found
                ? "Confirm profile"
                : "Check profile"}
          </Button>
          {member.handle && (
            <Button type="button" variant="ghost" onClick={() => connect("")}>
              Unlink
            </Button>
          )}
        </div>
      )}
    </div>
  );
  const prefs = (
    <div className="stack stylePreferences">
      <h3>What do you make most?</h3>
      <div className="choices">
        {(["Poster", "Four films", "Monthly story"] as const).map((kind) => (
          <Button
            type="button"
            key={kind}
            variant="outline"
            aria-pressed={kind === m.kind}
            onClick={() => patch({ kind })}
          >
            {kind}
          </Button>
        ))}
      </div>
      <h3>
        Preferred style
        {settings && <span className="selectedStyle">{m.look}</span>}
      </h3>
      <div className="looks">
        {(Object.keys(looks) as Member["look"][]).map((look, i) => (
          <Button
            type="button"
            key={look}
            aria-label={look}
            title={look}
            size="bare"
            variant="ghost"
            aria-pressed={look === m.look}
            onClick={() => patch({ look })}
          >
            {settings ? (
              <span className="lookPreview">
                <img
                  src={"/templates/" + looks[look].toLowerCase() + ".webp"}
                  alt=""
                />
                {look === m.look && <Check aria-hidden />}
              </span>
            ) : (
              <span className={"sample sample" + i}>
                <img
                  alt=""
                  src={
                    "/previews/" + ["p3", "b0", "b2", "p4", "b5"][i] + ".webp"
                  }
                />
                <b>2049</b>
              </span>
            )}
            {!settings && look}
          </Button>
        ))}
      </div>
      <Select
        label="Default canvas"
        value={m.format}
        onChange={(v) => patch({ format: v as Member["format"] })}
        data={Object.entries(sizes).map(([value, v]) => ({
          value,
          label: value + " · " + v[2],
        }))}
      />
    </div>
  );
  if (settings)
    return (
      <div className="frame privatePage">
        <Bar m={member} path="settings" />
        <main className="profileSettings">
          <div className="profileNavigation">
            <h1>Settings</h1>
            <div
              className="profileSections"
              role="group"
              aria-label="Settings section"
            >
              {sections.map(([name, Icon]) => (
                <Button
                  key={name}
                  variant="ghost"
                  size="bare"
                  aria-pressed={section === name}
                  disabled={busy}
                  onClick={() => selectSection(name)}
                >
                  <Icon aria-hidden />
                  {name}
                </Button>
              ))}
            </div>
          </div>
          <div className="profilePanel">
            <h2>
              {section === "Letterboxd" && (
                <img src={letterboxdMark} width={38} alt="" />
              )}
              {section === "Style"
                ? "Creative preferences"
                : section === "Letterboxd" && member.handle
                  ? "Letterboxd · @" + member.handle
                  : section}
            </h2>
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                if (!busy) save();
              }}
            >
              {section === "Profile"
                ? profile
                : section === "Style"
                  ? prefs
                  : diary}
              {error}
              <div className="profileSave">
                {status && (
                  <p role="status">
                    <Check aria-hidden />
                    {status}
                  </p>
                )}
                {section !== "Letterboxd" && (
                  <Button type="submit" disabled={busy}>
                    {busy ? "Saving…" : "Save changes"}
                  </Button>
                )}
              </div>
            </form>
            {guest && section !== "Style" && (
              <section className="profileStorage" aria-label="Sync options">
                <p>
                  {section === "Profile"
                    ? "Your designs are saved in this browser."
                    : "Keep a daily history for monthly stories."}
                </p>
                <AccountAction
                  feature={section === "Profile" ? "backup" : "sync"}
                />
              </section>
            )}
            {!guest && section === "Profile" && (
              <section className="profileAccount" aria-label="Account">
                <div className="profileLogin">
                  <UserButton />
                  <div>
                    {user?.username && (
                      <div className="loginName">
                        Filmstrip account <strong>@{user.username}</strong>
                      </div>
                    )}
                    {user && (
                      <p>
                        {user.primaryEmailAddress?.verification.status ===
                        "verified"
                          ? "Recovery email · " +
                            user.primaryEmailAddress.emailAddress
                          : "Verify an email address to recover your username or password."}
                      </p>
                    )}
                  </div>
                </div>
                <div className="actions">
                  {user && (
                    <Button variant="outline" onClick={() => openUserProfile()}>
                      {user.primaryEmailAddress
                        ? "Manage recovery email"
                        : "Add recovery email"}
                    </Button>
                  )}
                  {admin && <a href="/admin">Admin dashboard</a>}
                  <SignOut />
                </div>
              </section>
            )}
          </div>
        </main>
        {prompt}
      </div>
    );
  return (
    <div className="frame">
      <header className="mast">
        <Brand />
        <SignOut />
      </header>
      <main className="split setup">
        <section className="intro">
          <small>Step {index + 1} of 4</small>
          <Progress aria-label="Setup progress" value={(index + 1) * 25} />
          <h1>{headings[index]}</h1>
          <p>{notes[index]}</p>
          {index === 3 && (
            <>
              <p>
                {loading
                  ? "Finding your latest watch…"
                  : (film === demo ? "Sample · " : "") + film.title}
              </p>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => open(true)}
              >
                <Search />
                Choose another film
              </Button>
            </>
          )}
        </section>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          {index === 0 && profile}
          {index === 2 && prefs}
          {index === 1 && diary}
          {index === 3 && <Preview project={project} />}
          {status && <p role="status">{status}</p>}
          {onboarding?.saving && <small role="status">Saving progress…</small>}
          {onboarding?.failure && (
            <div role="alert">
              {onboarding.failure}
              <Button
                type="button"
                variant="outline"
                onClick={onboarding.retry}
              >
                Retry save
              </Button>
            </div>
          )}
          <div className={index === 3 ? "actions firstActions" : "actions"}>
            {index > 0 && (
              <Button
                aria-label="Back"
                type="button"
                disabled={busy}
                variant="outline"
                size="icon"
                onClick={() => navigate("/onboarding/" + steps[index - 1])}
              >
                <ArrowLeft />
              </Button>
            )}
            {index === 3 && (
              <Button
                type="button"
                variant="outline"
                className="editPoster"
                disabled={busy || loading || !!onboarding?.failure}
                onPointerEnter={warmEditor}
                onClick={() => save(true)}
              >
                {loading ? "Loading poster…" : "Edit my first poster"}
              </Button>
            )}
            <Button
              type="submit"
              disabled={busy || !!onboarding?.failure}
              className="cta"
            >
              {busy
                ? index === 3
                  ? "Opening…"
                  : index === 1
                    ? "Checking…"
                    : "Saving…"
                : index === 1
                  ? found
                    ? "Connect profile"
                    : "Check profile"
                  : index === 3
                    ? "Open dashboard"
                    : "Continue"}
              <ArrowRight />
            </Button>
          </div>
          {index === 1 && (
            <Button
              type="button"
              className="manualSearch"
              variant="outline"
              disabled={busy}
              onClick={() => connect("")}
            >
              <Search />
              Continue with manual film search
            </Button>
          )}
          {error}
        </form>
      </main>
      {prompt}
      {search && (
        <Source
          handle=""
          diary={false}
          close={() => open(false)}
          pick={(films) => {
            selected.current = true;
            load(false);
            choose(films[0]);
            open(false);
          }}
        />
      )}
    </div>
  );
}
