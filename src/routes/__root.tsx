import { createQueryRefreshQueue, shouldPollQuery } from "@/lib/query-refresh";
import { AcademicYearLabel, AcademicYearBoundary } from "@/components/academic-year-select";
import { resetAcademicYear } from "@/lib/academic-year";
import { getAccessToken } from "@/lib/app-access";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { GraduationCap, ArrowLeft, LogOut, ShieldCheck, UserRound } from "lucide-react";
import { SidebarProvider, SidebarTrigger, SidebarInset } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app-sidebar";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { Toaster } from "@/components/ui/sonner";
import { Button } from "@/components/ui/button";
import { logoutLocal, refreshProfileFromServer, useAuth } from "@/lib/auth";
import { setupOffline } from "@/lib/pwa";
import { BrandName } from "@/components/brand";
import { SupportNotificationBell } from "@/components/support-notification-bell";
import { supabase } from "@/integrations/supabase/client";
import { useTheme } from "@/hooks/use-theme";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: unknown; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold text-foreground">Something went wrong</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {error instanceof Error
            ? error.message
            : "An unexpected error occurred. Please try again."}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Button
            onClick={() => {
              router.invalidate();
              reset();
            }}
          >
            Try again
          </Button>
          <Button variant="outline" asChild>
            <a href="/">Go home</a>
          </Button>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { name: "theme-color", content: "#17764c" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-title", content: "SchoolRise" },
      { title: "Dashboard — SchoolRise" },
      {
        name: "description",
        content: "All your schools in one place.",
      },
      { property: "og:title", content: "Dashboard — SchoolRise" },
      {
        property: "og:description",
        content: "All your schools in one place.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: "Dashboard — SchoolRise" },
      { name: "twitter:description", content: "All your schools in one place." },
      {
        property: "og:image",
        content:
          "https://pub-bb2e103a32db4e198524a2e9ed8f35b4.r2.dev/4abcf4b6-0d2b-4d20-98ae-c150d68028f3/id-preview-295903e0--cc90d495-f9b5-4bed-aad1-c4d52efaac77.lovable.app-1783762067691.png",
      },
      {
        name: "twitter:image",
        content:
          "https://pub-bb2e103a32db4e198524a2e9ed8f35b4.r2.dev/4abcf4b6-0d2b-4d20-98ae-c150d68028f3/id-preview-295903e0--cc90d495-f9b5-4bed-aad1-c4d52efaac77.lovable.app-1783762067691.png",
      },
    ],
    links: [
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "icon", type: "image/png", href: "/favicon.png" },
      { rel: "apple-touch-icon", href: "/icon-192.png" },
      { rel: "stylesheet", href: appCss },

      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Inter:wght@400;500;600&display=swap",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
        <style>{`
          html, body { font-family: 'Inter', system-ui, sans-serif; }
          h1, h2, h3, h4, .font-display { font-family: 'Plus Jakarta Sans', system-ui, sans-serif; }
        `}</style>
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function Header() {
  const router = useRouter();
  const canGoBack = router.history.canGoBack?.() ?? false;
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { session, profile } = useAuth();
  const displayName = profile?.fullName?.trim() || profile?.username || session?.user || "User";
  const username = profile?.username || session?.user || "";
  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");

  return (
    <header className="sticky top-0 z-30 flex h-14 min-w-0 items-center gap-1 border-b border-border/60 bg-background/80 px-2 backdrop-blur-xl sm:gap-2 sm:px-4">
      <SidebarTrigger aria-label="Toggle navigation" className="shrink-0" />
      {pathname !== "/" && (
        <Button
          variant="outline"
          size="sm"
          className="shrink-0 gap-1 px-2 sm:gap-1.5 sm:px-3"
          disabled={!canGoBack}
          onClick={() => router.history.back()}
        >
          <ArrowLeft className="h-4 w-4" />
          <span className="sr-only sm:not-sr-only">Back</span>
        </Button>
      )}
      <Link
        to="/"
        aria-label="SchoolRise home"
        className="mr-auto flex min-w-0 shrink-0 items-center gap-2 md:hidden"
      >
        <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-primary to-primary-glow text-primary-foreground">
          <GraduationCap className="h-4 w-4" />
        </div>
        <BrandName className="hidden font-display font-bold sm:inline" />
      </Link>
      {pathname === "/" && (
        <>
          <img
            src="/reap-logo-transparent.png"
            alt="REAP"
            className="hidden h-10 w-10 rounded-full bg-white p-0.5 object-contain shadow-sm ring-1 ring-white/60 sm:block"
          />
          <span className="hidden text-xs font-semibold xl:block">
            Reach Education Action Program
          </span>
        </>
      )}
      <AcademicYearLabel />
      <SupportNotificationBell />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={`Open profile for ${displayName}`}
            className="flex shrink-0 items-center gap-2 rounded-full p-1.5 pr-2 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
          >
            <Avatar className="h-8 w-8 border border-primary/20">
              <AvatarFallback className="bg-primary/10 text-xs font-bold text-primary">
                {initials || <UserRound className="h-4 w-4" />}
              </AvatarFallback>
            </Avatar>
            <span className="hidden max-w-32 text-left sm:block">
              <span className="block truncate text-sm font-semibold">{displayName}</span>
              <span className="block truncate text-[11px] text-muted-foreground">
                {profile?.role === "admin" ? "Administrator" : username}
              </span>
            </span>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuLabel className="font-normal">
            <div className="flex items-center gap-3">
              <Avatar className="h-10 w-10 border border-primary/20">
                <AvatarFallback className="bg-primary/10 font-bold text-primary">
                  {initials || <UserRound className="h-5 w-5" />}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0">
                <p className="truncate font-semibold">{displayName}</p>
                <p className="truncate text-xs text-muted-foreground">@{username}</p>
                <p className="mt-1 flex items-center gap-1 text-xs capitalize text-primary">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {profile?.role || "user"}
                </p>
              </div>
            </div>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={() => {
              logoutLocal();
              void router.navigate({ to: "/login", replace: true });
            }}
            className="text-destructive focus:text-destructive"
          >
            <LogOut className="h-4 w-4" />
            Log out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  );
}

function AuthGate({ children }: { children: ReactNode }) {
  const { isAuthed, ready } = useAuth();
  const router = useRouter();
  // Permission changes made by an administrator land on the next page focus,
  // so nobody has to sign out and back in.
  useEffect(() => {
    if (!ready || !isAuthed) return;
    void refreshProfileFromServer();
    const onFocus = () => void refreshProfileFromServer();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [ready, isAuthed]);
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const onLogin = pathname === "/login";

  useEffect(() => {
    if (!ready) return;
    if (!isAuthed && !onLogin) {
      router.navigate({
        to: "/login",
        search: { redirect: pathname },
        replace: true,
      });
    }
  }, [ready, isAuthed, onLogin, pathname, router]);

  // Once we've hydrated and know the user is not signed in on a protected
  // route, hide the content instantly (redirect is running). Before hydration
  // we render children so the initial paint matches SSR.
  if (ready && !isAuthed && !onLogin) return null;
  return <>{children}</>;
}

function RootComponent() {
  useTheme();
  const { queryClient } = Route.useRouteContext();
  const { isAuthed, ready } = useAuth();
  useEffect(() => setupOffline(), []);
  useEffect(() => {
    if (!ready || !isAuthed) return;

    const refreshQueue = createQueryRefreshQueue(queryClient);
    const tables = [
      "app_users",
      "assessments",
      "attendance",
      "clicker_records",
      "exam_scores",
      "questions",
      "question_bank",
      "exam_types",
      "question_bank_migration_issues",
      "school_clusters",
      "school_divisions",
      "schools",
      "session_division_status",
      "sessions",
      "students",
      "student_enrollments",
      "academic_years",
      "assessment_results",
      "session_assignment_targets",
      "session_catalogue",
      "session_school_assignments",
      "session_coverage_settings",
      "class_session_plans",
    ] as const;
    const channel = tables.reduce(
      (current, table) =>
        current.on("postgres_changes", { event: "*", schema: "public", table }, () =>
          refreshQueue.enqueue(table),
        ),
      supabase.channel("scholaris-shared-data"),
    );
    void channel.subscribe();

    // Realtime may be unavailable on older deployments, so keep a quiet
    // fallback that refreshes active queries for other users' changes.
    const fallback = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      // Refresh visible data without invalidating every inactive sidebar page or
      // cancelling requests already in flight during an import.
      void queryClient.refetchQueries(
        { type: "active", predicate: (q) => shouldPollQuery(q.queryKey) },
        { cancelRefetch: false },
      );
    }, 60_000);
    return () => {
      window.clearInterval(fallback);
      refreshQueue.dispose();
      void supabase.removeChannel(channel);
    };
  }, [isAuthed, ready, queryClient]);
  useEffect(() => {
    let previousToken = getAccessToken();
    const clearOnAccountChange = (event: Event) => {
      const token = getAccessToken();
      const reason = (event as CustomEvent<{ reason?: string }>).detail?.reason;
      if (reason === "login" || reason === "logout" || token !== previousToken) {
        previousToken = token;
        resetAcademicYear();
        queryClient.clear();
      }
    };
    window.addEventListener("scholaris:auth", clearOnAccountChange);
    window.addEventListener("storage", clearOnAccountChange);
    return () => {
      window.removeEventListener("scholaris:auth", clearOnAccountChange);
      window.removeEventListener("storage", clearOnAccountChange);
    };
  }, [queryClient]);
  const [yearRevision, setYearRevision] = useState(0);
  useEffect(() => {
    const changed = () => {
      queryClient.clear();
      setYearRevision((v) => v + 1);
    };
    window.addEventListener("schoolrise:academic-year", changed);
    return () => window.removeEventListener("schoolrise:academic-year", changed);
  }, [queryClient]);
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const onLogin = pathname === "/login" || pathname.startsWith("/.lovable");
  return (
    <QueryClientProvider client={queryClient}>
      <AuthGate>
        {onLogin ? (
          <div className="min-h-screen bg-background text-foreground">
            <Outlet />
          </div>
        ) : (
          <AcademicYearBoundary>
            <SidebarProvider key={yearRevision}>
              <AppSidebar />
              <SidebarInset className="min-h-screen bg-background text-foreground">
                <Header />
                <main className="flex-1">
                  <Outlet />
                </main>
              </SidebarInset>
            </SidebarProvider>
          </AcademicYearBoundary>
        )}
      </AuthGate>
      <Toaster position="top-right" richColors />
    </QueryClientProvider>
  );
}
