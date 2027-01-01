"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  MessageCircle,
  Unlink,
} from "lucide-react";
import { useState } from "react";
import { Button, Card } from "@/components/ui";

interface WhatsAppStatus {
  connected: boolean;
  phoneNumber: string | null;
  linkedAt: string | null;
  optedOut: boolean;
  configured: boolean;
  businessNumber: string | null;
}

interface LinkCodeResponse {
  code: string;
  expiresAt: string;
  businessNumber: string | null;
  waMeUrl: string | null;
  sendCommand: string;
}

const COMMAND_HINTS = [
  "TODAY — today's doses and status",
  "TAKEN / SNOOZE 10 / SKIP — update a dose",
  "SCHEDULE / MEDS / APPOINTMENTS",
  "SHARES — create or revoke Health Passport links",
  "Send a prescription photo (JPEG or PNG)",
];

function formatLinkedDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function formatExpiry(iso: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      hour: "numeric",
      minute: "2-digit",
      second: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function errorFromResponse(json: unknown, fallback: string): string {
  if (
    json &&
    typeof json === "object" &&
    "error" in json &&
    typeof (json as { error?: unknown }).error === "string"
  ) {
    return (json as { error: string }).error;
  }
  return fallback;
}

export function WhatsAppConnectCard() {
  const queryClient = useQueryClient();
  const [linkCode, setLinkCode] = useState<LinkCodeResponse | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const statusQuery = useQuery({
    queryKey: ["patient-whatsapp"],
    refetchInterval: (query) =>
      query.state.data?.connected ? false : 10_000,
    queryFn: async () => {
      const res = await fetch("/api/patient/whatsapp");
      if (!res.ok) {
        const json = await res.json().catch(() => null);
        throw new Error(errorFromResponse(json, "Failed to load WhatsApp status."));
      }
      return (await res.json()) as WhatsAppStatus;
    },
  });

  const codeMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/patient/whatsapp/link-code", {
        method: "POST",
      });
      const json = (await res.json().catch(() => null)) as
        | LinkCodeResponse
        | { error?: string }
        | null;
      if (!res.ok) {
        throw new Error(errorFromResponse(json, "Could not generate a linking code."));
      }
      return json as LinkCodeResponse;
    },
    onSuccess: (data) => {
      setLinkCode(data);
      setCopied(false);
      setMessage(null);
    },
    onError: (err: Error) => setMessage(err.message),
  });

  const disconnectMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/patient/whatsapp", { method: "DELETE" });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(errorFromResponse(json, "Could not disconnect WhatsApp."));
      }
      return json as { disconnected: boolean };
    },
    onSuccess: () => {
      setLinkCode(null);
      setMessage("WhatsApp disconnected. Future messages from that number will not access your account.");
      void queryClient.invalidateQueries({ queryKey: ["patient-whatsapp"] });
    },
    onError: (err: Error) => setMessage(err.message),
  });

  const status = statusQuery.data;
  const connected = Boolean(status?.connected);

  const handleCopy = async () => {
    if (!linkCode) return;
    try {
      await navigator.clipboard.writeText(linkCode.sendCommand);
      setCopied(true);
      setMessage("Command copied.");
    } catch {
      setMessage("Copy failed — select the code and copy it manually.");
    }
  };

  return (
    <Card className="space-y-4 p-5">
      <div className="flex items-center gap-2">
        <MessageCircle aria-hidden="true" className="h-4 w-4 text-primary" />
        <h2 className="text-[14px] font-semibold text-on-surface">WhatsApp</h2>
      </div>

      <p className="text-[13px] text-on-surface-muted">
        Chat 1:1 with Carefolio on WhatsApp to check today&apos;s medicines,
        mark doses, update reminder times, share your Health Passport, or upload
        a prescription photo. WhatsApp messages are optional and you can
        disconnect at any time.
      </p>

      {statusQuery.isLoading && (
        <p className="text-[13px] text-on-surface-muted">Checking connection status…</p>
      )}

      {statusQuery.isError && (
        <p className="rounded-[8px] border border-outline bg-surface px-3 py-2 text-[12px] text-on-surface">
          {(statusQuery.error as Error).message}
        </p>
      )}

      {status && (
        <div className="rounded-[10px] border border-outline bg-surface p-3 space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            {connected ? (
              <span className="inline-flex items-center gap-1.5 font-semibold text-primary">
                <CheckCircle2 aria-hidden="true" className="h-4 w-4" />
                Connected
              </span>
            ) : (
              <span className="font-semibold text-on-surface">Not connected</span>
            )}
            {connected && status.phoneNumber && (
              <span className="text-on-surface-muted">
                {status.phoneNumber}
              </span>
            )}
          </div>
          {connected && status.linkedAt && (
            <p className="text-[12px] text-on-surface-muted">
              Linked {formatLinkedDate(status.linkedAt)}
              {status.optedOut
                ? " · opted out (send START on WhatsApp to re-enable)"
                : ""}
            </p>
          )}
          {connected && (
            <Button
              variant="secondary"
              disabled={disconnectMutation.isPending}
              onClick={() => disconnectMutation.mutate()}
            >
              <Unlink aria-hidden="true" className="mr-1.5 h-4 w-4" />
              {disconnectMutation.isPending ? "Disconnecting…" : "Disconnect WhatsApp"}
            </Button>
          )}
        </div>
      )}

      {!connected && status && (
        <div className="space-y-3">
          {!status.configured && (
            <p className="rounded-[8px] border border-outline bg-surface px-3 py-2 text-[12px] text-on-surface-muted">
              WhatsApp sending is not configured on this server yet. You can
              still generate a code, but replies require the server credentials.
            </p>
          )}
          <ol className="list-decimal space-y-1 pl-5 text-[13px] text-on-surface-muted">
            <li>Generate a 6-digit linking code below (valid for 10 minutes, single use).</li>
            <li>
              Open WhatsApp on your phone and message the Carefolio business
              number{status.businessNumber ? ` (${status.businessNumber})` : ""}:
              <code className="ml-1 rounded bg-surface px-1.5 py-0.5 text-[12px] text-on-surface">
                START 123456
              </code>
            </li>
            <li>Keep this page open — connection status updates automatically.</li>
          </ol>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              disabled={codeMutation.isPending}
              onClick={() => codeMutation.mutate()}
            >
              {codeMutation.isPending
                ? "Generating…"
                : linkCode
                  ? "Generate new code"
                  : "Generate linking code"}
            </Button>
            {status.businessNumber && (
              <span className="text-[12px] text-on-surface-muted">
                Business number: {status.businessNumber}
              </span>
            )}
          </div>

          {linkCode && (
            <div className="rounded-[10px] border border-outline bg-surface p-3 space-y-2">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-mono text-[22px] font-semibold tracking-widest text-on-surface">
                  {linkCode.code}
                </span>
                <Button variant="secondary" onClick={() => void handleCopy()}>
                  {copied ? "Copied" : "Copy START command"}
                </Button>
                {linkCode.waMeUrl && (
                  <a
                    href={linkCode.waMeUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-[8px] border border-outline px-3 py-2 text-[13px] font-medium text-on-surface hover:bg-surface-card"
                  >
                    <ExternalLink aria-hidden="true" className="h-4 w-4" />
                    Open WhatsApp with code
                  </a>
                )}
              </div>
              <p className="inline-flex items-center gap-1.5 text-[12px] text-on-surface-muted">
                <Clock aria-hidden="true" className="h-3.5 w-3.5" />
                Send <code className="rounded bg-surface-card px-1 py-0.5">{linkCode.sendCommand}</code>{" "}
                before {formatExpiry(linkCode.expiresAt)}. Code expires in 10 minutes and works once.
              </p>
            </div>
          )}
        </div>
      )}

      {message && (
        <p className="rounded-[8px] border border-outline bg-surface px-3 py-2 text-[12px] leading-5 text-on-surface">
          {message}
        </p>
      )}

      <div className="border-t border-outline pt-3">
        <p className="text-[12px] font-semibold text-on-surface">Commands you can send</p>
        <ul className="mt-1.5 space-y-1 text-[12px] text-on-surface-muted">
          {COMMAND_HINTS.map((hint) => (
            <li key={hint}>• {hint}</li>
          ))}
        </ul>
        <p className="mt-2 text-[11px] text-on-surface-muted">
          Reply STOP to opt out of WhatsApp messages. Carefolio does not send
          paid or promotional WhatsApp templates; the bot replies only to
          messages you send. Never use WhatsApp for medical emergencies.
        </p>
      </div>
    </Card>
  );
}
