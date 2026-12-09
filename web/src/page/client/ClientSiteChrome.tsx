import { Link } from "react-router-dom";
import { Mail, Phone } from "lucide-react";
import logo from "@/assets/logo.svg";
import { SITE_CONTACT } from "@/components/landing/content";

/** The public site's logo and two-line wordmark, so the portal reads as part of lsptax.com. */
export function ClientBrand({ to, size = "md" }: { to: string; size?: "md" | "lg" }) {
  return (
    <Link to={to} className="flex shrink-0 items-center gap-3" aria-label="Lone Star Property Tax">
      <img src={logo} alt="" className={size === "lg" ? "h-14 w-auto" : "h-11 w-auto"} />
      <span className="font-serif text-lg font-semibold leading-tight text-site-navy">
        Lone Star
        <span className="block font-sans text-xs font-semibold uppercase tracking-[0.18em] text-site-gold-ink">
          Property Tax
        </span>
      </span>
    </Link>
  );
}

/** One line a stuck client can act on: call or email the office. */
export function ClientHelpLine({ className }: { className?: string }) {
  return (
    <p className={className}>
      Need help? Call{" "}
      <a href={SITE_CONTACT.phoneHref} className="font-semibold text-site-navy underline-offset-4 hover:underline">
        {SITE_CONTACT.phone}
      </a>{" "}
      or email{" "}
      <a href={`mailto:${SITE_CONTACT.email}`} className="font-semibold text-site-navy underline-offset-4 hover:underline">
        {SITE_CONTACT.email}
      </a>
      .
    </p>
  );
}

/** Slim version of the public site footer: contact, hours, and the legal links. */
export function ClientFooter() {
  return (
    <footer className="mt-auto bg-site-navy text-white/80">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 text-sm sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-2">
          <p className="font-serif text-base font-semibold text-white">Lone Star Property Tax</p>
          <p>{SITE_CONTACT.hours}</p>
        </div>
        <div className="space-y-2">
          <a href={SITE_CONTACT.phoneHref} className="flex items-center gap-2 hover:text-white">
            <Phone className="h-4 w-4 text-site-gold" aria-hidden />
            {SITE_CONTACT.phone}
          </a>
          <a href={`mailto:${SITE_CONTACT.email}`} className="flex items-center gap-2 hover:text-white">
            <Mail className="h-4 w-4 text-site-gold" aria-hidden />
            {SITE_CONTACT.email}
          </a>
        </div>
      </div>
      <div className="border-t border-white/10">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-4 text-xs sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} Lone Star Property Tax</p>
          <div className="flex gap-5">
            <Link to="/" className="hover:text-white">
              lsptax.com
            </Link>
            <Link to="/privacy" className="hover:text-white">
              Privacy Policy
            </Link>
            <Link to="/terms" className="hover:text-white">
              Terms of Use
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
