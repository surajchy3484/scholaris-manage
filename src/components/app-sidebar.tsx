import { useQueryClient } from "@tanstack/react-query";
import { AcademicYearSelect } from "@/components/academic-year-select";
import { useEffect, useState, useRef, type SyntheticEvent } from "react";
import { Link, useRouter, useRouterState } from "@tanstack/react-router";
import {
  BarChart3,
  BookOpen,
  CalendarCheck,
  ChevronDown,
  ClipboardList,
  Download,
  FileText,
  GraduationCap,
  HelpCircle,
  LayoutDashboard,
  LifeBuoy,
  Megaphone,
  School,
  LogOut,
  Moon,
  MousePointerClick,
  Settings as SettingsIcon,
  Smartphone,
  Sun,
  ShieldCheck,
  Users,
} from "lucide-react";
import { toast } from "sonner";

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { useTheme } from "@/hooks/use-theme";
import { usePwaInstall } from "@/hooks/use-pwa-install";
import { logoutLocal, useAuth } from "@/lib/auth";
import type { AppModule } from "@/lib/access-control";
import { BrandName } from "@/components/brand";

const SCHOLARS_KEY = "scholaris:scholars-menu-open";

const SCHOLARS_ITEMS = [
  {
    to: "/academic-years",
    label: "Academic Year",
    icon: CalendarCheck,
    module: "students" as AppModule,
    match: (p: string) => p.startsWith("/academic-years"),
  },
  {
    to: "/school-dashboard",
    label: "Student Management",
    icon: Users,
    module: "students" as AppModule,
    match: (p: string) => p.startsWith("/schools/"),
  },
  {
    to: "/exam-report",
    label: "Reports",
    icon: BarChart3,
    module: "exam_report" as AppModule,
    match: (p: string) => p.startsWith("/exam-report"),
  },
  {
    to: "/overall-report",
    label: "Overall Report",
    icon: FileText,
    module: "exam_report" as AppModule,
    match: (p: string) => p.startsWith("/overall-report"),
  },
  {
    to: "/assessments",
    label: "Assessment Master",
    icon: ClipboardList,
    module: "assessments" as AppModule,
    match: (p: string) => p.startsWith("/assessments"),
  },
  {
    to: "/clicker",
    label: "Clicker Data",
    icon: MousePointerClick,
    module: "clicker" as AppModule,
    match: (p: string) => p.startsWith("/clicker"),
  },
] as const;

/**
 * Single source of truth for app navigation. Replaces the old header dropdown:
 * one collapsible "Scholars" group plus the top-level modules, with the open
 * state remembered in localStorage and the active route highlighted.
 */
