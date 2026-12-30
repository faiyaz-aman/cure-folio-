"use client";

import { useQueryClient } from "@tanstack/react-query";
import { MessageCircle, Send, Sparkles, X } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { isSupabaseEnvConfigured } from "@/lib/supabase/env";

interface ChatMessage {
  role: "user" | "assistant";
  text: string;
  actionsPerformed?: string[];
}

const QUICK_PROMPTS = [
  "What medicines do I take today?",
  "Summarize my latest lab report",
  "Mark my next dose as taken",
  "Create a 24h doctor share link",
];

export function PatientAssistantWidget() {
  const supabaseReady = isSupabaseEnvConfigured();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: "assistant",
      text: "Hi! I can answer questions about your prescriptions, lab reports, today's schedule, and steps — or perform tasks like marking a dose taken, updating reminder times, or creating a Health Passport share link.",
    },
  ]);

  if (!supabaseReady) return null;

  const sendMessage = async (textToSend: string) => {
    const trimmed = textToSend.trim();
    if (!trimmed || loading) return;

    const history = messages.slice(-10).map((m) => ({
      role: m.role,
      text: m.text,
    }));

    setMessages((prev) => [...prev, { role: "user", text: trimmed }]);
    setInput("");
    setLoading(true);

    try {
      const res = await fetch("/api/patient/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: trimmed, history }),
      });
      const json = (await res.json()) as {
        reply?: string;
        actionsPerformed?: string[];
        error?: string;
      };

      if (!res.ok) {
        setMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            text: json.error ?? "Sorry, I could not process that request.",
          },
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            text: json.reply ?? "Done.",
            actionsPerformed: json.actionsPerformed,
          },
        ]);
        if ((json.actionsPerformed?.length ?? 0) > 0) {
          void queryClient.invalidateQueries({ queryKey: ["patient-overview"] });
          void queryClient.invalidateQueries({ queryKey: ["patient-passport"] });
          void queryClient.invalidateQueries({ queryKey: ["patient-settings"] });
        }
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        { role: "assistant", text: "Network error contacting Carefolio Assistant." },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed bottom-20 right-4 z-50 lg:bottom-6 lg:right-6">
      {open ? (
        <div className="flex h-[460px] w-[340px] sm:w-[380px] flex-col overflow-hidden rounded-[16px] border border-outline bg-surface-card shadow-card-hover">
          <div className="flex items-center justify-between border-b border-outline bg-primary px-4 py-3 text-on-primary">
            <div className="flex items-center gap-2">
              <Sparkles aria-hidden="true" className="h-4 w-4" />
              <span className="text-[14px] font-semibold">Carefolio Assistant</span>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close assistant"
              className="rounded-[6px] p-1 hover:bg-white/15"
            >
              <X aria-hidden="true" className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto p-3">
            {messages.map((m, idx) => (
              <div
                key={idx}
                className={cn(
                  "max-w-[88%] rounded-[12px] px-3 py-2 text-[13px] leading-[19px]",
                  m.role === "user"
                    ? "ml-auto bg-primary text-on-primary"
                    : "bg-surface text-on-surface border border-outline",
                )}
              >
                <p className="whitespace-pre-wrap">{m.text}</p>
                {m.actionsPerformed && m.actionsPerformed.length > 0 && (
                  <p className="mt-1.5 border-t border-outline/60 pt-1 text-[11px] font-medium text-primary">
                    Action: {m.actionsPerformed.join(" · ")}
                  </p>
                )}
              </div>
            ))}
            {loading && (
              <div className="max-w-[75%] rounded-[12px] border border-outline bg-surface px-3 py-2 text-[12px] text-on-surface-muted">
                Thinking…
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5 border-t border-outline bg-surface/60 px-3 py-2">
            {QUICK_PROMPTS.map((qp) => (
              <button
                key={qp}
                type="button"
                disabled={loading}
                onClick={() => void sendMessage(qp)}
                className="rounded-[999px] border border-outline bg-surface-card px-2.5 py-1 text-[11px] font-medium text-on-surface hover:border-primary hover:text-primary"
              >
                {qp}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage(input);
            }}
            className="flex items-center gap-2 border-t border-outline bg-surface-card p-2.5"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about your records or request a task…"
              className="flex-1 rounded-[8px] border border-outline bg-surface px-3 py-1.5 text-[13px] text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              aria-label="Send message"
              className="inline-flex h-8 w-8 items-center justify-center rounded-[8px] bg-primary text-on-primary disabled:opacity-50"
            >
              <Send aria-hidden="true" className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex items-center gap-2 rounded-[999px] bg-primary px-4 py-2.5 text-[13px] font-semibold text-on-primary shadow-card-hover hover:opacity-95"
        >
          <MessageCircle aria-hidden="true" className="h-4 w-4" />
          <span>Ask Carefolio</span>
        </button>
      )}
    </div>
  );
}
