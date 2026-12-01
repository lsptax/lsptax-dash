import Logo from "@/assets/logo.png";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Outlet, useNavigate } from "react-router-dom";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/ThemeToggle";
import {
  CLIENT_LOGIN_PATH,
  CLIENT_PORTAL_QUERY_KEY,
  CLIENT_PORTAL_QUERY_OPTIONS,
  getClientMe,
  logoutClient,
} from "@/api/clientPortal";

export const clientMeQueryKey = [...CLIENT_PORTAL_QUERY_KEY, "me"] as const;

export default function ClientPortalLayout() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: me } = useQuery({
    queryKey: clientMeQueryKey,
    queryFn: getClientMe,
    ...CLIENT_PORTAL_QUERY_OPTIONS,
  });

  async function onSignOut() {
    await logoutClient();
    queryClient.removeQueries({ queryKey: CLIENT_PORTAL_QUERY_KEY });
    navigate(CLIENT_LOGIN_PATH, { replace: true });
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-3">
          <Link to="/client" className="shrink-0">
            <img className="h-10 w-auto" src={Logo} alt="Lone Star Property Tax" />
          </Link>
          <div className="flex min-w-0 items-center gap-2">
            {me?.clientName && (
              <span className="hidden truncate text-sm text-muted-foreground sm:inline">
                {me.clientName}
              </span>
            )}
            <ThemeToggle />
            <Button variant="ghost" size="sm" onClick={onSignOut}>
              <LogOut className="mr-1.5 h-4 w-4" aria-hidden />
              Sign out
            </Button>
          </div>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-4xl px-4 py-8">
        <Outlet />
      </main>
    </div>
  );
}
