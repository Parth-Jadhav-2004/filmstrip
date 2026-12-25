import { z } from "zod";

export const identity = z.object({
  display: z.string().trim().min(1).max(48),
  credit: z.string().trim().max(48),
  avatar: z
    .string()
    .max(80000)
    .regex(/^(?:data:image\/jpeg;base64,[a-zA-Z0-9+/=]+)?$/),
});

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
