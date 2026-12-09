import {
  getAuthenticatedSupabase,
  isSupabaseServerConfigured,
  supabaseErrorResponse,
} from "../../../lib/supabase-server";
import {
  discoverRadar,
  getAppUrl,
  radarFromRow,
  runDigestForUser,
  toClientNotification,
} from "../../../lib/digest";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// TMDB lookups plus a Resend send (which can retry) can outlast a short default limit.
export const maxDuration = 60;

export async function POST(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "The radar check request must contain valid JSON." }, { status: 400 });
  }
  let client = null;
  let userId = null;
  let user = null;
  let radars;
  let allRadars = [];

  if (isSupabaseServerConfigured()) {
    try {
      ({ client, userId, user } = await getAuthenticatedSupabase(request));
      const { data, error } = await client
        .from("radars")
        .select("*")
        .eq("user_id", userId);
      if (error) throw error;
      allRadars = (data || []).map(radarFromRow);
      radars = allRadars.filter((radar) => radar.isActive);
    } catch (error) {
      console.error("Could not load radars for radar check:", error);
      return supabaseErrorResponse(error);
    }
  } else {
    radars = Array.isArray(body.radars)
      ? body.radars.filter((radar) => radar?.isActive !== false)
      : [];
  }

  try {
    // Local mode (Supabase not configured): just look up matches. Nothing is stored or emailed.
    if (!client) {
      const matches = await Promise.all(radars.map(async (radar) => ({
        radar,
        results: await discoverRadar(request.url, radar),
      })));
      return Response.json({
        mode: "local",
        matches,
        newNotifications: [],
        queuedCount: 0,
        digest: [],
        email: { status: "skipped", reason: "supabase_not_configured" },
      });
    }

    // The recipient is taken from the verified Supabase user, not from body.email, so a
    // caller can't make the server email an arbitrary address.
    const outcome = await runDigestForUser({
      client,
      userId,
      user,
      radars,
      discover: (radar) => discoverRadar(request.url, radar),
      appUrl: getAppUrl(request),
    });

    const radarById = new Map(allRadars.map((radar) => [radar.id, radar]));
    return Response.json({
      mode: "supabase",
      matches: outcome.matches,
      newNotifications: outcome.insertedRows.map((row) =>
        toClientNotification(row, radarById.get(row.radar_id)),
      ),
      queuedCount: outcome.insertedRows.length,
      digest: outcome.delivery.digest,
      // sent | skipped (guest_mode, email_not_confirmed, resend_not_configured) | failed | none
      email: outcome.delivery.email,
      discoverErrors: outcome.discoverErrors,
      processedAt: outcome.delivery.processedAt,
    });
  } catch (error) {
    console.error("Radar check failed:", error);
    return Response.json(
      { error: error instanceof Error ? error.message : "Unable to run the radar check." },
      { status: 502 },
    );
  }
}