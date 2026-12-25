import { z } from "zod";
import {
  blank,
  start,
  templateStyle,
  type Film,
  type Style,
  type Project,
} from "./model";
export const steps = ["profile", "letterboxd", "preferences", "preview"];
export const identity = z.object({
  display: z.string().trim().min(1).max(48),
  credit: z.string().trim().max(48),
  avatar: z
    .string()
    .max(80000)
    .regex(/^(?:data:image\/jpeg;base64,[a-zA-Z0-9+/=]+)?$/),
});
export const looks = {
  Minimal: "Noir",
  Cinematic: "Cinema",
  Editorial: "Editorial",
  "Art focused": "Panorama",
  Typography: "Marquee",
} as const;
export const preferences = z.object({
  format: z.enum(["Portrait", "Story", "Square", "Wide"]),
  look: z.enum([
    "Minimal",
    "Cinematic",
    "Editorial",
    "Art focused",
    "Typography",
  ]),
  kind: z.enum(["Poster", "Four films", "Monthly story"]),
});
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
  };
}
export function compose(
  m: Member,
  film: Film,
  template: Style["template"] = looks[m.look],
): Project {
  return {
    ...start,
    credit: m.credit,
    films: [{ ...film, user: m.credit }, blank, blank, blank],
    style: { ...templateStyle(start.style, template), size: m.format },
  };
}
export const draftKey = (owner: string) => "filmstrip:" + owner + ":draft";
export const projectPrefix = (owner: string) =>
  "filmstrip:" + owner + ":project:";
export const destination = (m: Member) =>
  steps[m.step] ? "/onboarding/" + steps[m.step] : "/dashboard";
