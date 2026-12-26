import { parsePublishableKey } from "@clerk/shared/keys";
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
import "./mobile-account.css";
import "./mobile-tools.css";
import "./gallery.css";
import "./workspace-controls.css";
import "./tool-rail.css";
import "./profile-settings.css";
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
  const key = parsePublishableKey(
    process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
  );
  return (
    <html lang="en" className="dark">
      <body>
        <ClientShell clerkHost={key?.frontendApi}>{children}</ClientShell>
      </body>
    </html>
  );
}
