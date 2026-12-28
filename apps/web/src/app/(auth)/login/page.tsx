"use client";

import { Lock, UserPlus } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { z } from "zod";
import { BrandMark } from "@/components/layout/BrandMark";
import {
  AlertBanner,
  Button,
  Card,
  StatusBadge,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { isSupabaseEnvConfigured } from "@/lib/supabase/env";

const signInSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
  password: z.string().min(8, "Password must be at least 8 characters."),
});

const signUpSchema = z.object({
  fullName: z.string().trim().min(2, "Enter your full name."),
  email: z.string().trim().email("Enter a valid email address."),
  password: z.string().min(8, "Password must be at least 8 characters."),
  timezone: z.string().min(1),
  orgId: z.string().uuid(),
});

const DEMO_CLINICS = [
  { id: "11111111-1111-4111-8111-111111111111", name: "Linden Community Clinic" },
  { id: "22222222-2222-4222-8222-222222222222", name: "Harborview Health Group" },
];

const TIMEZONES = [
  "America/Los_Angeles",
  "America/New_York",
  "America/Chicago",
  "Europe/London",
  "Asia/Kolkata",
  "UTC",
];

export default function LoginPage() {
  const router = useRouter();
  const supabaseReady = isSupabaseEnvConfigured();

  const [tab, setTab] = useState<"signin" | "signup">("signin");

  // Sign-in state
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  // Sign-up state
  const [fullName, setFullName] = useState("");
  const [suEmail, setSuEmail] = useState("");
  const [suPassword, setSuPassword] = useState("");
  const [timezone, setTimezone] = useState("America/Los_Angeles");
  const [orgId, setOrgId] = useState(DEMO_CLINICS[0]!.id);

  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMessage(null);

    const parsed = signInSchema.safeParse({ email, password });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check your sign-in details.");
      return;
    }

    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setError(
        "Supabase env vars are not configured yet. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.",
      );
      return;
    }

    setSubmitting(true);
    try {
      const { data, error: signInErr } = await supabase.auth.signInWithPassword({
        email: parsed.data.email,
        password: parsed.data.password,
      });

      if (signInErr || !data.user) {
        setError(signInErr?.message ?? "Invalid email or password.");
        return;
      }

      setStatusMessage("Signed in — redirecting…");

      const { data: memberships, error: memErr } = await supabase
        .from("org_memberships")
        .select("role")
        .eq("user_id", data.user.id)
        .eq("active", true)
        .limit(1);

      if (!memErr && memberships && memberships.length > 0) {
        const role = memberships[0]?.role;
        router.push((role === "scheduler" ? "/staff/schedule" : "/staff") as Route);
      } else {
        router.push("/patient" as Route);
      }
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? `Sign-in failed: ${err.message}`
          : "Unexpected error during sign-in.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMessage(null);

    const parsed = signUpSchema.safeParse({
      fullName,
      email: suEmail,
      password: suPassword,
      timezone,
      orgId,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check your registration details.");
      return;
    }

    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setError(
        "Supabase env vars are not configured yet. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.",
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? "Could not create account.");
        return;
      }

      setStatusMessage("Account created — signing you in…");
      const { error: signInErr } = await supabase.auth.signInWithPassword({
        email: parsed.data.email,
        password: parsed.data.password,
      });

      if (signInErr) {
        setStatusMessage("Account created! Switch to Sign in to continue.");
        setTab("signin");
        setEmail(parsed.data.email);
        return;
      }

      router.push("/patient" as Route);
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? `Registration failed: ${err.message}`
          : "Unexpected error during registration.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-surface px-4 py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="flex flex-col items-center gap-2 text-center">
          <BrandMark />
          <p className="text-[14px] text-on-surface-muted">
            Sign in or create a patient account (synthetic demo MVP)
          </p>
        </div>

        <Card className="p-6 space-y-5">
          <div className="flex items-center justify-between border-b border-outline pb-3">
            <h1 className="text-[16px] font-semibold text-on-surface">
              {tab === "signin" ? "Sign in" : "Create patient account"}
            </h1>
            <StatusBadge
              tone={supabaseReady ? "verified" : "neutral"}
              label={supabaseReady ? "Supabase Auth" : "Env not configured"}
            />
          </div>

          <Tabs
            value={tab}
            onValueChange={(v) => {
              setTab(v as "signin" | "signup");
              setError(null);
              setStatusMessage(null);
            }}
          >
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="signin">Sign in</TabsTrigger>
              <TabsTrigger value="signup">Sign up</TabsTrigger>
            </TabsList>

            <TabsContent value="signin">
              <form onSubmit={handleSignIn} noValidate className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="si-email" className="block text-[13px] font-medium text-on-surface">
                    Email
                  </label>
                  <input
                    id="si-email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      setError(null);
                    }}
                    placeholder="alex.rivera@demo.invalid"
                    className="w-full rounded-[8px] border border-outline bg-surface-card px-3 py-2 text-[14px] text-on-surface placeholder:text-on-surface-muted"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="si-password" className="block text-[13px] font-medium text-on-surface">
                    Password
                  </label>
                  <input
                    id="si-password"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setError(null);
                    }}
                    placeholder="••••••••"
                    className="w-full rounded-[8px] border border-outline bg-surface-card px-3 py-2 text-[14px] text-on-surface placeholder:text-on-surface-muted"
                  />
                </div>

                {error && <AlertBanner tone="warning" title="Sign-in status" description={error} />}
                {statusMessage && <AlertBanner tone="info" title="Success" description={statusMessage} />}

                <Button type="submit" variant="primary" className="w-full" disabled={submitting}>
                  <Lock aria-hidden="true" className="h-4 w-4" />
                  <span>{submitting ? "Signing in…" : "Sign in"}</span>
                </Button>
              </form>
            </TabsContent>

            <TabsContent value="signup">
              <form onSubmit={handleSignUp} noValidate className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="su-name" className="block text-[13px] font-medium text-on-surface">
                    Full name
                  </label>
                  <input
                    id="su-name"
                    type="text"
                    autoComplete="name"
                    value={fullName}
                    onChange={(e) => {
                      setFullName(e.target.value);
                      setError(null);
                    }}
                    placeholder="Alex Rivera"
                    className="w-full rounded-[8px] border border-outline bg-surface-card px-3 py-2 text-[14px] text-on-surface placeholder:text-on-surface-muted"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="su-email" className="block text-[13px] font-medium text-on-surface">
                    Email
                  </label>
                  <input
                    id="su-email"
                    type="email"
                    autoComplete="email"
                    value={suEmail}
                    onChange={(e) => {
                      setSuEmail(e.target.value);
                      setError(null);
                    }}
                    placeholder="name@demo.invalid"
                    className="w-full rounded-[8px] border border-outline bg-surface-card px-3 py-2 text-[14px] text-on-surface placeholder:text-on-surface-muted"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="su-password" className="block text-[13px] font-medium text-on-surface">
                    Password (min 8 characters)
                  </label>
                  <input
                    id="su-password"
                    type="password"
                    autoComplete="new-password"
                    value={suPassword}
                    onChange={(e) => {
                      setSuPassword(e.target.value);
                      setError(null);
                    }}
                    placeholder="••••••••"
                    className="w-full rounded-[8px] border border-outline bg-surface-card px-3 py-2 text-[14px] text-on-surface placeholder:text-on-surface-muted"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label htmlFor="su-clinic" className="block text-[13px] font-medium text-on-surface">
                      Clinic
                    </label>
                    <select
                      id="su-clinic"
                      value={orgId}
                      onChange={(e) => setOrgId(e.target.value)}
                      className="w-full rounded-[8px] border border-outline bg-surface-card px-2.5 py-2 text-[13px] text-on-surface"
                    >
                      {DEMO_CLINICS.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="su-tz" className="block text-[13px] font-medium text-on-surface">
                      Time zone
                    </label>
                    <select
                      id="su-tz"
                      value={timezone}
                      onChange={(e) => setTimezone(e.target.value)}
                      className="w-full rounded-[8px] border border-outline bg-surface-card px-2.5 py-2 text-[13px] text-on-surface"
                    >
                      {TIMEZONES.map((tz) => (
                        <option key={tz} value={tz}>
                          {tz}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {error && <AlertBanner tone="warning" title="Registration status" description={error} />}
                {statusMessage && <AlertBanner tone="info" title="Success" description={statusMessage} />}

                <Button type="submit" variant="primary" className="w-full" disabled={submitting}>
                  <UserPlus aria-hidden="true" className="h-4 w-4" />
                  <span>{submitting ? "Creating account…" : "Create patient account"}</span>
                </Button>

                <p className="text-[11px] leading-4 text-on-surface-muted">
                  Self-signup creates a patient account only. Staff roles (clinician, scheduler, org_admin) are provisioned by an organization admin.
                </p>
              </form>
            </TabsContent>
          </Tabs>

          {!supabaseReady && (
            <div className="space-y-2 border-t border-outline pt-4">
              <p className="text-[12px] font-medium text-on-surface-muted">
                UI preview shortcuts (no session created):
              </p>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => router.push("/patient" as Route)}
                >
                  Patient portal
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => router.push("/staff" as Route)}
                >
                  Staff portal
                </Button>
              </div>
            </div>
          )}
        </Card>

        <p className="text-center text-[12px] text-on-surface-muted">
          Synthetic English demo data only · No clinical validation or regulatory compliance claimed.
        </p>
      </div>
    </main>
  );
}
