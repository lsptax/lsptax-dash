import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import Seo from "@/components/Seo";
import { usePublicSiteFont } from "@/components/landing/hooks";
import { useQueryClient } from "@tanstack/react-query";
import {
  CLIENT_PORTAL_QUERY_KEY,
  requestClientLoginCode,
  verifyClientLogin,
} from "@/api/clientPortal";
import { ClientBrand, ClientFooter, ClientHelpLine } from "./ClientSiteChrome";

const CLIENT_HOME = "/client";

export default function ClientLoginPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const linkToken = searchParams.get("token");

  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [verifyingLink, setVerifyingLink] = useState(!!linkToken);
  // A magic link works once; StrictMode runs effects twice in dev, so guard the call.
  const linkAttempted = useRef(false);
  usePublicSiteFont();

  // Drop anything cached for a previous client before showing the new one's data.
  const enterPortal = useCallback(() => {
    queryClient.removeQueries({ queryKey: CLIENT_PORTAL_QUERY_KEY });
    navigate(CLIENT_HOME, { replace: true });
  }, [navigate, queryClient]);

  useEffect(() => {
    if (!linkToken || linkAttempted.current) return;
    linkAttempted.current = true;
    verifyClientLogin({ token: linkToken })
      .then(enterPortal)
      .catch((err: Error) => {
        setError(`${err.message} Enter your email to get a new code.`);
        setVerifyingLink(false);
        navigate("/client/login", { replace: true });
      });
  }, [linkToken, navigate, enterPortal]);

  async function onRequestCode(e: FormEvent) {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
      setError("Please enter a valid email address.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setNotice(await requestClientLoginCode(email.trim()));
      setStep("code");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  /** A fresh code for the same email; the server rate-limits repeats. */
  async function onResendCode() {
    setLoading(true);
    setError(null);
    setCode("");
    try {
      setNotice(`${await requestClientLoginCode(email.trim())} We sent a new code.`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function onVerifyCode(e: FormEvent) {
    e.preventDefault();
    if (!/^\d{6}$/.test(code)) {
      setError("Enter the 6-digit code from the email.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await verifyClientLogin({ email: email.trim(), code });
      enterPortal();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen w-full flex-col bg-background">
      <Seo
        title="Client sign-in | Lone Star Property Tax"
        description="Sign in to review and confirm the properties Lone Star Property Tax protests for you."
      />
      <main id="main" className="mx-auto flex w-full max-w-[26rem] flex-1 flex-col justify-center px-4 py-10">
        <div className="mb-8">
          <ClientBrand to="/" size="lg" />
        </div>
        <Card className="w-full rounded-2xl border-site-line shadow-sm">
          <CardHeader className="space-y-1 p-6 pb-2">
            <CardDescription className="text-xs font-semibold uppercase tracking-[0.18em] text-site-gold-ink">
              Existing client login
            </CardDescription>
            <CardTitle className="font-serif text-2xl font-semibold tracking-tight text-site-navy">
              {step === "email" ? "Sign in" : "Check your email"}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-6 pt-4">
            {verifyingLink ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
                <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden />
                Signing you in…
              </p>
            ) : step === "email" ? (
              <form onSubmit={onRequestCode} className="space-y-4" noValidate>
                <p className="text-sm text-muted-foreground">
                  Enter the email address we have on file. We’ll send you a sign-in link and a 6-digit
                  code. No password needed.
                </p>
                <div className="space-y-2">
                  <Label htmlFor="client-email">Email</Label>
                  <Input
                    id="client-email"
                    type="email"
                    autoComplete="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
                {error && (
                  <p className="text-sm text-destructive" role="alert">
                    {error}
                  </p>
                )}
                <Button type="submit" className="w-full" disabled={loading}>
                  {loading ? (
                    <>
                      <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />
                      Sending…
                    </>
                  ) : (
                    "Email me a sign-in code"
                  )}
                </Button>
              </form>
            ) : (
              <form onSubmit={onVerifyCode} className="space-y-4" noValidate>
                <p className="text-sm text-muted-foreground">
                  {notice} Open the link in the email, or enter the code below. It expires in 15
                  minutes.
                </p>
                <div className="space-y-2">
                  <Label htmlFor="client-code">6-digit code</Label>
                  <Input
                    id="client-code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    placeholder="123456"
                    className="text-center text-lg tracking-[0.4em]"
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    autoFocus
                  />
                </div>
                {error && (
                  <p className="text-sm text-destructive" role="alert">
                    {error}
                  </p>
                )}
                <Button type="submit" className="w-full" disabled={loading}>
                  {loading ? (
                    <>
                      <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />
                      Signing in…
                    </>
                  ) : (
                    "Sign in"
                  )}
                </Button>
                <button
                  type="button"
                  className="w-full text-sm text-muted-foreground hover:text-foreground"
                  onClick={() => {
                    setStep("email");
                    setCode("");
                    setError(null);
                  }}
                >
                  Use a different email
                </button>
                <button
                  type="button"
                  className="w-full text-sm text-muted-foreground hover:text-foreground disabled:opacity-50"
                  disabled={loading}
                  onClick={onResendCode}
                >
                  Didn’t get it? Send a new code
                </button>
              </form>
            )}
          </CardContent>
        </Card>
        <ClientHelpLine className="mt-6 text-center text-sm text-muted-foreground" />
        <Link
          to="/"
          className="mt-3 inline-flex items-center justify-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Back to lsptax.com
        </Link>
      </main>
      <ClientFooter />
    </div>
  );
}
