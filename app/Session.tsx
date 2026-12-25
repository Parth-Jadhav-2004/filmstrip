import { ClerkProvider } from "@clerk/nextjs";
import { shadcn } from "@clerk/ui/themes";

const redirects = {
  signInUrl: "/login",
  signUpUrl: "/signup",
  afterSignOutUrl: "/login",
  signInFallbackRedirectUrl: "/dashboard",
  signUpFallbackRedirectUrl: "/onboarding/profile",
};

type LayoutProps = { children: React.ReactNode };

// Guest forms use Clerk hooks. Signing in opens a new document with the
// full UI for UserButton and the account management dialog.
export function GuestLayout({ children }: LayoutProps) {
  return (
    <ClerkProvider {...redirects} prefetchUI={false}>
      {children}
    </ClerkProvider>
  );
}

export function MemberLayout({ children }: LayoutProps) {
  return (
    <ClerkProvider {...redirects} appearance={{ theme: shadcn }}>
      {children}
    </ClerkProvider>
  );
}
