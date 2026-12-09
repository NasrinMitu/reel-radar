import { isEmailConfigured, sendDigestEmail } from "./email.js";

// Shared by POST /api/radar-check (one signed-in user) and GET /api/cron (everyone).

const PENDING_LIMIT = 200;
const MARK_CHUNK_SIZE = 100;

export function radarFromRow(row) {
  return {
    id: row.id,
    name: row.name,
    format: row.format,
    genres: row.genres || [],
    excludedGenres: row.excluded_genres || [],
    tags: row.tags || [],
    alerts: row.alerts || [],
    color: row.color,
    minRating: Number(row.min_rating),
    isActive: row.is_active,
  };
}

export function notificationFromMatch(radar, item, userId) {
  return {
    user_id: userId,
    radar_id: radar.id,
    tmdb_id: String(item.id),
    media_type: item.media_type,
    title: item.title || item.name,
    release_date: item.release_date || item.first_air_date || null,
    rating: Number(item.vote_average) || 0,
    poster_url: item.posterUrl || (item.poster_path
      ? `https://image.tmdb.org/t/p/w500${item.poster_path}`
      : null),
    overview: item.overview || "",
    is_read: false,
    emailed_at: null,
  };
}

export function toClientNotification(row, radar) {
  return {
    dbId: row.id,
    radarId: row.radar_id,
    radar: radar?.name || row.radar_id,
    tmdbId: row.tmdb_id,
    mediaType: row.media_type,
    title: row.title,
    releaseDate: row.release_date || "",
    rating: Number(row.rating) || 0,
    posterUrl: row.poster_url || "",
    poster: row.poster_url || "",
    overview: row.overview || "",
    read: Boolean(row.is_read),
    createdAt: row.created_at,
  };
}

export function getAppUrl(request) {
  return process.env.NEXT_PUBLIC_SITE_URL || new URL(request.url).origin;
}

export async function discoverRadar(baseUrl, radar) {
  const query = new URLSearchParams({
    format: radar.format,
    genres: radar.genres.join(","),
    withoutGenres: radar.excludedGenres.join(","),
    tags: radar.tags.join(","),
    minRating: String(radar.minRating),
  });
  const url = new URL(`/api/discover?${query}`, baseUrl);
  const response = await fetch(url, { cache: "no-store" });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || `Could not discover matches for ${radar.name}.`);
  }
  return data.results || [];
}

// Radars with the same definition (every user starts with the same defaults) share one
// TMDB lookup per cron run.
export function createDiscoverCache(baseUrl) {
  const cache = new Map();
  const numeric = (a, b) => a - b;
  return (radar) => {
    const key = JSON.stringify([
      radar.format,
      [...radar.genres].sort(numeric),
      [...radar.excludedGenres].sort(numeric),
      [...radar.tags],
      Number(radar.minRating),
    ]);
    if (!cache.has(key)) cache.set(key, discoverRadar(baseUrl, radar));
    return cache.get(key);
  };
}

// Only a signed-in, non-anonymous user with a confirmed address ever gets email. The
// address comes from the verified Supabase user, never from the request body.
export function getDigestRecipient(user) {
  if (!user || user.is_anonymous) return { email: null, reason: "guest_mode" };
  if (!user.email) return { email: null, reason: "no_email" };
  if (!user.email_confirmed_at) return { email: null, reason: "email_not_confirmed" };
  return { email: user.email, reason: null };
}

export function buildDigest(pendingRows, radarById) {
  const groups = new Map();
  for (const row of pendingRows || []) {
    const radar = radarById.get(row.radar_id);
    if (!radar) continue;
    const group = groups.get(row.radar_id) || {
      radarId: row.radar_id,
      radar: radar.name,
      color: radar.color,
      matches: [],
    };
    group.matches.push(toClientNotification(row, radar));
    groups.set(row.radar_id, group);
  }
  return [...groups.values()];
}

function chunk(items, size) {
  const chunks = [];
  for (let index = 0; index < items.length; index += size) chunks.push(items.slice(index, index + size));
  return chunks;
}

