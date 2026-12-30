import { NextResponse } from "next/server";
import {
  dispatchDueReminders,
  expandActiveReminderSchedules,
} from "@/lib/reminders/dispatcher";

function isAuthorizedCron(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;

  const authHeader = request.headers.get("authorization");
  if (authHeader === `Bearer ${secret}`) return true;

  const customHeader = request.headers.get("x-cron-secret");
  return customHeader === secret;
}

async function handleCron(request: Request) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Rolling top-up keeps the 7-day reminder horizon populated, then dispatch due rows.
  const expansion = await expandActiveReminderSchedules(7);
  const result = await dispatchDueReminders();
  return NextResponse.json({ ok: true, expansion, ...result });
}

export async function GET(request: Request) {
  return handleCron(request);
}

export async function POST(request: Request) {
  return handleCron(request);
}
