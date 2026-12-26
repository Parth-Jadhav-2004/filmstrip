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
import { ArrowRight, ArrowLeft, Search, Upload } from "lucide-react";
import { navigate, warmEditor } from "./navigation";
import { type Member, steps, compose, designUsername, looks } from "./profile";
import { type Project, type Film, art, demo, sizes } from "./model";
import { enrich, getDiary } from "./diary";
import { requestLibrary } from "./libraryClient";
import { identity, preferences } from "./profileSchemas";
import { Source } from "./Source";
const Poster = dynamic(() => import("./Poster"), { ssr: false });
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
  const { confirm, prompt } = useConfirmation();
  const settings = index === -1;
  const [section, setSection] = useState("Profile");
  const [m, set] = useState(() => ({
      ...member,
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
      await requestLibrary({ ...m, action: "settings" });
      await requestLibrary({
        owner: m.owner,
        action: "letterboxd",
        letterboxd: user,
      });
      const updated = { ...m, ...identity.parse(m), handle: user };
      set(updated);
      onSettings?.(updated);
      show(null);
      say("Changes saved.");
    });
  }
  function save(edit = false) {
    if (index === 1) return found ? connect(handle) : check();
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
      await requestLibrary({ ...m, action: "settings" });
      onSettings?.({
        ...member,
        ...identity.parse(m),
        ...preferences.parse(m),
      });
      say("Changes saved.");
    });
  }
  const photo = useRef<HTMLInputElement>(null);
  const profile = (
    <div className="stack" id="poster-profile">
      <div className="photoRow">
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
          Add photo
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
          required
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
      {member.handle && <p>New designs use your linked Letterboxd username.</p>}
    </div>
  );
  const diary = (
    <div className="stack">
      <Label className="field">
        Letterboxd username or profile URL
        <Input
          autoCapitalize="none"
          placeholder="@username"
          disabled={busy}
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
        Filmstrip saves dated public entries daily. We don’t verify ownership or
        read private logs. Changing or unlinking a profile clears its saved
        diary archive.
      </p>
      {settings && (
        <div className="actions">
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => (found ? connect(handle) : check())}
          >
            {found ? "Confirm profile" : "Check profile"}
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
      <h3>Preferred style</h3>
      <div className="looks">
        {(Object.keys(looks) as Member["look"][]).map((look, i) => (
          <Button
            type="button"
            key={look}
            size="bare"
            variant="ghost"
            aria-pressed={look === m.look}
            onClick={() => patch({ look })}
          >
            <span className={"sample sample" + i}>
              <img
                alt=""
                src={"/previews/" + ["p3", "b0", "b2", "p4", "b5"][i] + ".webp"}
              />
              <b>2049</b>
            </span>
            {look}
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
  return (
    <div className={"frame " + (settings ? "privatePage" : "")}>
      {settings ? (
        <Bar m={member} path="settings" />
      ) : (
        <header className="mast">
          <Brand />
          <SignOut />
        </header>
      )}
      <main
        className={"split setup " + (settings ? "settings" : "")}
        data-section={section}
      >
        <section className="intro">
          {!settings && (
            <>
              <small>Step {index + 1} of 4</small>
              <Progress aria-label="Setup progress" value={(index + 1) * 25} />
            </>
          )}
          <h1>{settings ? "Profile & settings" : headings[index]}</h1>
          {settings && (
            <div
              className="settingsLinks segment"
              role="group"
              aria-label="Settings section"
            >
              {["Profile", "Style", "Letterboxd"].map((item) => (
                <Button
                  size="bare"
                  variant="ghost"
                  key={item}
                  aria-pressed={item === section}
                  onClick={() => setSection(item)}
                >
                  {item}
                </Button>
              ))}
            </div>
          )}
          {!settings && <p>{notes[index]}</p>}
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
          {(settings || index === 0) && profile}
          {settings && <h2 id="preferences">Creative preferences</h2>}
          {(settings || index === 2) && prefs}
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
                : settings
                  ? "Save changes"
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
          {settings && (
            <>
              <h2 id="letterboxd">
                Letterboxd {member.handle ? "· @" + member.handle : ""}
              </h2>
              {diary}
            </>
          )}
          {error}
        </form>
        {settings && (
          <section className="accountControls" aria-label="Account">
            <div className="row accountIdentity">
              <div className="desktopAccount">
                <UserButton />
              </div>
              {user?.username && (
                <span title={"@" + user.username}>@{user.username}</span>
              )}
            </div>

            {user && (
              <>
                <p className="recoveryAddress">
                  {user.primaryEmailAddress?.verification.status === "verified"
                    ? "Recovery email · " +
                      user.primaryEmailAddress.emailAddress
                    : "Add and verify an email address to recover your username or password."}
                </p>
                <Button
                  className="manageAccount"
                  variant="outline"
                  onClick={() => openUserProfile()}
                >
                  {user.primaryEmailAddress
                    ? "Manage recovery email"
                    : "Add recovery email"}
                </Button>
              </>
            )}
            {admin && (
              <p>
                <a href="/admin" style={{ color: "var(--accent)" }}>
                  Admin dashboard
                </a>
              </p>
            )}
            <SignOut />
          </section>
        )}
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
