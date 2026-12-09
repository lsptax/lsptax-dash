import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Outlet, useNavigate } from "react-router-dom";
import { LogOut, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import Seo from "@/components/Seo";
import { SITE_CONTACT } from "@/components/landing/content";
import { usePublicSiteFont } from "@/components/landing/hooks";
import {
  CLIENT_LOGIN_PATH,
  CLIENT_PORTAL_QUERY_KEY,
  CLIENT_PORTAL_QUERY_OPTIONS,
  getClientMe,
  logoutClient,
} from "@/api/clientPortal";
import { ClientBrand, ClientFooter } from "./ClientSiteChrome";

export const clientMeQueryKey = [...CLIENT_PORTAL_QUERY_KEY, "me"] as const;

export default function ClientPortalLayout() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  usePublicSiteFont();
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
    <div className="flex min-h-screen flex-col bg-background">
      <Seo
        title="Client portal | Lone Star Property Tax"
        description="Review and confirm the properties Lone Star Property Tax protests for you."
      />
      <header className="sticky top-0 z-40 border-b border-site-line bg-white/95 backdrop-blur supports-[backdrop-filter]:bg-white/85">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          <ClientBrand to="/client" />
          <div className="flex min-w-0 items-center gap-1 sm:gap-3">
            <a
              href={SITE_CONTACT.phoneHref}
              className="inline-flex h-10 items-center gap-2 rounded-full px-3 text-sm font-semibold text-site-navy hover:bg-site-sand"
              aria-label={`Call us at ${SITE_CONTACT.phone}`}
            >
              <Phone className="h-4 w-4 text-site-gold-ink" aria-hidden />
              <span className="hidden md:inline">{SITE_CONTACT.phone}</span>
            </a>
            {me?.clientName && (
              <span className="hidden max-w-[12rem] truncate text-sm text-muted-foreground lg:inline">
                {me.clientName}
              </span>
            )}
            <Button variant="outline" className="h-10 rounded-full" onClick={onSignOut}>
              <LogOut className="mr-1.5 h-4 w-4" aria-hidden />
              Sign out
            </Button>
          </div>
        </div>
      </header>
      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">
        <Outlet />
      </main>
      <ClientFooter />
    </div>
  );
}
