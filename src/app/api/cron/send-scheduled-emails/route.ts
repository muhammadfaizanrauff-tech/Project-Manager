import { NextRequest, NextResponse } from "next/server";
import { processDueScheduledEmails, sendAdminDigests } from "@/lib/scheduled-emails";

/**
 * The only route in this app (see src/app/api/cron and CRON_SECRET in
 * .env.example). The Vercel account this runs on is on the Hobby plan, which
 * only allows a cron job to run once a day, far too slow for a 15 minute
 * edit digest or an hours-out due reminder — so this is triggered by a free
 * outside scheduler (cron-job.org or similar) hitting it every few minutes
 * instead of Vercel's own Cron Jobs feature. It sends whatever the 15 minute
 * "task edited" digest and the 48, 24 and 4 hour due date reminders have
 * queued in scheduled_emails, and once a day, per organization, the Admin
 * daily digest.
 *
 * Guarded by a shared secret rather than auth.uid() — the outside scheduler
 * has no signed-in user, and this must still never be callable by anyone who
 * just guesses the URL. The scheduler sends it as an Authorization header,
 * "Bearer <CRON_SECRET>".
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
