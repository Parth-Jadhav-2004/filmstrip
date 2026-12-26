import type { z } from "zod";
import type { identity, preferences } from "./profileSchemas";
import {
  blank,
  start,
  templateStyle,
  type Film,
  type Style,
  type Project,
} from "./model";
export const steps = ["profile", "letterboxd", "preferences", "preview"];
// Outside both the Clerk and legacy account namespaces.
export const guestOwner = "device/guest";
export const looks = {
  Minimal: "Noir",
  Cinematic: "Cinema",
  Editorial: "Editorial",
  "Art focused": "Panorama",
  Typography: "Marquee",
} as const;
export type Member = z.infer<typeof identity> &
  z.infer<typeof preferences> & {
    owner: string;
    step: number;
    handle: string;
  };
export function defaults(name: string) {
  return {
    display: name,
    credit: "@" + name,
    avatar: "",
    format: "Portrait",
    look: "Cinematic",
    kind: "Poster",
  } as const;
}
export function guestProfile(): Member {
  return {
    ...defaults("Guest"),
    owner: guestOwner,
    step: steps.length,
    handle: "",
    credit: "",
  };
}
// Existing accounts store their unlinked username in the original credit field.
// Only new designs inherit the linked handle. Restored projects own their text.
export function designUsername(m: Pick<Member, "handle" | "credit">) {
  const name = (m.handle || m.credit).trim().replace(/^@/, "");
  return name ? "@" + name : "";
}
export function compose(
  m: Member,
  film: Film,
  template: Style["template"] = looks[m.look],
): Project {
  const username = designUsername(m);
  return {
    ...start,
    usernameOnly: true,
    credit: username,
    films: [{ ...film, user: username }, blank, blank, blank],
    style: { ...templateStyle(start.style, template), size: m.format },
  };
}
export const draftKey = (owner: string) => "filmstrip:" + owner + ":draft";
export const projectPrefix = (owner: string) =>
  "filmstrip:" + owner + ":project:";
export const destination = (m: Member) =>
  steps[m.step] ? "/onboarding/" + steps[m.step] : "/dashboard";
