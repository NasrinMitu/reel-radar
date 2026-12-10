import { timingSafeEqual } from "node:crypto";
import {
  createAdminSupabase,
  isSupabaseAdminConfigured,
} from "../../../lib/supabase-server";
import {
  createDiscoverCache,
  getAppUrl,
  getDigestRecipient,
  radarFromRow,
  runDigestForUser,
} from "../../../lib/digest";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const USERS_PER_PAGE = 200;
const MAX_USER_PAGES = 500;
const USER_CONCURRENCY = 3;
// Stop starting new users well before maxDuration, leaving room for a user already in
// flight (a Resend send can retry for ~45s in the worst case). Whoever is left keeps
// their pending matches and is picked up by the next run.
const TIME_BUDGET_MS = 25_000;

function isAuthorized(request) {
  const expected = Buffer.from(`Bearer ${process.env.CRON_SECRET}`);
  const provided = Buffer.from(request.headers.get("authorization") || "");
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

// Every signed-in (non-anonymous) user with a confirmed email address.
async function listDigestUsers(admin) {
  const users = [];
  let page = 1;
  for (let pages = 0; page && pages < MAX_USER_PAGES; pages += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: USERS_PER_PAGE });
    if (error) throw error;
    for (const user of data.users) {
      if (getDigestRecipient(user).email) users.push(user);
    }
    page = data.users.length ? data.nextPage || null : null;
  }
  return users;
}

async function mapWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  async function run() {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await worker(items[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

async function processUser({ admin, user, discover, appUrl }) {
  const { data, error } = await admin
    .from("radars")
    .select("*")
    .eq("user_id", user.id)
    .eq("is_active", true);
  if (error) throw error;

  const radars = (data || []).map(radarFromRow);
  if (!radars.length) return { userId: user.id, status: "no_active_radars" };

  const outcome = await runDigestForUser({
    client: admin,
    userId: user.id,
    user,
    radars,
    discover,
    appUrl,
  });
  const { email } = outcome.delivery;
  return {
    userId: user.id,
    status: "processed",
    newMatches: outcome.insertedRows.length,
    email: email.status,
    ...(email.reason ? { emailReason: email.reason } : {}),
    ...(email.error ? { emailError: email.error } : {}),
    ...(email.markFailed ? { markFailed: true } : {}),
    ...(outcome.discoverErrors.length ? { discoverErrors: outcome.discoverErrors.length } : {}),
  };
}

export async function GET(request) {
  if (!process.env.CRON_SECRET) {
    return Response.json({ error: "CRON_SECRET is not set on the server." }, { status: 500 });
  }
  if (!isAuthorized(request)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isSupabaseAdminConfigured()) {
    return Response.json(
      { error: "NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set." },
      { status: 500 },
    );
  }

  const startedAt = Date.now();
  const discover = createDiscoverCache(new URL(request.url).origin);
  const appUrl = getAppUrl(request);

  try {
    const admin = createAdminSupabase();
    const users = await listDigestUsers(admin);

    const results = await mapWithConcurrency(users, USER_CONCURRENCY, async (user) => {
      if (Date.now() - startedAt > TIME_BUDGET_MS) {
        return { userId: user.id, status: "deferred" };
      }
      try {
        return await processUser({ admin, user, discover, appUrl });
      } catch (error) {
        // One user's failure must never stop the rest of the batch.
        console.error(`Cron digest failed for user ${user.id}:`, error);
        return {
          userId: user.id,
          status: "error",
          error: error instanceof Error ? error.message : "Unknown error",
        };
      }
    });

    const count = (predicate) => results.filter(predicate).length;
    return Response.json({
      ok: true,
      usersChecked: users.length,
      processed: count((result) => result.status === "processed"),
      noActiveRadars: count((result) => result.status === "no_active_radars"),
      deferred: count((result) => result.status === "deferred"),
      errors: count((result) => result.status === "error"),
      newMatches: results.reduce((sum, result) => sum + (result.newMatches || 0), 0),
      emailsSent: count((result) => result.email === "sent"),
      emailsFailed: count((result) => result.email === "failed"),
      emailsSkipped: count((result) => result.email === "skipped"),
      durationMs: Date.now() - startedAt,
      results,
    });
  } catch (error) {
    console.error("Cron run failed:", error);
    return Response.json(
      { ok: false, error: error instanceof Error ? error.message : "Cron run failed." },
      { status: 500 },
    );
  }
}