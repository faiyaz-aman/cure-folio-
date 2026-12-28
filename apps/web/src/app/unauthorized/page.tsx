"use client";

import { useRouter } from "next/navigation";
import { Button, StatePanel } from "@/components/ui";

export default function UnauthorizedPage() {
  const router = useRouter();

  return (
    <main className="flex min-h-screen items-center justify-center bg-surface px-4 py-12">
      <div className="w-full max-w-lg">
        <StatePanel
          variant="denied"
          title="Permission denied (403)"
          description="Your role or organization grant does not permit access to this resource. For example, schedulers cannot view prescription scans or medication history, and cross-organization access is blocked by RLS."
          action={
            <div className="flex justify-center gap-2">
              <Button variant="secondary" onClick={() => router.push("/")}>
                Back to home
              </Button>
              <Button variant="primary" onClick={() => router.push("/login")}>
                Sign in
              </Button>
            </div>
          }
        />
      </div>
    </main>
  );
}
