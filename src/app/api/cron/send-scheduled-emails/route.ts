import { NextRequest, NextResponse } from "next/server";
import { processDueScheduledEmails, sendAdminDigests } from "@/lib/scheduled-emails";

/**
 * The only route in this app (see src/app/api/cron and CRON_SECRET in
 * .env.local.example). Vercel Cron hits this every few minutes (vercel.json)
 * to send whatever the 15 minute "task edited" digest and the 48, 24 and 4
 * hour due date reminders have queued in scheduled_emails, and once a day,
 * per organization, the Admin daily digest.
 *
 * Guarded by a shared secret rather than auth.uid() — a cron job has no
 * signed-in user, and this must still never be callable by anyone who just
 * guesses the URL.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const provided = request.headers.get("authorization");
  if (secret && provided !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Not authorized." }, { status: 401 });
  }

  await processDueScheduledEmails();
  await sendAdminDigests();

  return NextResponse.json({ ok: true });
}
