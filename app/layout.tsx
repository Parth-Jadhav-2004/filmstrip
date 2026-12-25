import { ClerkProvider } from "@clerk/nextjs";
import { shadcn } from "@clerk/ui/themes";
import { ClientShell } from "./ClientShell";
import "@fontsource-variable/geist";
import "@fontsource/barlow-condensed/700.css";
import "@fontsource-variable/dm-sans";
import "@fontsource/bebas-neue/400.css";
import "@fontsource/dm-serif-display/400.css";
import "@fontsource/space-mono/400.css";
import "@fontsource-variable/oswald";
import "./style.css";
import "./studio.css";
import "./mobile.css";
export const metadata = {
  title: "Filmstrip — Poster Studio",
  description:
    "Turn a film, a Letterboxd diary or four favorites into a poster.",
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="dark">
      <body>
        <ClerkProvider
          appearance={{ theme: shadcn }}
          signInUrl="/login"
          signUpUrl="/signup"
          afterSignOutUrl="/login"
          signInFallbackRedirectUrl="/dashboard"
          signUpFallbackRedirectUrl="/onboarding/profile"
        >
          <ClientShell>{children}</ClientShell>
        </ClerkProvider>
      </body>
    </html>
  );
}