// Sends one digest and ONLY THEN stamps emailed_at. Never throws; the outcome is
// reported in `email.status`: "sent", "skipped", "failed" or "none".
// A failed or skipped send leaves the rows pending, so the next run retries them.
export async function deliverDigest({ client, userId, recipient, pendingRows, radarById, appUrl, processedAt = new Date().toISOString() }) {
  const digest = buildDigest(pendingRows, radarById);
  const pendingIds = digest.flatMap((group) => group.matches.map((match) => match.dbId));
  const base = { digest, processedAt };

  if (!digest.length) return { ...base, email: { status: "none", reason: "no_pending_matches" } };
  if (!recipient?.email) {
    return { ...base, email: { status: "skipped", reason: recipient?.reason || "no_recipient", pending: pendingIds.length } };
  }
  if (!isEmailConfigured()) {
    return { ...base, email: { status: "skipped", reason: "resend_not_configured", pending: pendingIds.length } };
  }

  let sent;
  try {
    sent = await sendDigestEmail({
      to: recipient.email,
      groups: digest,
      appUrl,
      idempotencyScope: userId,
    });
  } catch (error) {
    console.error("Digest email failed:", error);
    return {
      ...base,
      email: {
        status: "failed",
        error: error instanceof Error ? error.message : "Could not send the digest email.",
        pending: pendingIds.length,
      },
    };
  }

  // Resend has confirmed the email; now mark the rows as emailed.
  try {
    for (const ids of chunk(pendingIds, MARK_CHUNK_SIZE)) {
      const { error } = await client
        .from("notifications")
        .update({ emailed_at: processedAt })
        .eq("user_id", userId)
        .is("emailed_at", null)
        .in("id", ids);
      if (error) throw error;
    }
  } catch (error) {
    // The email went out but the rows weren't stamped. The next run rebuilds the same
    // digest, and Resend's idempotency key stops it from being delivered twice.
    console.error("Digest email sent but rows could not be marked as emailed:", error);
    return {
      ...base,
      email: {
        status: "sent",
        id: sent.id,
        sentCount: pendingIds.length,
        markFailed: true,
        error: error instanceof Error ? error.message : "Could not mark notifications as emailed.",
      },
    };
  }

  return { ...base, email: { status: "sent", id: sent.id, sentCount: pendingIds.length } };
}

// One user's full cycle: look up TMDB matches, store the new ones, then email everything
// still unsent. `radars` must be that user's active radars. `client` is either the user's
// own RLS-scoped client (radar-check) or the service-role client (cron).
export async function runDigestForUser({ client, userId, user, radars, discover, appUrl }) {
  const settled = await Promise.allSettled(
    radars.map(async (radar) => ({ radar, results: await discover(radar) })),
  );
  const matches = [];
  const discoverErrors = [];
  settled.forEach((outcome, index) => {
    if (outcome.status === "fulfilled") {
      matches.push(outcome.value);
    } else {
      discoverErrors.push({
        radarId: radars[index].id,
        error: outcome.reason instanceof Error ? outcome.reason.message : "Discovery failed.",
      });
    }
  });
  if (radars.length && !matches.length) throw new Error(discoverErrors[0].error);

  const rows = matches.flatMap(({ radar, results }) =>
    results.map((item) => notificationFromMatch(radar, item, userId)),
  );
  let insertedRows = [];
  if (rows.length) {
    const { data, error } = await client
      .from("notifications")
      .upsert(rows, {
        onConflict: "user_id,radar_id,media_type,tmdb_id",
        ignoreDuplicates: true,
      })
      .select("*");
    if (error) throw error;
    insertedRows = data || [];
  }

  const { data: pendingRows, error: pendingError } = await client
    .from("notifications")
    .select("*")
    .eq("user_id", userId)
    .is("emailed_at", null)
    .order("created_at", { ascending: false })
    .limit(PENDING_LIMIT);
  if (pendingError) throw pendingError;

  const delivery = await deliverDigest({
    client,
    userId,
    recipient: getDigestRecipient(user),
    pendingRows,
    radarById: new Map(radars.map((radar) => [radar.id, radar])),
    appUrl,
  });

  return { matches, discoverErrors, insertedRows, delivery };
}
