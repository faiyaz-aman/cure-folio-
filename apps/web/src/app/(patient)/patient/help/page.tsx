"use client";

import { Card } from "@/components/ui";

export default function PatientHelpPage() {
  return (
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="space-y-1">
          <h1 className="text-[20px] font-semibold leading-[28px] text-on-surface">
            Help &amp; scanning guidance
          </h1>
          <p className="text-[14px] text-on-surface-muted">
            Practical tips for readable prescription photos and understanding review states.
          </p>
        </div>

        <Card className="divide-y divide-outline">
          <div className="p-5 space-y-1">
            <h2 className="text-[14px] font-semibold text-on-surface">
              Taking a clear prescription photo
            </h2>
            <p className="text-[13px] leading-[19px] text-on-surface-muted">
              Place printed or handwritten sheets flat on a well-lit surface without harsh shadows. JPEG and PNG files up to 10 MB are supported; EXIF metadata is stripped server-side.
            </p>
          </div>
          <div className="p-5 space-y-1">
            <h2 className="text-[14px] font-semibold text-on-surface">
              Why are fields left blank or highlighted in amber?
            </h2>
            <p className="text-[13px] leading-[19px] text-on-surface-muted">
              Carefolio never guesses or silently corrects uncertain clinical text. Strength and prescribed dose are kept separate, and ambiguous or missing directions remain flagged for human review.
            </p>
          </div>
          <div className="p-5 space-y-1">
            <h2 className="text-[14px] font-semibold text-on-surface">
              Who can activate medication reminders?
            </h2>
            <p className="text-[13px] leading-[19px] text-on-surface-muted">
              Only an authorized clinical reviewer can mark a scanned medication clinician-verified and activate reminders. As-needed (PRN) instructions are never converted into fixed dose times.
            </p>
          </div>
          <div className="p-5 space-y-1">
            <h2 className="text-[14px] font-semibold text-on-surface">
              WhatsApp connection &amp; privacy
            </h2>
            <p className="text-[13px] leading-[19px] text-on-surface-muted">
              WhatsApp is optional. Linking requires a single-use 6-digit code generated while signed in (Settings → WhatsApp) and sent from your own number as <code>START &lt;code&gt;</code>. You consent to Carefolio processing the messages and images you send so it can reply, update your records, and create reminders. Message text, media references, and outbound payloads are pruned after the configured retention window (30–90 days, default 60). Reply <code>STOP</code> to opt out immediately, or disconnect in Settings to revoke access; only <code>START</code> re-enables messages. Each reply is generated in response to your message inside the WhatsApp 24-hour service window, and Carefolio never sends paid promotional templates. Do not use WhatsApp for emergencies.
            </p>
          </div>
        </Card>
      </div>
  );
}
