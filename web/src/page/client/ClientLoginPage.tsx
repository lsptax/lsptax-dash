import Logo from "@/assets/logo.png";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { NavLink, useNavigate, useSearchParams } from "react-router-dom";
import { LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useQueryClient } from "@tanstack/react-query";
import {
  CLIENT_PORTAL_QUERY_KEY,
  requestClientLoginCode,
  verifyClientLogin,
} from "@/api/clientPortal";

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
    <div className="relative flex min-h-screen w-full items-center justify-center bg-background px-4 py-10">
      <div className="absolute top-4 right-4 z-10">
        <ThemeToggle />
      </div>
      <main id="main" className="w-full max-w-[24rem]">
        <NavLink to="/" className="mb-8 inline-block">
          <img className="h-14 w-auto" src={Logo} alt="Lone Star Property Tax logo" />
        </NavLink>
        <Card className="w-full border-border shadow-none">
          <CardHeader className="space-y-1 p-6 pb-2">
            <CardDescription>Client portal</CardDescription>
            <CardTitle className="text-xl font-semibold tracking-tight">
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
                    maxLength={6}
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
              </form>
            )}
          </CardContent>
        </Card>
        <p className="mt-6 text-center text-xs text-muted-foreground">
          Lone Star Property Tax staff? <NavLink to="/login" className="underline">Staff sign-in</NavLink>
        </p>
      </main>
    </div>
  );
}
