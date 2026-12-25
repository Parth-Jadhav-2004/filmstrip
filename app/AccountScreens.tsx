"use client";

import dynamic from "next/dynamic";

// These share a route with Home. Keep their forms and validation out of
// the dashboard bundle while preserving server rendering on direct visits.
export const Onboarding = dynamic(() =>
  import("./Onboarding").then((m) => m.Onboarding),
);
export const Setup = dynamic(() => import("./Setup").then((m) => m.Setup));