export function AppSidebar() {
  const queryClient = useQueryClient();
  const warmTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const cancelWarm = () => {
    if (warmTimer.current !== undefined) clearTimeout(warmTimer.current);
  };
  useEffect(
    () => () => {
      if (warmTimer.current !== undefined) clearTimeout(warmTimer.current);
    },
    [],
  );
  const warm = (event: SyntheticEvent) => {
    cancelWarm();
    const anchor = event.target instanceof Element ? event.target.closest("a") : null;
    const path = anchor?.getAttribute("href");
    if (!path) return;
    warmTimer.current = setTimeout(() => {
      void import("@/lib/navigation-prefetch")
        .then(({ prefetchSidebarData }) => prefetchSidebarData(queryClient, path))
        .catch(() => {});
    }, 100);
  };
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const router = useRouter();
  const { theme, toggle } = useTheme();
  const { setOpenMobile, isMobile } = useSidebar();
  const { installed, canInstall, isIos, promptInstall } = usePwaInstall();
  const [scholarsOpen, setScholarsOpen] = useState(true);
  const { can, profile } = useAuth();
  const scholarsItems = SCHOLARS_ITEMS.filter((i) => can(i.module));

  useEffect(() => {
    const saved = localStorage.getItem(SCHOLARS_KEY);
    if (saved !== null) setScholarsOpen(saved === "1");
  }, []);

  const toggleScholars = () =>
    setScholarsOpen((v) => {
      localStorage.setItem(SCHOLARS_KEY, v ? "0" : "1");
      return !v;
    });

  const close = () => {
    if (isMobile) setOpenMobile(false);
  };

  const signOut = () => {
    close();
    logoutLocal();
    toast.success("Signed out");
    router.navigate({ to: "/login", replace: true });
  };

  const scholarsActive = scholarsItems.some((i) => i.match(pathname));

  const install = async () => {
    if (canInstall) {
      const ok = await promptInstall();
      if (ok) toast.success("Installing SchoolRise...");
      return;
    }
    toast.info(
      isIos
        ? "On iPhone: tap Share, then 'Add to Home Screen' to install SchoolRise."
        : "To install SchoolRise, use your browser's 'Add to Home Screen' option.",
    );
  };

  return (
    <Sidebar collapsible="offcanvas" className="border-r border-sidebar-border">
      <SidebarHeader className="p-3">
        <Link to="/" onClick={close} className="flex min-w-0 items-center gap-2.5">
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-primary to-primary-glow text-primary-foreground shadow-elegant">
            <GraduationCap className="h-5 w-5" />
          </div>
          <div className="flex min-w-0 flex-col leading-none">
            <BrandName className="truncate font-display text-lg font-bold tracking-tight" />
            <span className="truncate text-[10px] uppercase tracking-widest text-muted-foreground">
              School Manager
            </span>
          </div>
        </Link>
      </SidebarHeader>

      <SidebarContent onPointerOver={warm} onFocusCapture={warm} onPointerLeave={cancelWarm}>
        <AcademicYearSelect />
        <SidebarGroup>
          <SidebarGroupLabel>Overview</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {can("main_dashboard") && (
                <SidebarMenuItem>
                  <SidebarMenuButton asChild isActive={pathname === "/"} tooltip="Main Dashboard">
                    <Link to="/" onClick={close}>
                      <LayoutDashboard />
                      <span>Main Dashboard</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              )}

              {can("dashboard") && (
                <SidebarMenuItem>
                  <SidebarMenuButton
                    asChild
                    isActive={pathname === "/school-dashboard"}
                    tooltip="School Dashboard"
                  >
                    <Link to="/school-dashboard" onClick={close}>
                      <School />
                      <span>School Dashboard</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              )}

              {scholarsItems.length > 0 && (
                <SidebarMenuItem>
                  <SidebarMenuButton
                    onClick={toggleScholars}
                    isActive={scholarsActive && !scholarsOpen}
                    aria-expanded={scholarsOpen}
                  >
                    <Users />
                    <span>Scholars</span>
                    <ChevronDown
                      className={`ml-auto transition-transform duration-200 ${scholarsOpen ? "rotate-180" : ""}`}
                    />
                  </SidebarMenuButton>
                  <div
                    className={`grid transition-all duration-200 ease-out ${
                      scholarsOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
                    }`}
                  >
                    <div className="overflow-hidden">
                      <SidebarMenuSub>
                        {scholarsItems.map((item) => (
                          <SidebarMenuSubItem key={item.label}>
                            <SidebarMenuSubButton asChild isActive={item.match(pathname)}>
                              <Link to={item.to} onClick={close}>
                                <item.icon />
                                <span>{item.label}</span>
                              </Link>
                            </SidebarMenuSubButton>
                          </SidebarMenuSubItem>
                        ))}
                      </SidebarMenuSub>
                    </div>
                  </div>
                </SidebarMenuItem>
              )}

              {can("questions") && (
                <>
                  <SidebarMenuItem>
                    <SidebarMenuButton
                      asChild
                      isActive={pathname.startsWith("/questions")}
                      tooltip="Question Master"
                    >
                      <Link to="/questions" onClick={close}>
                        <HelpCircle />
                        <span>Question Master</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                  <SidebarMenuItem>
                    <SidebarMenuButton
                      asChild
                      isActive={pathname.startsWith("/question-bank")}
                      tooltip="Question Bank"
                    >
                      <Link to="/question-bank" onClick={close}>
                        <BookOpen />
                        <span>Question Bank</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                </>
              )}

              {can("session_status") && (
                <SidebarMenuItem>
                  <SidebarMenuButton
                    asChild
                    isActive={pathname.startsWith("/session-status")}
                    tooltip="Session Status"
                  >
                    <Link to="/session-status" onClick={close}>
                      <CalendarCheck />
                      <span>Session Status</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              )}

              {can("users") && (
                <SidebarMenuItem>
                  <SidebarMenuButton
                    asChild
                    isActive={pathname.startsWith("/users")}
                    tooltip="User Access"
                  >
                    <Link to="/users" onClick={close}>
                      <ShieldCheck />
                      <span>User Access</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              )}

              {can("settings") && (
                <SidebarMenuItem>
                  <SidebarMenuButton
                    asChild
                    isActive={pathname.startsWith("/settings")}
                    tooltip="Settings"
                  >
                    <Link to="/settings" onClick={close}>
                      <SettingsIcon />
                      <span>Settings</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              )}

              {(can("support", "raise") || can("support", "view") || can("support", "manage")) && (
                <SidebarMenuItem>
                  <SidebarMenuButton
                    asChild
                    isActive={pathname.startsWith("/support")}
                    tooltip="Help & Support"
                  >
                    <Link to="/support" search={{ ticket: undefined }} onClick={close}>
                      <LifeBuoy />
                      <span>Help &amp; Support</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              )}

              {profile?.role === "admin" && (
                <SidebarMenuItem>
                  <SidebarMenuButton
                    asChild
                    isActive={pathname.startsWith("/broadcast")}
                    tooltip="Broadcast"
                  >
                    <Link to="/broadcast" onClick={close}>
                      <Megaphone />
                      <span>Broadcast</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              )}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className="gap-1 p-2">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton onClick={installed ? undefined : install} disabled={installed}>
              {installed ? <Smartphone /> : <Download />}
              <span>{installed ? "SchoolRise installed" : "Install SchoolRise"}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton onClick={toggle}>
              {theme === "dark" ? <Sun /> : <Moon />}
              <span>{theme === "dark" ? "Light mode" : "Dark mode"}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton onClick={signOut}>
              <LogOut />
              <span>Sign out</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}
