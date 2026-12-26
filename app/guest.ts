import { createContext } from "react";
import { guestProfile, type Member } from "./profile";
import { identity, preferences } from "./profileSchemas";

const key = "filmstrip:guest-profile";
export const GuestDiary = createContext<((handle: string) => void) | null>(
  null,
);

export function readGuest() {
  const guest = guestProfile();
  try {
    const stored = JSON.parse(localStorage.getItem(key) || "null");
    if (
      stored &&
      typeof stored.handle === "string" &&
      /^[\w-]{0,40}$/.test(stored.handle)
    )
      return {
        ...guest,
        ...identity.parse(stored),
        ...preferences.parse(stored),
        handle: stored.handle as string,
      };
  } catch {
    // Malformed or unavailable storage should still allow a fresh session.
  }
  return guest;
}

export function writeGuest(profile: Member) {
  localStorage.setItem(key, JSON.stringify(profile));
}
