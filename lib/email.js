import { createHash } from "node:crypto";

// Sends mail through Resend's REST API with fetch, so no extra npm package is needed.
const RESEND_ENDPOINT = "https://api.resend.com/emails";
const MAX_ATTEMPTS = 3;
const MAX_PER_RADAR = 8;
const MAX_TOTAL = 40;
const MAX_OVERVIEW_LENGTH = 180;

const COLORS = {
  page: "#0b0d12",
  card: "#141821",
  border: "#242b3a",
  text: "#f2f4f8",
  muted: "#9aa3b2",
  accent: "#e5aa80",
  buttonText: "#1a1308",
};

export function isEmailConfigured() {
  return Boolean(process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL);
}

/* ---------- Small formatting helpers ---------- */

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function oneLine(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function truncate(value, max) {
  const text = oneLine(value);
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

function plural(count, one, many) {
  return count === 1 ? one : many;
}

function mediaLabel(mediaType) {
  if (mediaType === "tv") return "TV Series";
  if (mediaType === "movie") return "Movie";
  return "Movie / TV";
}

function formatReleaseDate(value) {
  if (!value) return "Release date TBA";
  const parsed = new Date(`${value}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return "Release date TBA";
  return parsed.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function formatRating(value) {
  const rating = Number(value);
  return Number.isFinite(rating) && rating > 0 ? rating.toFixed(1) : null;
}

function matchMeta(match) {
  return [
    mediaLabel(match.mediaType),
    formatReleaseDate(match.releaseDate),
    formatRating(match.rating) ? `★ ${formatRating(match.rating)}` : null,
  ].filter(Boolean).join(" · ");
}

// TMDB posters are stored at w500; a w185 thumbnail keeps the email light.
function thumbnailUrl(url) {
  if (typeof url !== "string" || !url.startsWith("https://")) return null;
  return url.replace("/t/p/w500/", "/t/p/w185/");
}

function safeColor(value) {
  return /^#[0-9a-f]{3,8}$/i.test(value || "") ? value : COLORS.accent;
}

function safeHttpUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/* ---------- Template ---------- */

// Keeps emails (and Gmail's 102KB clipping limit) in check: best-rated first,
// capped per radar and overall. The rest are summarised as "+N more".
function selectForEmail(groups) {
  let remaining = MAX_TOTAL;
  return groups
    .map((group) => {
      const ranked = [...group.matches].sort((a, b) => (Number(b.rating) || 0) - (Number(a.rating) || 0));
      const shown = ranked.slice(0, Math.min(MAX_PER_RADAR, Math.max(remaining, 0)));
      remaining -= shown.length;
      return { ...group, shown, hidden: ranked.length - shown.length };
    })
    .filter((group) => group.shown.length || group.hidden);
}

function matchCardHtml(match) {
  const poster = thumbnailUrl(match.posterUrl);
  const overview = truncate(match.overview, MAX_OVERVIEW_LENGTH);
  return `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;background:${COLORS.card};border:1px solid ${COLORS.border};border-radius:14px;margin:0 0 12px 0;">
  <tr>${poster ? `
    <td width="84" valign="top" style="padding:12px 0 12px 12px;">
      <img src="${escapeHtml(poster)}" width="72" alt="" style="display:block;width:72px;height:auto;border:0;border-radius:8px;background:${COLORS.border};">
    </td>` : ""}
    <td valign="top" style="padding:12px 14px;">
      <div style="font-size:16px;font-weight:700;line-height:1.3;color:${COLORS.text};">${escapeHtml(match.title)}</div>
      <div style="font-size:12px;line-height:1.5;color:${COLORS.accent};margin-top:4px;">${escapeHtml(matchMeta(match))}</div>${overview ? `
      <div style="font-size:13px;line-height:1.55;color:${COLORS.muted};margin-top:8px;">${escapeHtml(overview)}</div>` : ""}
    </td>
  </tr>
</table>`;
}

function sectionHtml(group) {
  return `
<tr>
  <td style="padding:28px 0 12px 0;">
    <table role="presentation" cellpadding="0" cellspacing="0">
      <tr>
        <td width="10" height="10" style="width:10px;height:10px;background:${safeColor(group.color)};border-radius:5px;font-size:0;line-height:0;">&nbsp;</td>
        <td style="padding-left:10px;font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:${COLORS.muted};">${escapeHtml(truncate(group.radar, 60))} · ${group.matches.length}</td>
      </tr>
    </table>
  </td>
</tr>
<tr>
  <td>${group.shown.map(matchCardHtml).join("")}${group.hidden ? `
    <p style="margin:4px 0 0 0;font-size:12px;color:${COLORS.muted};">+${group.hidden} more waiting in ReelRadar</p>` : ""}
  </td>
</tr>`;
}

export function buildDigestEmail({ groups, appUrl }) {
  const selected = selectForEmail(groups);
  const total = groups.reduce((sum, group) => sum + group.matches.length, 0);
  const radarCount = groups.length;
  const link = safeHttpUrl(appUrl);

  const subject = radarCount === 1
    ? `ReelRadar: ${total} new ${plural(total, "match", "matches")} for ${truncate(groups[0].radar, 40)}`
    : `ReelRadar: ${total} new ${plural(total, "match", "matches")} across ${radarCount} radars`;
  const heading = `${total} new ${plural(total, "match", "matches")} on your ${plural(radarCount, "radar", "radars")}`;
  const preheader = truncate(
    selected.flatMap((group) => group.shown).slice(0, 3).map((match) => match.title).join(" · "),
    110,
  );

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<meta name="supported-color-schemes" content="dark">
<title>${escapeHtml(subject)}</title>
<style>
  body { margin:0; padding:0; background:${COLORS.page}; }
  a { color:${COLORS.accent}; }
  @media only screen and (max-width: 480px) {
    .container { padding: 20px 14px !important; }
    .heading { font-size: 22px !important; }
  }
</style>
</head>
<body style="margin:0;padding:0;background:${COLORS.page};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${COLORS.page};">
  <tr>
    <td align="center" class="container" style="padding:32px 16px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;">
        <tr>
          <td style="font-size:18px;font-weight:700;color:${COLORS.text};">reel<span style="color:${COLORS.accent};">radar</span>.</td>
        </tr>
        <tr>
          <td style="padding-top:20px;">
            <div class="heading" style="font-size:26px;font-weight:700;line-height:1.25;color:${COLORS.text};">${escapeHtml(heading)}</div>
            <div style="font-size:14px;line-height:1.5;color:${COLORS.muted};margin-top:8px;">Here’s what turned up since your last digest.</div>
          </td>
        </tr>${selected.map(sectionHtml).join("")}${link ? `
        <tr>
          <td align="center" style="padding:24px 0 8px 0;">
            <a href="${escapeHtml(link)}" style="display:inline-block;background:${COLORS.accent};color:${COLORS.buttonText};font-size:14px;font-weight:700;text-decoration:none;padding:12px 22px;border-radius:999px;">Open ReelRadar</a>
          </td>
        </tr>` : ""}
        <tr>
          <td style="padding-top:28px;border-top:1px solid ${COLORS.border};font-size:12px;line-height:1.6;color:${COLORS.muted};">
            You’re getting this because you have active radars on ReelRadar. Pause or delete a radar in the app to change what’s included.
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;

  const textSections = selected.map((group) => {
    const lines = [`${oneLine(group.radar).toUpperCase()} (${group.matches.length})`];
    for (const match of group.shown) {
      lines.push(`- ${oneLine(match.title)} — ${matchMeta(match)}`);
      const overview = truncate(match.overview, MAX_OVERVIEW_LENGTH);
      if (overview) lines.push(`  ${overview}`);
    }
    if (group.hidden) lines.push(`+${group.hidden} more waiting in ReelRadar`);
    return lines.join("\n");
  });
  const text = [
    heading,
    "Here’s what turned up since your last digest.",
    "",
    textSections.join("\n\n"),
    link ? `\nOpen ReelRadar: ${link}` : "",
    "\nYou’re getting this because you have active radars on ReelRadar. Pause or delete a radar in the app to change what’s included.",
  ].join("\n");

  return { subject, html, text };
}

/* ---------- Sending ---------- */

// Resolves with { id } only once Resend has accepted the email. Throws otherwise.
// The Idempotency-Key is derived from the exact content, so retrying the same digest
// (after a failed database update, or a duplicate cron run) can't send it twice, while
// a changed digest gets a fresh key.
export async function sendDigestEmail({ to, groups, appUrl, idempotencyScope = "" }) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL;
  if (!apiKey || !from) {
    throw new Error("Resend is not configured (set RESEND_API_KEY and RESEND_FROM_EMAIL).");
  }

  const { subject, html, text } = buildDigestEmail({ groups, appUrl });
  const digestHash = createHash("sha256")
    .update(`${idempotencyScope}\n${to}\n${subject}\n${html}`)
    .digest("hex")
    .slice(0, 48);
  const headers = {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json",
    "Idempotency-Key": `reelradar-digest-${digestHash}`,
  };
  const body = JSON.stringify({ from, to: [to], subject, html, text });

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    let response;
    try {
      response = await fetch(RESEND_ENDPOINT, {
        method: "POST",
        headers,
        body,
        signal: AbortSignal.timeout(15000),
      });
    } catch (error) {
      // Network error or timeout. Safe to retry because of the idempotency key.
      if (attempt < MAX_ATTEMPTS) {
        await sleep(attempt * 800);
        continue;
      }
      throw error;
    }

    const data = await response.json().catch(() => null);
    if (response.ok) {
      if (!data?.id) throw new Error("Resend accepted the request but didn’t return an email id.");
      return { id: data.id };
    }

    const message = data?.message || data?.error?.message || `Resend request failed (${response.status}).`;
    const retryable = response.status === 429 || response.status >= 500;
    if (!retryable || attempt === MAX_ATTEMPTS) throw new Error(message);

    const retryAfter = Number(response.headers.get("retry-after"));
    await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 5) * 1000 : attempt * 800);
  }

  throw new Error("Resend request failed.");
}
