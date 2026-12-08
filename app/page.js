"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import {
  FaArrowRight,
  FaArrowRotateRight,
  FaBell,
  FaCalendar,
  FaCheck,
  FaChevronRight,
  FaCirclePlay,
  FaCloudArrowUp,
  FaEye,
  FaEyeSlash,
  FaFilm,
  FaMagnifyingGlass,
  FaPen,
  FaPlus,
  FaRegClock,
  FaRightFromBracket,
  FaRightToBracket,
  FaSliders,
  FaStar,
  FaTrash,
  FaTv,
  FaUser,
  FaUserSecret,
  FaWandMagicSparkles,
  FaXmark,
} from "react-icons/fa6";
import {
  ensureSupabaseSession,
  getSupabaseClient,
  getSupabaseSession,
  isSupabaseConfigured,
  supabaseApiRequest,
} from "../lib/supabase";

const GENRES = [
  { id: 28, name: "Action" },
  { id: 12, name: "Adventure" },
  { id: 16, name: "Animation" },
  { id: 35, name: "Comedy" },
  { id: 80, name: "Crime" },
  { id: 18, name: "Drama" },
  { id: 14, name: "Fantasy" },
  { id: 27, name: "Horror" },
  { id: 10749, name: "Romance" },
  { id: 878, name: "Sci-Fi" },
  { id: 53, name: "Thriller" },
  { id: 10765, name: "Sci-Fi & Fantasy" },
  { id: 10766, name: "Soap" },
  { id: 10768, name: "War & Politics" },
];

const DEFAULT_RADARS = [
  {
    id: "radar-romcom",
    name: "Cozy Rom-Coms",
    format: "movie",
    genres: [35, 10749],
    excludedGenres: [27],
    tags: ["friends to lovers"],
    minRating: 6.5,
    alerts: ["On Release Day", "Trailer Drop"],
    color: "#e5aa80",
  },
  {
    id: "radar-fantasy",
    name: "Epic Fantasy Worlds",
    format: "tv",
    genres: [14, 10765],
    excludedGenres: [27],
    tags: ["magic"],
    minRating: 7,
    alerts: ["New Season", "Trailer Drop"],
    color: "#9da8d3",
  },
  {
    id: "radar-indie",
    name: "Indie Darlings",
    format: "both",
    genres: [18],
    excludedGenres: [],
    tags: [],
    minRating: 7.5,
    alerts: ["On Release Day"],
    color: "#93b49a",
  },
  {
    id: "radar-epic-adventures",
    name: "Epic Adventures",
    format: "both",
    genres: [12],
    excludedGenres: [],
    tags: [],
    minRating: 7,
    alerts: ["On Release Day", "Trailer Drop"],
    color: "#d9a85d",
  },
];

const SAMPLE_TITLES = [
  {
    id: 1,
    title: "The Idea of You",
    release_date: "2026-11-24",
    vote_average: 7.8,
    media_type: "movie",
    overview: "A chance encounter turns into the kind of unexpected love story you can’t help rooting for.",
    genres: [35, 10749],
    badge: "Coming this week",
    radar: "Cozy Rom-Coms",
  },
  {
    id: 2,
    title: "The Clockwork Kingdom",
    release_date: "2026-11-28",
    vote_average: 8.4,
    media_type: "tv",
    overview: "In a kingdom powered by ancient magic, one unlikely crew is about to rewrite the rules of destiny.",
    genres: [14, 10765],
    badge: "New season",
    radar: "Epic Fantasy Worlds",
  },
  {
    id: 3,
    title: "Little, Big Feelings",
    release_date: "2026-12-02",
    vote_average: 7.6,
    media_type: "movie",
    overview: "A tender, quietly funny story about finding your way home when life takes an unexpected turn.",
    genres: [18],
    badge: "Just announced",
    radar: "Indie Darlings",
  },
  {
    id: 4,
    title: "Love, Offline",
    release_date: "2026-12-05",
    vote_average: 7.2,
    media_type: "movie",
    overview: "Two strangers put their phones away and discover that the best connections happen in real life.",
    genres: [35, 10749],
    badge: "Trailer dropped",
    radar: "Cozy Rom-Coms",
  },
];

const POSTER_BACKDROPS = [
  "linear-gradient(155deg, #dca578, #4f3d37 55%, #231f28)",
  "linear-gradient(145deg, #a6b0d7, #665f87 55%, #28283b)",
  "linear-gradient(145deg, #b5c5a5, #67775d 55%, #29332d)",
  "linear-gradient(145deg, #dd9c85, #904d4b 52%, #2f2632)",
];

const ALERT_OPTIONS = ["On Release Day", "New Season", "Trailer Drop"];
const OLDEST_ALLOWED_RELEASE = "2026-01-01";
const MAX_RESULTS_PER_RADAR = 10;
const MAX_FEED_RESULTS = 24;
const DEFAULT_NOTIFICATION_MESSAGE = "A new match just landed on your radar";

// Marks an account whose default radars have already been created once.
const SEEDED_FLAG = "reelradar_seeded";
const LOCAL_SCOPE = "local";
const LEGACY_STORAGE_KEYS = [
  "reel-radar-radars",
  "reel-radar-notifications",
  "reel-radar-deleted-radars",
];

/* ---------- Local cache helpers (scoped per user id) ---------- */

function cacheKey(kind, scope) {
  return `reel-radar:${scope}:${kind}`;
}

function isValidRadar(radar) {
  return Boolean(radar) && typeof radar.id === "string" && typeof radar.name === "string";
}

function parseStored(key) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function toCache(radars, notifications) {
  return {
    radars: Array.isArray(radars) ? radars.filter(isValidRadar) : null,
    notifications: Array.isArray(notifications) ? notifications : [],
  };
}

function readLocalCache(scope) {
  return toCache(
    parseStored(cacheKey("radars", scope)),
    parseStored(cacheKey("notifications", scope)),
  );
}

function writeLocalCache(scope, radars, notifications) {
  window.localStorage.setItem(cacheKey("radars", scope), JSON.stringify(radars));
  window.localStorage.setItem(cacheKey("notifications", scope), JSON.stringify(notifications));
}

function clearLocalCache(scope) {
  try {
    window.localStorage.removeItem(cacheKey("radars", scope));
    window.localStorage.removeItem(cacheKey("notifications", scope));
  } catch (error) {
    console.error("Could not clear the local cache:", error);
  }
}

// Unscoped keys written by earlier versions of the app.
function readLegacyCache() {
  return toCache(
    parseStored(LEGACY_STORAGE_KEYS[0]),
    parseStored(LEGACY_STORAGE_KEYS[1]),
  );
}

function clearLegacyCache() {
  try {
    LEGACY_STORAGE_KEYS.forEach((key) => window.localStorage.removeItem(key));
  } catch (error) {
    console.error("Could not clear legacy local data:", error);
  }
}

/* ---------- Notification helpers ---------- */

function getAlertKey(item) {
  const radarId = item.radarId || item.radar || "unknown-radar";
  const mediaType = item.mediaType || item.type || item.media_type || "unknown";
  const tmdbId = item.tmdbId || item.id;
  return tmdbId === undefined || tmdbId === null
    ? null
    : `${radarId}-${mediaType}-${tmdbId}`;
}

function normalizeNotification(item, radars) {
  if (!item || typeof item !== "object") return null;

  const radar = radars.find((candidate) =>
    candidate.id === item.radarId || candidate.name === item.radar,
  );
  const legacyRadarId = radar?.id || item.radarId || item.radar || "unknown-radar";
  const legacyId = String(item.id ?? "");
  const legacyTmdbIdMarker = `-${legacyRadarId}-`;
  const legacyTmdbIdEnd = legacyId.startsWith("tmdb-")
    ? legacyId.indexOf(legacyTmdbIdMarker, 5)
    : -1;
  const sample = SAMPLE_TITLES.find((title) => title.title === item.title);
  const mediaType = item.mediaType || item.type || item.media_type || sample?.media_type || "unknown";
  const tmdbId =
    item.tmdbId ||
    (legacyTmdbIdEnd > 5 ? legacyId.slice(5, legacyTmdbIdEnd) : null) ||
    (legacyId.startsWith("demo-") ? sample?.id : null) ||
    item.id;
  if (tmdbId === undefined || tmdbId === null) return null;

  const normalized = {
    ...item,
    radarId: legacyRadarId,
    radar: radar?.name || item.radar || legacyRadarId,
    tmdbId: String(tmdbId),
    mediaType,
    releaseDate: item.releaseDate || item.release_date || sample?.release_date || "",
    rating: item.rating ?? item.vote_average ?? sample?.vote_average ?? 0,
    overview: item.overview || sample?.overview || "",
    posterUrl: item.posterUrl || item.poster || item.poster_path || "",
    message: item.message || DEFAULT_NOTIFICATION_MESSAGE,
  };
  normalized.release_date = normalized.releaseDate;
  normalized.vote_average = normalized.rating;
  normalized.media_type = normalized.mediaType;
  normalized.poster = normalized.posterUrl;
  normalized.id = getAlertKey(normalized);
  return normalized;
}

function filterOutOldNotifications(items) {
  return items.filter((item) => {
    const releaseDate = item.releaseDate || item.release_date;
    return !releaseDate || releaseDate >= OLDEST_ALLOWED_RELEASE;
  });
}

function radarFromRow(row) {
  return {
    id: row.id,
    name: row.name,
    format: row.format,
    genres: row.genres || [],
    excludedGenres: row.excluded_genres || [],
    tags: row.tags || [],
    alerts: row.alerts || [],
    color: row.color || "#e11d48",
    minRating: Number(row.min_rating) || 0,
    isActive: row.is_active !== false,
  };
}

function notificationFromRow(row, radars) {
  const radar = radars.find((item) => item.id === row.radar_id);
  return normalizeNotification({
    dbId: row.id,
    radarId: row.radar_id,
    radar: radar?.name || row.radar_id,
    tmdbId: row.tmdb_id,
    mediaType: row.media_type,
    title: row.title,
    message: DEFAULT_NOTIFICATION_MESSAGE,
    releaseDate: row.release_date || "",
    rating: Number(row.rating) || 0,
    posterUrl: row.poster_url || "",
    overview: row.overview || "",
    read: Boolean(row.is_read),
    createdAt: row.created_at,
  }, radars);
}

function feedMatchFromResult(radar, item) {
  const releaseDate = item.releaseDate || item.release_date || item.first_air_date || "";
  const posterUrl = item.posterUrl || (item.poster_path
    ? `https://image.tmdb.org/t/p/w500${item.poster_path}`
    : "");
  const backdropUrl = item.backdropUrl || (item.backdrop_path
    ? `https://image.tmdb.org/t/p/w1280${item.backdrop_path}`
    : "");
  return {
    id: `${item.media_type || item.mediaType || item.type}-${item.id}-${radar.id}`,
    radarId: radar.id,
    tmdbId: String(item.id),
    title: item.title || item.name,
    release_date: releaseDate,
    vote_average: Number(item.vote_average ?? item.rating ?? 0) || 0,
    media_type: item.media_type || item.mediaType || item.type,
    posterUrl,
    poster: posterUrl,
    backdropUrl,
    backdrop: backdropUrl,
    overview: item.overview || "",
    genre_ids: item.genre_ids || item.genres || [],
    badge: getReleaseBadge(releaseDate),
    radar: radar.name,
  };
}

function notificationFromResult(radar, item) {
  const releaseDate = item.releaseDate || item.release_date || item.first_air_date || "";
  const posterUrl = item.posterUrl || (item.poster_path
    ? `https://image.tmdb.org/t/p/w500${item.poster_path}`
    : "");
  return normalizeNotification({
    radarId: radar.id,
    tmdbId: String(item.tmdbId || item.id),
    mediaType: item.mediaType || item.type || item.media_type,
    title: item.title || item.name,
    message: DEFAULT_NOTIFICATION_MESSAGE,
    radar: radar.name,
    createdAt: new Date().toISOString(),
    posterUrl,
    poster: posterUrl,
    releaseDate,
    rating: item.rating ?? item.vote_average ?? 0,
    overview: item.overview || "",
    badge: getReleaseBadge(releaseDate),
    read: false,
  }, [radar]);
}

function metadataCompleteness(item) {
  return ["releaseDate", "rating", "overview", "posterUrl"].reduce((score, field) => {
    const value = item[field];
    return score + (value !== undefined && value !== null && value !== "" && value !== 0 ? 1 : 0);
  }, 0);
}

function mergeNotificationMetadata(preferred, other) {
  const merged = { ...other, ...preferred };
  for (const field of ["releaseDate", "rating", "overview", "posterUrl"]) {
    const value = preferred[field];
    if (value === undefined || value === null || value === "" || value === 0) {
      merged[field] = other[field] ?? value;
    }
  }
  merged.read = Boolean(preferred.read || other.read);
  merged.createdAt = preferred.createdAt || other.createdAt;
  merged.dbId = preferred.dbId || other.dbId;
  return normalizeNotification(merged, []);
}

function deduplicateNotifications(items, radars) {
  const byKey = new Map();
  for (const candidate of items) {
    const normalized = normalizeNotification(candidate, radars);
    if (!normalized) continue;

    const existing = byKey.get(normalized.id);
    if (!existing) {
      byKey.set(normalized.id, normalized);
      continue;
    }

    const preferred = metadataCompleteness(normalized) > metadataCompleteness(existing)
      ? normalized
      : existing;
    const other = preferred === normalized ? existing : normalized;
    byKey.set(normalized.id, mergeNotificationMetadata(preferred, other));
  }
  return [...byKey.values()];
}

function countNewNotifications(existing, incoming) {
  const knownKeys = new Set(existing.map(getAlertKey).filter(Boolean));
  const newKeys = new Set();
  for (const item of incoming) {
    const key = getAlertKey(item);
    if (key) newKeys.add(key);
  }
  return [...newKeys].filter((key) => !knownKeys.has(key)).length;
}

/* ---------- Feed helpers ---------- */

// Round-robin across radars so every radar is represented before the feed is sliced.
function interleaveByRadar(groups) {
  const interleaved = [];
  const longest = Math.max(0, ...groups.map((group) => group.length));
  for (let index = 0; index < longest; index += 1) {
    for (const group of groups) {
      if (index < group.length) interleaved.push(group[index]);
    }
  }
  return interleaved;
}

// Collapse the same title matched by several radars into one card for the "all" feed.
function dedupeFeedMatches(items) {
  const byKey = new Map();
  for (const item of items) {
    const key = `${item.media_type}-${item.tmdbId}`;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, { ...item, matchedRadars: [item.radar], radarLabel: item.radar });
      continue;
    }
    if (!existing.matchedRadars.includes(item.radar)) {
      existing.matchedRadars.push(item.radar);
      existing.radarLabel = `${existing.matchedRadars[0]} +${existing.matchedRadars.length - 1}`;
    }
  }
  return [...byKey.values()];
}

/* ---------- Formatting helpers ---------- */

function formatDate(date) {
  if (!date) return "Date TBA";
  const parsed = new Date(`${date}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return "Date TBA";
  return parsed.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatRelativeTime(value) {
  if (!value) return "Recently";
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return "Recently";
  const elapsedMinutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60000));
  if (elapsedMinutes < 1) return "Just now";
  if (elapsedMinutes < 60) return `${elapsedMinutes}m ago`;
  const elapsedHours = Math.floor(elapsedMinutes / 60);
  if (elapsedHours < 24) return `${elapsedHours}h ago`;
  return `${Math.floor(elapsedHours / 24)}d ago`;
}

function mediaLabel(format) {
  if (format === "movie") return "Movie";
  if (format === "tv") return "TV Series";
  return "Movies & TV";
}

const TV_GENRE_NAMES = {
  10759: "Action & Adventure",
  10765: "Sci-Fi & Fantasy",
  10768: "War & Politics",
};

function getGenreLabel(item) {
  const genreIds = item.genre_ids || item.genres || [];
  const genreId = genreIds[0];
  return GENRES.find((genre) => genre.id === genreId)?.name || TV_GENRE_NAMES[genreId] || "Genre match";
}

function getGenreNames(item) {
  return (item.genre_ids || item.genres || [])
    .map((genre) => {
      const id = typeof genre === "object" ? genre.id : genre;
      return GENRES.find((candidate) => candidate.id === id)?.name || TV_GENRE_NAMES[id];
    })
    .filter(Boolean)
    .slice(0, 4);
}

function getReleaseBadge(releaseDate) {
  if (!releaseDate) return "Release date TBA";
  const today = new Date().toISOString().slice(0, 10);
  if (releaseDate > today) return "Upcoming";
  const ninetyDaysAgo = new Date(`${today}T00:00:00.000Z`);
  ninetyDaysAgo.setUTCDate(ninetyDaysAgo.getUTCDate() - 90);
  return releaseDate >= ninetyDaysAgo.toISOString().slice(0, 10) ? "New Release" : "Released";
}

function posterStyle(item, index) {
  return {
    backgroundImage: `linear-gradient(180deg, rgba(11,13,18,.1) 28%, rgba(11,13,18,.35) 58%, rgba(0,0,0,.96) 100%), ${
      item.poster ? `url("${item.poster}")` : POSTER_BACKDROPS[index % POSTER_BACKDROPS.length]
    }`,
  };
}

/* ---------- Supabase helpers ---------- */

async function fetchRemoteState(userId) {
  const [radarData, notificationData] = await Promise.all([
    supabaseApiRequest("/api/radars", {}, { expectedUserId: userId }),
    supabaseApiRequest("/api/notifications", {}, { expectedUserId: userId }),
  ]);
  return {
    storedRadars: (radarData.radars || []).map(radarFromRow),
    notificationRows: notificationData.notifications || [],
  };
}

function postRadar(radar, userId) {
  return supabaseApiRequest("/api/radars", {
    method: "POST",
    body: JSON.stringify(radar),
  }, { expectedUserId: userId });
}

/* ---------- Modals ---------- */

function InterestModal({ radar, onClose, onSave, isSaving = false, saveError = "" }) {
  const [name, setName] = useState(radar?.name || "");
  const [format, setFormat] = useState(radar?.format || "both");
  const [genres, setGenres] = useState(radar?.genres || []);
  const [excludedGenres, setExcludedGenres] = useState(radar?.excludedGenres || []);
  const [tagsText, setTagsText] = useState(radar?.tags?.join(", ") || "");
  const [minRating, setMinRating] = useState(radar?.minRating ?? 7);
  const [alerts, setAlerts] = useState(radar?.alerts || ["On Release Day"]);

  const toggleItem = (items, setItems, value) => {
    setItems(items.includes(value) ? items.filter((item) => item !== value) : [...items, value]);
  };

  function submit(event) {
    event.preventDefault();
    if (!name.trim() || isSaving) return;
    onSave({
      id: radar?.id || `radar-${Date.now()}`,
      name: name.trim(),
      isActive: radar ? radar.isActive !== false : true,
      format,
      genres,
      excludedGenres,
      tags: tagsText
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean)
        .slice(0, 5),
      minRating: Number(minRating),
      alerts,
      color: radar?.color || ["#e11d48", "#f59e0b", "#8b5cf6", "#22c55e"][Math.floor(Math.random() * 4)],
    });
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="interest-modal" aria-labelledby="modal-title" role="dialog" aria-modal="true">
        <div className="flex items-start justify-between gap-5">
          <div>
            <p className="eyebrow">A little more of what you love</p>
            <h2 id="modal-title" className="mt-2 text-3xl font-semibold tracking-tight">{radar ? "Edit interest radar" : "Create an interest"}</h2>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close dialog">
            <FaXmark />
          </button>
        </div>

        <form className="mt-7 space-y-6" onSubmit={submit}>
          <label className="field-label">
            Give your radar a name
            <input
              autoFocus
              className="text-input"
              maxLength={40}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. Mind-bending mysteries"
              required
              value={name}
            />
          </label>

          <div>
            <p className="field-label">I’m looking for</p>
            <div className="segmented-control mt-2">
              {[
                ["movie", "Movies"],
                ["tv", "TV Series"],
                ["both", "Both"],
              ].map(([value, label]) => (
                <button
                  className={format === value ? "segment active" : "segment"}
                  key={value}
                  onClick={() => setFormat(value)}
                  type="button"
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="field-label">Genres I’m into</p>
            <div className="chip-list mt-2">
              {GENRES.slice(0, 12).map((genre) => (
                <button
                  className={genres.includes(genre.id) ? "choice-chip selected" : "choice-chip"}
                  key={genre.id}
                  onClick={() => toggleItem(genres, setGenres, genre.id)}
                  type="button"
                >
                  {genres.includes(genre.id) && <FaCheck />}
                  {genre.name}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="field-label">Not for me</p>
            <div className="chip-list mt-2">
              {[27, 53, 80, 10768].map((id) => {
                const genre = GENRES.find((item) => item.id === id);
                return (
                  <button
                    className={excludedGenres.includes(id) ? "choice-chip excluded selected" : "choice-chip excluded"}
                    key={id}
                    onClick={() => toggleItem(excludedGenres, setExcludedGenres, id)}
                    type="button"
                  >
                    {excludedGenres.includes(id) && <FaCheck />}
                    {genre.name}
                  </button>
                );
              })}
            </div>
          </div>

          <label className="field-label">
            Keywords or actors <span className="font-normal text-[#89908a]">· optional, comma separated</span>
            <input
              className="text-input"
              onChange={(event) => setTagsText(event.target.value)}
              placeholder="slow burn, Florence Pugh…"
              value={tagsText}
            />
          </label>

          <div>
            <div className="flex items-center justify-between">
              <p className="field-label">Minimum rating</p>
              <span className="rating-number"><FaStar /> {Number(minRating).toFixed(1)}+</span>
            </div>
            <input
              aria-label="Minimum rating"
              className="rating-slider mt-3"
              max="9"
              min="5"
              onChange={(event) => setMinRating(event.target.value)}
              step="0.5"
              type="range"
              value={minRating}
            />
            <div className="flex justify-between text-xs text-[#8c938d]"><span>5.0</span><span>9.0</span></div>
          </div>

          <div>
            <p className="field-label">Let me know when</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-3">
              {ALERT_OPTIONS.map((alert) => (
                <button
                  className={alerts.includes(alert) ? "alert-choice selected" : "alert-choice"}
                  key={alert}
                  onClick={() => toggleItem(alerts, setAlerts, alert)}
                  type="button"
                >
                  {alerts.includes(alert) ? <FaCheck /> : <span className="check-placeholder" />}
                  {alert}
                </button>
              ))}
            </div>
          </div>

          {saveError && (
            <p className="rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-200" role="alert">
              {saveError}
            </p>
          )}

          <button className="primary-button w-full justify-center" disabled={isSaving} type="submit">
            {isSaving
              ? <><FaArrowRotateRight className="spin" /> Saving…</>
              : <><FaWandMagicSparkles /> {radar ? "Save changes" : "Create my radar"}</>}
          </button>
        </form>
      </section>
    </div>
  );
}

function AuthModal({ isAnonymous, onClose, onSignIn, onSignUp }) {
  const [mode, setMode] = useState(isAnonymous ? "signup" : "signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  function switchMode(nextMode) {
    setMode(nextMode);
    setShowPassword(false);
    setError("");
    setNotice("");
  }

  async function submit(event) {
    event.preventDefault();
    setError("");
    setNotice("");
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError("Enter your email address.");
      return;
    }
    if (password.length < 6) {
      setError("Your password needs at least 6 characters.");
      return;
    }

    setIsBusy(true);
    try {
      const result = mode === "signin"
        ? await onSignIn(trimmedEmail, password)
        : await onSignUp(trimmedEmail, password);
      if (result?.notice) {
        setNotice(result.notice);
      } else {
        onClose();
      }
    } catch (authError) {
      setError(authError instanceof Error ? authError.message : "Something went wrong. Please try again.");
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && !isBusy && onClose()}>
      <section
        className="interest-modal auth-modal w-full max-w-md bg-[#11141b] text-white"
        aria-labelledby="auth-title"
        role="dialog"
        aria-modal="true"
      >
        <div className="flex items-start justify-between gap-5">
          <div>
            <p className="eyebrow">Keep your radars everywhere</p>
            <h2 id="auth-title" className="mt-2 text-3xl font-semibold tracking-tight">
              {mode === "signin" ? "Welcome back" : "Save your radars"}
            </h2>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close dialog" disabled={isBusy}>
            <FaXmark />
          </button>
        </div>

        <div className="segmented-control mt-6" role="tablist" aria-label="Account options">
          <button
            aria-selected={mode === "signin"}
            className={mode === "signin" ? "segment active" : "segment"}
            onClick={() => switchMode("signin")}
            role="tab"
            type="button"
          >
            Sign In
          </button>
          <button
            aria-selected={mode === "signup"}
            className={mode === "signup" ? "segment active" : "segment"}
            onClick={() => switchMode("signup")}
            role="tab"
            type="button"
          >
            Create Account
          </button>
        </div>

        <p className="mt-4 text-sm leading-relaxed text-white/60">
          {mode === "signin"
            ? "Sign in to load your saved radars and alerts."
            : isAnonymous
              ? "Your current radars and alerts stay attached to your new account. Nothing to re-create."
              : "Create an account to sync your radars and get digest emails."}
        </p>

        <form className="mt-6 space-y-5" onSubmit={submit}>
          <label className="field-label">
            Email
            <input
              autoComplete="email"
              autoFocus
              className="text-input"
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              required
              type="email"
              value={email}
            />
          </label>
          <label className="field-label">
            Password
            <div className="relative">
              <input
                autoComplete={mode === "signin" ? "current-password" : "new-password"}
                className="text-input pr-11"
                minLength={6}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={mode === "signin" ? "Your password" : "At least 6 characters"}
                required
                type={showPassword ? "text" : "password"}
                value={password}
              />
              <button
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-white/60 hover:text-white"
                onClick={() => setShowPassword((visible) => !visible)}
                type="button"
              >
                {showPassword ? <FaEyeSlash /> : <FaEye />}
              </button>
            </div>
          </label>

          {error && (
            <p className="rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-200" role="alert">
              {error}
            </p>
          )}
          {notice && (
            <p className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200" role="status">
              {notice}
            </p>
          )}

          <button className="primary-button w-full justify-center" disabled={isBusy} type="submit">
            {isBusy ? (
              <><FaArrowRotateRight className="spin" /> {mode === "signin" ? "Signing in…" : "Creating account…"}</>
            ) : mode === "signin" ? (
              <><FaRightToBracket /> Sign In</>
            ) : (
              <><FaCloudArrowUp /> Create Account</>
            )}
          </button>
        </form>
      </section>
    </div>
  );
}

/* ---------- Page ---------- */

export default function Home() {
  const [radars, setRadars] = useState(DEFAULT_RADARS);
  const [matches, setMatches] = useState([]);
  const [previewItem, setPreviewItem] = useState(null);
  const [trailerKey, setTrailerKey] = useState(null);
  const [isTrailerLoading, setIsTrailerLoading] = useState(false);
  const [isTrailerPlaying, setIsTrailerPlaying] = useState(false);
  const [trailerError, setTrailerError] = useState("");
  const [editingRadar, setEditingRadar] = useState(null);
  const [activeRadarFilter, setActiveRadarFilter] = useState(null);
  const [notificationFilter, setNotificationFilter] = useState("all");
  const [notifications, setNotifications] = useState([]);
  const [activeTab, setActiveTab] = useState("My Radars");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isChecking, setIsChecking] = useState(false);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [apiError, setApiError] = useState("");
  const [persistenceWarning, setPersistenceWarning] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [search, setSearch] = useState("");
  const [radarsLoaded, setRadarsLoaded] = useState(false);
  // "supabase" only while a Supabase session has been loaded for the current user.
  // It is never flipped by a failed write; only a failed load or a sign-out changes it.
  const [persistenceMode, setPersistenceMode] = useState("local");
  // Which user's browser cache we may write to. null means "don't write" (mid-transition
  // or read-only fallback), so placeholder data can never overwrite a real cache.
  const [storageScope, setStorageScope] = useState(null);
  const [authUser, setAuthUser] = useState(null);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [isAuthBusy, setIsAuthBusy] = useState(false);
  const [isSavingRadar, setIsSavingRadar] = useState(false);
  const [radarSaveError, setRadarSaveError] = useState("");
  const [isSyncing, setIsSyncing] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const feedRef = useRef(null);
  const autoPlayTrailerRef = useRef(false);
  const initialFetchStartedRef = useRef(false);
  const initialHydrateStartedRef = useRef(false);
  const checkForMatchesRef = useRef(null);
  // The user whose data is currently on screen. Every write is tagged with it.
  const hydratedUserIdRef = useRef(null);
  // True while signing in/out or reloading, so auth events and writes don't interleave.
  const transitionRef = useRef(false);
  // Bumped on every account switch so slow in-flight radar checks can't paint stale data.
  const generationRef = useRef(0);
  const pendingRemovalsRef = useRef(new Set());

  const isSignedIn = Boolean(authUser && !authUser.is_anonymous);
  const pendingEmail = authUser?.is_anonymous ? authUser?.new_email : null;

  // Notice when the session changes underneath us (another tab signed out, or signed in
  // as someone else) and reload from Supabase instead of showing the wrong account.
  useEffect(() => {
    const client = getSupabaseClient();
    if (!client) return undefined;

    const { data } = client.auth.onAuthStateChange((event, session) => {
      const nextUser = session?.user ?? null;
      const hydratedId = hydratedUserIdRef.current;

      if (nextUser && nextUser.id === hydratedId) {
        setAuthUser(nextUser);
        return;
      }
      if (transitionRef.current || !hydratedId) return;

      if (event === "SIGNED_IN" || event === "SIGNED_OUT") {
        // Never await Supabase calls inside this callback; defer to the next tick.
        window.setTimeout(() => {
          void hydrateCurrentSession({ runCheck: true });
        }, 0);
      }
    });
    return () => data.subscription.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Initial load. With Supabase the account is the source of truth; the browser cache
  // is only used when Supabase isn't configured.
  useEffect(() => {
    if (initialHydrateStartedRef.current) return;
    initialHydrateStartedRef.current = true;
    if (!isSupabaseConfigured) {
      loadLocalOnly();
      return;
    }
    void hydrateCurrentSession({ allowLegacyImport: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Cache the current user's data in the browser, scoped by user id.
  useEffect(() => {
    if (!radarsLoaded || !storageScope) return;
    try {
      writeLocalCache(storageScope, radars, notifications);
    } catch (error) {
      console.error("Could not save Reel Radar data:", error);
      setApiError("Your browser couldn’t save changes. Check local storage settings.");
    }
  }, [radars, notifications, radarsLoaded, storageScope]);

  useEffect(() => {
    if (!statusMessage) return undefined;
    const timeout = window.setTimeout(() => setStatusMessage(""), 3500);
    return () => window.clearTimeout(timeout);
  }, [statusMessage]);

  useEffect(() => {
    if (!previewItem) return undefined;

    let cancelled = false;
    const tmdbId = previewItem.tmdbId || previewItem.id;
    const mediaType = previewItem.media_type || previewItem.mediaType || "movie";
    setTrailerKey(null);
    setIsTrailerPlaying(false);
    setTrailerError("");
    if (!/^\d+$/.test(String(tmdbId)) || !["movie", "tv"].includes(mediaType)) {
      setIsTrailerLoading(false);
      return undefined;
    }

    setIsTrailerLoading(true);
    fetch(`/api/trailer?id=${encodeURIComponent(tmdbId)}&type=${encodeURIComponent(mediaType)}`)
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not load trailer details.");
        if (!cancelled) {
          setTrailerKey(data.key || null);
          setIsTrailerPlaying(Boolean(data.key && autoPlayTrailerRef.current));
        }
      })
      .catch((error) => {
        console.error("Could not load trailer:", error);
        if (!cancelled) setTrailerError("Trailer details are unavailable right now.");
      })
      .finally(() => {
        if (!cancelled) setIsTrailerLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [previewItem]);

  const unreadCount = notifications.filter((item) => !item.read).length;
  const visibleRadars = useMemo(
    () => radars.filter((radar) => radar.name.toLowerCase().includes(search.toLowerCase())),
    [radars, search],
  );
  const currentRadarFilter = radars.find((radar) => radar.id === activeRadarFilter) || null;
  const allFeedMatches = useMemo(() => dedupeFeedMatches(matches), [matches]);
  const filteredMatches = useMemo(
    () => currentRadarFilter
      ? matches.filter((item) => item.radarId === currentRadarFilter.id || item.radar === currentRadarFilter.name)
      : allFeedMatches.slice(0, MAX_FEED_RESULTS),
    [allFeedMatches, currentRadarFilter, matches],
  );
  const spotlightMatch = useMemo(() => {
    const artworkMatches = matches.filter((item) => item.backdropUrl || item.posterUrl || item.backdrop || item.poster);
    const selectedRadarMatches = currentRadarFilter
      ? artworkMatches.filter((item) => item.radarId === currentRadarFilter.id || item.radar === currentRadarFilter.name)
      : artworkMatches;
    return [...(selectedRadarMatches.length ? selectedRadarMatches : artworkMatches)]
      .sort((a, b) => Number(b.vote_average || 0) - Number(a.vote_average || 0))[0] || null;
  }, [currentRadarFilter, matches]);
  const filteredNotifications = useMemo(() => {
    if (notificationFilter === "unread") return notifications.filter((item) => !item.read);
    if (notificationFilter.startsWith("radar:")) {
      const radar = radars.find((item) => item.id === notificationFilter.slice(6));
      return radar ? notifications.filter((item) => item.radar === radar.name) : [];
    }
    return notifications;
  }, [notificationFilter, notifications, radars]);

  useEffect(() => {
    if (activeTab === "Discover Feed" && activeRadarFilter) {
      requestAnimationFrame(() => feedRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    }
  }, [activeRadarFilter, activeTab]);

  /* ----- Loading an account ----- */

  function applyAccountState({ user, radars: nextRadars, notifications: nextNotifications }) {
    hydratedUserIdRef.current = user.id;
    setAuthUser(user);
    setRadars(nextRadars);
    setNotifications(nextNotifications);
    setMatches([]);
    setActiveRadarFilter(null);
    setNotificationFilter("all");
    setPersistenceMode("supabase");
    setPersistenceWarning("");
    setApiError("");
    setIsChecking(false);
    setStorageScope(user.id);
    setRadarsLoaded(true);
  }

  // Reads everything from Supabase for whoever is signed in right now.
  async function loadAccountState({ allowLegacyImport = false, allowSeeding = true } = {}) {
    const client = getSupabaseClient();
    const session = await ensureSupabaseSession();
    if (!client || !session) throw new Error("Supabase is not configured.");

    let user = session.user;
    const userId = user.id;
    const { storedRadars, notificationRows } = await fetchRemoteState(userId);
    let accountRadars = storedRadars;

    // Default radars are seeded exactly once per account, never as a "refill". Once the
    // flag is set, whatever is in Supabase wins, even if it is empty.
    // Signing in to an existing account passes allowSeeding: false, so it is loaded exactly
    // as stored (the flag is still set so a later reload doesn't seed it either).
    if (!user.user_metadata?.[SEEDED_FLAG]) {
      if (allowSeeding && storedRadars.length === 0) {
        const legacy = allowLegacyImport ? readLegacyCache() : null;
        const seed = (legacy?.radars?.length ? legacy.radars : DEFAULT_RADARS).map((radar) => ({
          ...radar,
          isActive: radar.isActive !== false,
        }));
        await Promise.all(seed.map((radar) => postRadar(radar, userId)));
        accountRadars = seed;
      }
      const { data: updated, error } = await client.auth.updateUser({ data: { [SEEDED_FLAG]: true } });
      if (error) console.error("Could not mark the account as seeded:", error);
      else if (updated?.user) user = updated.user;
    }
    if (allowLegacyImport) clearLegacyCache();

    const nextNotifications = filterOutOldNotifications(
      deduplicateNotifications(
        notificationRows.map((row) => notificationFromRow(row, accountRadars)).filter(Boolean),
        accountRadars,
      ),
    );
    return { user, radars: accountRadars, notifications: nextNotifications };
  }

  // Supabase is configured but unreachable. Show the cached copy read-only and refuse
  // edits (see persist) instead of accepting changes that would be lost.
  async function enterOfflineFallback(error) {
    console.error("Could not load your account from Supabase:", error);
    let scope = LOCAL_SCOPE;
    let sessionUser = null;
    try {
      const session = await getSupabaseSession();
      sessionUser = session?.user ?? null;
      if (sessionUser?.id) scope = sessionUser.id;
    } catch {
      // No readable session; fall back to the shared local scope.
    }
    const cache = readLocalCache(scope);
    const cachedRadars = cache.radars ?? [];

    hydratedUserIdRef.current = null;
    setAuthUser(sessionUser);
    setRadars(cachedRadars);
    setNotifications(filterOutOldNotifications(deduplicateNotifications(cache.notifications, cachedRadars)));
    setMatches([]);
    setActiveRadarFilter(null);
    setNotificationFilter("all");
    setPersistenceMode("local");
    setStorageScope(null);
    setIsChecking(false);
    setIsInitialLoading(false);
    setRadarsLoaded(true);
    setPersistenceWarning(
      `We couldn’t load your account, so editing is paused and nothing will be overwritten. ${error instanceof Error ? error.message : ""}`.trim(),
    );
  }

  async function loadAndApply(options) {
    try {
      applyAccountState(await loadAccountState(options));
      return true;
    } catch (error) {
      await enterOfflineFallback(error);
      return false;
    }
  }

  async function hydrateCurrentSession({ allowLegacyImport = false, runCheck = false } = {}) {
    transitionRef.current = true;
    generationRef.current += 1;
    hydratedUserIdRef.current = null;
    setStorageScope(null);
    if (runCheck) setIsInitialLoading(true);
    try {
      const loaded = await loadAndApply({ allowLegacyImport });
      if (loaded && runCheck) setRefreshNonce((value) => value + 1);
      return loaded;
    } finally {
      transitionRef.current = false;
    }
  }

  // Only used when Supabase isn't configured at all: a single browser-local profile.
  function loadLocalOnly() {
    let cache = readLocalCache(LOCAL_SCOPE);
    if (!cache.radars) {
      const legacy = readLegacyCache();
      if (legacy.radars) cache = legacy;
    }
    clearLegacyCache();
    const loadedRadars = cache.radars ?? DEFAULT_RADARS;
    setRadars(loadedRadars);
    setNotifications(filterOutOldNotifications(deduplicateNotifications(cache.notifications, loadedRadars)));
    setPersistenceMode("local");
    setStorageScope(LOCAL_SCOPE);
    setRadarsLoaded(true);
  }

  async function retrySync() {
    if (isSyncing) return;
    setIsSyncing(true);
    try {
      await hydrateCurrentSession({ runCheck: true });
    } finally {
      setIsSyncing(false);
    }
  }

  /* ----- Saving changes ----- */

  function reportError(prefix, error) {
    console.error(prefix, error);
    setApiError(`${prefix} ${error instanceof Error ? error.message : ""}`.trim());
  }

  // Awaits a write to Supabase for the user on screen. When sync isn't available the
  // change is refused with an error rather than kept in memory and lost on sign-out.
  async function persist(path, options) {
    if (!isSupabaseConfigured) return;
    const userId = hydratedUserIdRef.current;
    if (persistenceMode !== "supabase" || !userId || transitionRef.current) {
      throw new Error("Your account isn’t connected right now, so this change wasn’t saved. Use “Retry sync”, then try again.");
    }
    await supabaseApiRequest(path, options, { expectedUserId: userId });
  }

  async function saveRadar(radar) {
    if (isSavingRadar) return;
    const owner = hydratedUserIdRef.current;
    const savedRadar = { ...radar, isActive: radar.isActive !== false };
    setRadarSaveError("");
    setIsSavingRadar(true);
    try {
      await persist("/api/radars", { method: "POST", body: JSON.stringify(savedRadar) });
    } catch (error) {
      console.error("Couldn’t save the radar:", error);
      setRadarSaveError(`Couldn’t save your radar. ${error instanceof Error ? error.message : ""}`.trim());
      setIsSavingRadar(false);
      return;
    }
    setIsSavingRadar(false);
    if (hydratedUserIdRef.current !== owner) return;

    setRadars((current) => current.some((item) => item.id === savedRadar.id)
      ? current.map((item) => item.id === savedRadar.id ? savedRadar : item)
      : [savedRadar, ...current]);
    setEditingRadar(null);
    setIsModalOpen(false);
  }

  async function removeRadar(id) {
    if (pendingRemovalsRef.current.has(id)) return;
    pendingRemovalsRef.current.add(id);
    const owner = hydratedUserIdRef.current;
    try {
      await persist(`/api/radars?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    } catch (error) {
      reportError("Couldn’t delete that radar.", error);
      return;
    } finally {
      pendingRemovalsRef.current.delete(id);
    }
    if (hydratedUserIdRef.current !== owner) return;

    setRadars((current) => current.filter((item) => item.id !== id));
    setNotifications((current) => current.filter((item) => item.radarId !== id));
    setMatches((current) => current.filter((item) => item.radarId !== id));
    setActiveRadarFilter((current) => (current === id ? null : current));
  }

  async function markAllRead() {
    const owner = hydratedUserIdRef.current;
    try {
      await persist("/api/notifications", {
        method: "PATCH",
        body: JSON.stringify({ markAll: true }),
      });
    } catch (error) {
      reportError("Couldn’t mark your alerts as read.", error);
      return;
    }
    if (hydratedUserIdRef.current !== owner) return;
    setNotifications((current) => current.map((item) => ({ ...item, read: true })));
  }

  async function clearNotifications() {
    const owner = hydratedUserIdRef.current;
    try {
      await persist("/api/notifications", { method: "DELETE" });
    } catch (error) {
      reportError("Couldn’t clear your alerts.", error);
      return;
    }
    if (hydratedUserIdRef.current !== owner) return;
    setNotifications([]);
  }

  // Marks read instantly and rolls back if Supabase rejects the update.
  async function markNotificationRead(id) {
    const notification = notifications.find((item) => item.id === id);
    if (!notification || notification.read) return;
    const owner = hydratedUserIdRef.current;
    setNotifications((current) => current.map((item) => item.id === id ? { ...item, read: true } : item));
    if (!isSupabaseConfigured || !notification.dbId) return;

    try {
      await persist("/api/notifications", {
        method: "PATCH",
        body: JSON.stringify({ ids: [notification.dbId] }),
      });
    } catch (error) {
      if (hydratedUserIdRef.current === owner) {
        setNotifications((current) => current.map((item) => item.id === id ? { ...item, read: false } : item));
      }
      reportError("Couldn’t mark that alert as read.", error);
    }
  }

  /* ----- Accounts ----- */

  async function handleSignUp(email, password) {
    const client = getSupabaseClient();
    if (!client) throw new Error("Accounts aren’t available because Supabase isn’t configured.");

    const session = await getSupabaseSession();
    if (session?.user?.is_anonymous) {
      // Upgrading the guest in place keeps the same user_id, so every radar stays attached.
      const { data, error } = await client.auth.updateUser({ email, password });
      if (error) throw error;
      setAuthUser(data.user);
      const awaitingConfirmation = !data.user?.email || Boolean(data.user?.new_email);
      if (awaitingConfirmation) {
        return {
          notice: `Check ${email} for a confirmation link. Your radars are already saved and will stay attached once you confirm.`,
        };
      }
      setStatusMessage(`Account created. Your radars are now synced to ${data.user.email}.`);
      return null;
    }

    // No guest session to upgrade: create a standalone account and load it.
    transitionRef.current = true;
    try {
      const { data, error } = await client.auth.signUp({ email, password });
      if (error) throw error;
      if (!data.session) {
        return { notice: `Check ${email} for a confirmation link, then sign in.` };
      }
      generationRef.current += 1;
      hydratedUserIdRef.current = null;
      setStorageScope(null);
      setIsInitialLoading(true);
      const loaded = await loadAndApply({});
      if (loaded) {
        setStatusMessage(`Account created. Welcome, ${data.user.email}.`);
        setRefreshNonce((value) => value + 1);
      }
      return null;
    } finally {
      transitionRef.current = false;
    }
  }

  async function handleSignIn(email, password) {
    const client = getSupabaseClient();
    if (!client) throw new Error("Accounts aren’t available because Supabase isn’t configured.");

    // Remember which guest (if any) is on screen so only that guest's browser cache is wiped.
    const guestSession = await getSupabaseSession();
    const guestUserId = guestSession?.user?.is_anonymous ? guestSession.user.id : null;

    // Our own load below replaces the SIGNED_IN listener's reload, so mute it first.
    transitionRef.current = true;
    try {
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error) throw error;

      // Guest data stays separate from the account: nothing is copied, merged or seeded.
      // Drop the in-memory guest state and the guest's browser cache.
      generationRef.current += 1;
      hydratedUserIdRef.current = null;
      setStorageScope(null);
      if (guestUserId && guestUserId !== data.user.id) clearLocalCache(guestUserId);
      clearLegacyCache();
      setRadars([]);
      setNotifications([]);
      setMatches([]);
      setActiveRadarFilter(null);
      setNotificationFilter("all");
      setIsInitialLoading(true);

      // Load strictly what Supabase already holds for this user id.
      const loaded = await loadAndApply({ allowSeeding: false });
      if (loaded) {
        setStatusMessage(`Signed in as ${data.user.email}.`);
        setRefreshNonce((value) => value + 1);
      }
      return null;
    } finally {
      transitionRef.current = false;
    }
  }

  async function handleSignOut() {
    const client = getSupabaseClient();
    if (!client || isAuthBusy) return;
    setIsAuthBusy(true);
    const previousUserId = hydratedUserIdRef.current;
    transitionRef.current = true;

    try {
      const { error } = await client.auth.signOut();
      if (error) throw error;
    } catch (error) {
      transitionRef.current = false;
      // The session may or may not still be valid; resync with whatever remains.
      await hydrateCurrentSession({ runCheck: false });
      reportError("Couldn’t sign out.", error);
      setIsAuthBusy(false);
      return;
    }

    try {
      generationRef.current += 1;
      hydratedUserIdRef.current = null;
      setStorageScope(null);
      if (previousUserId) clearLocalCache(previousUserId);
      clearLegacyCache();

      setIsDrawerOpen(false);
      setPreviewItem(null);
      setAuthUser(null);
      setRadars([]);
      setNotifications([]);
      setMatches([]);
      setActiveRadarFilter(null);
      setNotificationFilter("all");
      setIsInitialLoading(true);

      // Start a fresh guest. loadAndApply seeds default radars only into that new guest,
      // and an untouched default set is never migrated on the next sign-in.
      const loaded = await loadAndApply({});
      if (loaded) {
        setStatusMessage("Signed out. You’re browsing as a guest.");
        setRefreshNonce((value) => value + 1);
      }
    } finally {
      transitionRef.current = false;
      setIsAuthBusy(false);
    }
  }

  function selectRadar(radar) {
    setActiveRadarFilter(radar.id);
    setActiveTab("Discover Feed");
  }

  function openPreview(item, playTrailer = false) {
    autoPlayTrailerRef.current = playTrailer;
    setPreviewItem(item);
  }

  function closePreview() {
    autoPlayTrailerRef.current = false;
    setIsTrailerPlaying(false);
    setPreviewItem(null);
  }

  function openNotificationFromDrawer(item) {
    markNotificationRead(item.id);
    setIsDrawerOpen(false);
    openPreview(item);
  }

  async function checkForMatches({ initialLoad = false, force = false } = {}) {
    if (isChecking && !force) return;
    if (!radars.length) {
      setMatches([]);
      setIsInitialLoading(false);
      return;
    }

    const generation = generationRef.current;
    const isStale = () => generation !== generationRef.current;
    const owner = hydratedUserIdRef.current;
    setIsChecking(true);
    if (initialLoad) setIsInitialLoading(true);
    setApiError("");
    setStatusMessage("");
    const accountEmail = isSignedIn ? authUser?.email || null : null;
    try {
      async function fetchDirectMatches() {
        return Promise.all(radars.filter((radar) => radar.isActive !== false).map(async (radar) => {
          const query = new URLSearchParams({
            format: radar.format,
            genres: radar.genres.join(","),
            withoutGenres: radar.excludedGenres.join(","),
            tags: radar.tags.join(","),
            minRating: String(radar.minRating),
          });
          const response = await fetch(`/api/discover?${query}`);
          const data = await response.json();
          if (!response.ok) throw new Error(data.error || "Could not check TMDB for new matches.");
          return { radar, results: data.results || [] };
        }));
      }

      let data;
      if (persistenceMode === "supabase") {
        try {
          data = await supabaseApiRequest("/api/radar-check", {
            method: "POST",
            body: JSON.stringify({ radars, email: accountEmail }),
          }, { expectedUserId: owner });
        } catch (error) {
          if (isStale()) return;
          // A failed radar check says nothing about whether saving works, so the sync
          // mode is left alone. Matches are shown, but no unsynced alerts are created.
          console.error("Supabase radar check failed; showing live matches without saving alerts:", error);
          setPersistenceWarning(`The radar check couldn’t reach the server, so these matches are shown without saving alerts. ${error instanceof Error ? error.message : ""}`.trim());
          data = { mode: "direct", matches: await fetchDirectMatches() };
        }
      } else if (isSupabaseConfigured) {
        data = { mode: "direct", matches: await fetchDirectMatches() };
      } else {
        const response = await fetch("/api/radar-check", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ radars, email: accountEmail }),
        });
        data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not run the radar check.");
      }
      if (isStale()) return;

      const responses = data.matches || [];
      const perRadarMatches = responses.map(({ radar, results }) =>
        results.slice(0, MAX_RESULTS_PER_RADAR)
          .map((item) => feedMatchFromResult(radar, item))
          .filter((item) => item.posterUrl),
      );
      setMatches(interleaveByRadar(perRadarMatches));
      if (initialLoad && responses.length) {
        const mostMatchesRadar = [...responses]
          .sort((a, b) => b.results.length - a.results.length)[0]?.radar;
        if (mostMatchesRadar) setActiveRadarFilter(mostMatchesRadar.id);
      }

      if (data.mode === "supabase") {
        const incoming = (data.newNotifications || [])
          .map((item) => normalizeNotification(item, radars))
          .filter(Boolean);
        setNotifications((current) => deduplicateNotifications([...incoming, ...current], radars));
        setStatusMessage(data.queuedCount
          ? `${data.queuedCount} new match${data.queuedCount === 1 ? "" : "es"} queued for the single digest email.`
          : "All caught up — no new matches found.");
      } else if (data.mode === "direct") {
        setStatusMessage("Showing live matches only. New alerts weren’t saved because your account isn’t connected.");
      } else {
        const incoming = responses.flatMap(({ radar, results }) =>
          results.slice(0, MAX_RESULTS_PER_RADAR).map((item) => notificationFromResult(radar, item)),
        ).filter(Boolean);
        const freshCount = countNewNotifications(notifications, incoming);
        setNotifications((current) => deduplicateNotifications([...incoming, ...current], radars));
        setStatusMessage(freshCount
          ? `${freshCount} new match${freshCount === 1 ? "" : "es"} found and saved locally.`
          : "All caught up — no new matches found.");
      }
    } catch (error) {
      if (isStale()) return;
      console.error("Could not check for new matches:", error);
      setApiError(`${error instanceof Error ? error.message : "TMDB is unavailable."} Live matches could not be loaded.`);
    } finally {
      if (!isStale()) {
        setIsChecking(false);
        if (initialLoad) setIsInitialLoading(false);
      }
    }
  }

  checkForMatchesRef.current = checkForMatches;

  useEffect(() => {
    if (!radarsLoaded || initialFetchStartedRef.current) return;
    initialFetchStartedRef.current = true;
    checkForMatchesRef.current?.({ initialLoad: true });
  }, [radarsLoaded]);

  // Re-run the radar check after sign in / sign out / reload, once the fresh account has rendered.
  useEffect(() => {
    if (!refreshNonce) return;
    checkForMatchesRef.current?.({ initialLoad: true, force: true });
  }, [refreshNonce]);

  const openNotifications = () => {
    setIsDrawerOpen(true);
  };

  const navItems = [
    { label: "My Radars", value: "My Radars" },
    { label: "Discover Feed", value: "Discover Feed" },
    { label: "Notifications", value: "notifications" },
  ];
  const spotlightImage = spotlightMatch?.backdropUrl || spotlightMatch?.backdrop || spotlightMatch?.posterUrl || spotlightMatch?.poster;
  const spotlightStyle = spotlightImage
    ? { backgroundImage: `linear-gradient(90deg, #0b0d12 0%, rgba(11,13,18,.94) 27%, rgba(11,13,18,.62) 57%, rgba(11,13,18,.2) 100%), linear-gradient(0deg, #0b0d12 0%, transparent 42%), url("${spotlightImage}")` }
    : undefined;

  return (
    <main className="min-h-screen app-shell">
      <header className="site-header">
        <a className="brand" href="#" onClick={() => setActiveTab("My Radars")}>
          <span className="brand-mark"><FaCirclePlay /></span>
          <span>reel<span className="brand-light">radar</span></span>
          <span className="brand-period">.</span>
        </a>
        <nav className="main-nav" aria-label="Main navigation">
          {navItems.map((item) => (
            <button
              className={activeTab === item.value ? "nav-link active" : "nav-link"}
              key={item.value}
              onClick={() => setActiveTab(item.value)}
            >
              {item.label}
              {item.value === "notifications" && unreadCount > 0 && <span className="nav-count">{unreadCount}</span>}
            </button>
          ))}
        </nav>
        <div className="header-actions">
          {isSupabaseConfigured && (isSignedIn ? (
            <>
              <span
                className="hidden max-w-[220px] items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-white/85 md:inline-flex"
                title={authUser.email}
              >
                <FaUser className="shrink-0" />
                <span className="truncate">{authUser.email}</span>
              </span>
              <button className="secondary-button" disabled={isAuthBusy} onClick={handleSignOut}>
                {isAuthBusy ? <FaArrowRotateRight className="spin" /> : <FaRightFromBracket />}
                <span>{isAuthBusy ? "Signing out…" : "Sign Out"}</span>
              </button>
            </>
          ) : (
            <>
              <span
                className="hidden items-center gap-2 rounded-full border border-amber-300/30 bg-amber-300/10 px-3 py-1.5 text-xs font-semibold text-amber-200 md:inline-flex"
                title={pendingEmail ? `Confirmation sent to ${pendingEmail}` : "Your radars are saved to a guest account"}
              >
                <FaUserSecret className="shrink-0" />
                {pendingEmail ? "Confirm your email" : "Guest Mode"}
              </span>
              <button className="secondary-button" onClick={() => setIsAuthModalOpen(true)}>
                <FaCloudArrowUp /> <span>Sign In / Sync Account</span>
              </button>
            </>
          ))}
          <button className="header-bell" aria-label={`Notifications, ${unreadCount} unread`} onClick={openNotifications}>
            <FaBell />
            {unreadCount > 0 && <span className="bell-dot" />}
          </button>
          <button className="primary-button header-create" onClick={() => setIsModalOpen(true)}>
            <FaPlus /> <span>Create Interest</span>
          </button>
        </div>
      </header>

      <div className="page-wrap">
        {(apiError || persistenceWarning) && (
          <div className="api-notice" role="status">
            <span>{apiError || persistenceWarning}</span>
            {isSupabaseConfigured && persistenceMode !== "supabase" && (
              <button className="secondary-button" disabled={isSyncing} onClick={retrySync}>
                <FaArrowRotateRight className={isSyncing ? "spin" : ""} /> {isSyncing ? "Retrying…" : "Retry sync"}
              </button>
            )}
            <button onClick={() => { setApiError(""); setPersistenceWarning(""); }} aria-label="Dismiss message"><FaXmark /></button>
          </div>
        )}
        {statusMessage && <div className="caught-up-notice" role="status">{statusMessage}</div>}

        {activeTab !== "notifications" && (
          isInitialLoading ? (
            <section className="spotlight spotlight-loading" aria-label="Loading live matches" aria-busy="true">
              <div className="spotlight-content">
                <span className="skeleton-line skeleton-eyebrow" />
                <span className="skeleton-line skeleton-title" />
                <span className="skeleton-line skeleton-meta" />
                <span className="skeleton-line skeleton-copy" />
                <span className="skeleton-line skeleton-copy short" />
                <span className="skeleton-line skeleton-action" />
              </div>
              <div className="hero-stats">
                <div className="hero-stat"><span className="stat-icon"><FaSliders /></span><b>{radars.length}</b><small>Active Radars</small></div>
                <div className="hero-stat"><span className="stat-icon"><FaRegClock /></span><b>—</b><small>Coming Soon</small></div>
                <div className="hero-stat"><span className="stat-icon"><FaBell /></span><b>{unreadCount}</b><small>Unread Alerts</small></div>
              </div>
            </section>
          ) : spotlightMatch ? (
            <section className="spotlight" style={spotlightStyle}>
              <div className="spotlight-content">
                <p className="eyebrow"><span className="eyebrow-dot" /> {activeTab === "Discover Feed" ? "PICKED FOR YOUR RADARS" : "YOUR NEXT GREAT WATCH"}</p>
                <span className="match-score"><FaWandMagicSparkles /> 96% Radar Match</span>
                <h1>{spotlightMatch.title}</h1>
                <div className="spotlight-meta">
                  <span className="spotlight-date"><FaCalendar /> {formatDate(spotlightMatch.release_date)}</span>
                  <span className="spotlight-rating"><FaStar /> {Number(spotlightMatch.vote_average || 0).toFixed(1)}</span>
                  <span className="spotlight-type">{mediaLabel(spotlightMatch.media_type)}</span>
                </div>
                <p className="spotlight-synopsis">{spotlightMatch.overview || "A new story is finding its way to your watchlist. Your radars are keeping an eye on it."}</p>
                <div className="spotlight-actions">
                  <span className="hero-alert"><FaCheck /> Alert Active</span>
                  <button className="preview-button" onClick={() => openPreview(spotlightMatch)}><FaCirclePlay /> Preview Details</button>
                </div>
              </div>
              <div className="hero-stats">
                <div className="hero-stat"><span className="stat-icon"><FaSliders /></span><b>{radars.length}</b><small>Active Radars</small></div>
                <div className="hero-stat"><span className="stat-icon"><FaRegClock /></span><b>{allFeedMatches.length}</b><small>Coming Soon</small></div>
                <div className="hero-stat"><span className="stat-icon"><FaBell /></span><b>{unreadCount}</b><small>Unread Alerts</small></div>
              </div>
            </section>
          ) : (
            <section className="spotlight spotlight-empty">
              <div className="spotlight-content">
                <p className="eyebrow"><span className="eyebrow-dot" /> YOUR NEXT GREAT WATCH</p>
                <h1>No live matches just yet</h1>
                <p className="spotlight-synopsis">We couldn’t find artwork-backed releases for your radars right now. Check again soon.</p>
                <button className="preview-button" onClick={() => checkForMatches()} disabled={isChecking}><FaArrowRotateRight className={isChecking ? "spin" : ""} /> Try again</button>
              </div>
            </section>
          )
        )}

        {activeTab === "notifications" ? (
          <section className="content-section notification-center">
            <div className="notification-center-heading">
              <div>
                <p className="eyebrow"><span className="eyebrow-dot" /> YOUR UPDATES</p>
                <h1>Notifications Center</h1>
                <p className="section-subtitle">A closer look at everything your radars have found.</p>
              </div>
              <div className="notification-bulk-actions">
                <button className="secondary-button" onClick={markAllRead} disabled={!unreadCount}><FaCheck /> Mark all as read</button>
                <button className="clear-all-button" onClick={clearNotifications} disabled={!notifications.length}><FaTrash /> Clear all</button>
                <button className="primary-button" onClick={() => checkForMatches()} disabled={isChecking || !radars.length}>
                  <FaArrowRotateRight className={isChecking ? "spin" : ""} /> {isChecking ? "Checking…" : "Run Radar Check Now"}
                </button>
              </div>
            </div>
            <div className="notification-filters" aria-label="Filter notifications">
              <button className={notificationFilter === "all" ? "filter-pill active" : "filter-pill"} onClick={() => setNotificationFilter("all")}>All Alerts <span>{notifications.length}</span></button>
              <button className={notificationFilter === "unread" ? "filter-pill active" : "filter-pill"} onClick={() => setNotificationFilter("unread")}>Unread <span>{unreadCount}</span></button>
              {radars.map((radar) => (
                <button className={notificationFilter === `radar:${radar.id}` ? "filter-pill active radar-filter" : "filter-pill radar-filter"} key={radar.id} onClick={() => setNotificationFilter(`radar:${radar.id}`)}>
                  <i style={{ backgroundColor: radar.color || "#e11d48" }} /> {radar.name}
                </button>
              ))}
            </div>
            <div className="notification-center-list">
              {filteredNotifications.length ? filteredNotifications.map((item) => (
                <NotificationCard
                  item={item}
                  key={item.id}
                  onMarkRead={() => markNotificationRead(item.id)}
                  onPreview={() => openPreview(item)}
                />
              )) : <EmptyState title={notificationFilter === "unread" ? "You’re all caught up" : "No alerts here yet"} copy="Check for new matches to see what your radars have found." />}
            </div>
          </section>
        ) : (
          <>
            {activeTab === "My Radars" && (
              <section className="content-section radar-section">
                <div className="section-heading">
                  <div>
                    <div className="heading-with-count">
                      <h2>Your interest radars</h2>
                      <span className="count-pill">{radars.length}</span>
                    </div>
                    <p className="section-subtitle">Every radar is tuned to your kind of story.</p>
                  </div>
                  <div className="section-actions">
                    <label className="search-box">
                      <FaMagnifyingGlass />
                      <input aria-label="Search radars" onChange={(event) => setSearch(event.target.value)} placeholder="Find a radar" value={search} />
                    </label>
                    <button className="text-link notification-center-link" onClick={() => setActiveTab("notifications")}>View notifications <FaArrowRight /></button>
                    <button className="primary-button" onClick={() => setIsModalOpen(true)}><FaPlus /> New radar</button>
                  </div>
                </div>

                {visibleRadars.length ? (
                  <div className="radar-grid">
                    {visibleRadars.map((radar, index) => (
                      <article
                        className="radar-card"
                        key={radar.id}
                        onClick={() => selectRadar(radar)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            selectRadar(radar);
                          }
                        }}
                        role="group"
                        tabIndex={0}
                        style={{ "--radar-accent": radar.color || "#e11d48" }}
                        aria-label={`Show matches for ${radar.name}`}
                      >
                        <div className={`radar-card-art art-${index % 4}`}>
                          <div className="radar-orbit orbit-one" /><div className="radar-orbit orbit-two" />
                          <span className="radar-art-icon">{radar.format === "movie" ? <FaFilm /> : radar.format === "tv" ? <FaTv /> : <FaCirclePlay />}</span>
                          <span className="radar-format">{mediaLabel(radar.format)}</span>
                          <div className="radar-card-actions">
                            <button className="radar-menu" aria-label={`Edit ${radar.name}`} onClick={(event) => { event.stopPropagation(); setEditingRadar(radar); setIsModalOpen(true); }} onKeyDown={(event) => event.stopPropagation()}><FaPen /></button>
                            <button className="radar-menu delete" aria-label={`Delete ${radar.name}`} onClick={(event) => { event.stopPropagation(); removeRadar(radar.id); }} onKeyDown={(event) => event.stopPropagation()}><FaTrash /></button>
                          </div>
                        </div>
                        <div className="radar-card-body">
                          <div className="flex items-start justify-between gap-3">
                            <div className="radar-name-wrap"><h3>{radar.name}</h3></div>
                            <span className="radar-rating"><FaStar /> {Number(radar.minRating).toFixed(1)}+</span>
                          </div>
                          <div className="radar-genre-list">
                            {radar.genres.length ? radar.genres.map((id) => GENRES.find((genre) => genre.id === id)?.name).filter(Boolean).map((genre) => <span className="genre-pill" key={genre}>{genre}</span>) : <span className="genre-pill">All genres</span>}
                            {radar.excludedGenres?.map((id) => GENRES.find((genre) => genre.id === id)?.name).filter(Boolean).slice(0, 1).map((genre) => <span className="genre-pill excluded" key={`exclude-${genre}`}>− {genre}</span>)}
                          </div>
                          <div className="radar-card-bottom">
                            <span className="match-indicator"><i /> Watching</span>
                            <span className="radar-arrow"><FaArrowRight /></span>
                          </div>
                        </div>
                      </article>
                    ))}
                    <button className="add-radar-card" onClick={() => setIsModalOpen(true)}>
                      <span className="add-radar-icon"><FaPlus /></span>
                      <span><b>Make room for more</b><small>Create a radar for your next obsession.</small></span>
                      <FaArrowRight className="add-radar-arrow" />
                    </button>
                  </div>
                ) : <EmptyState title="No radars found" copy="Try a different search or create a new interest radar." />}
              </section>
            )}

            <section className="content-section feed-section" id="discover-feed" ref={feedRef}>
              <div className="section-heading feed-heading">
                <div><p className="eyebrow">FRESH ON YOUR FREQUENCY</p><h2>Coming into focus</h2><p className="section-subtitle">A few things we think you’ll want to know about.</p></div>
                {activeTab !== "Discover Feed" && (
                  <button className="text-link" onClick={() => setActiveTab("Discover Feed")}>Explore discover feed <FaArrowRight /></button>
                )}
              </div>
              {activeRadarFilter && currentRadarFilter && (
                <div className="radar-filter-banner">
                  <span>Showing matches for: <b>{currentRadarFilter.name}</b></span>
                  <button onClick={() => setActiveRadarFilter(null)}>Clear Filter <FaXmark /></button>
                </div>
              )}
              <div className="title-grid">
                {isInitialLoading ? Array.from({ length: 8 }, (_, index) => (
                  <div className="poster-skeleton-card" key={`poster-skeleton-${index}`} aria-hidden="true">
                    <div className="poster-skeleton" />
                    <span className="skeleton-line" />
                    <span className="skeleton-line short" />
                  </div>
                )) : filteredMatches.length ? filteredMatches.map((item, index) => (
                  <TitleCard
                    item={item}
                    index={index}
                    key={item.id}
                    onPreview={() => openPreview(item)}
                    onWatchTrailer={() => openPreview(item, true)}
                  />
                )) : <EmptyState title="No matches for this radar yet" copy="Check for new matches and we’ll let you know when something fits." />}
              </div>
            </section>

            <section className="check-banner">
              <div className="check-banner-art"><span>✦</span><span>✳</span><span>✦</span></div>
              <div className="check-banner-copy"><p className="eyebrow">DON’T MISS A THING</p><h2>Anything new on your radar?</h2><p>We’ll check your interests and surface anything worth a watch.</p></div>
              <button className="primary-button" disabled={isChecking || !radars.length} onClick={() => checkForMatches()}>
                {isChecking ? <FaArrowRotateRight className="spin" /> : <FaWandMagicSparkles />}
                {isChecking ? "Checking your radars…" : "Run Radar Check Now"}
              </button>
            </section>
          </>
        )}

        <footer className="page-footer"><span>Made for people who love a good story.</span><span>Powered by your taste <span className="footer-spark">✳</span></span></footer>
      </div>

      {isModalOpen && (
        <InterestModal
          key={editingRadar?.id || "new"}
          radar={editingRadar}
          isSaving={isSavingRadar}
          saveError={radarSaveError}
          onClose={() => { setIsModalOpen(false); setEditingRadar(null); setRadarSaveError(""); }}
          onSave={saveRadar}
        />
      )}

      {isAuthModalOpen && (
        <AuthModal
          isAnonymous={!isSignedIn}
          onClose={() => setIsAuthModalOpen(false)}
          onSignIn={handleSignIn}
          onSignUp={handleSignUp}
        />
      )}

      {previewItem && (
        <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && closePreview()}>
          <section className="preview-modal" aria-labelledby="preview-title" role="dialog" aria-modal="true">
            <div className="preview-art" style={posterStyle(previewItem, 0)}>
              {isTrailerPlaying && trailerKey && (
                <iframe
                  src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(trailerKey)}?autoplay=1&rel=0`}
                  title={`${previewItem.title} trailer`}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              )}
            </div>
            <div className="preview-details">
              <button className="icon-button preview-close" onClick={closePreview} aria-label="Close preview"><FaXmark /></button>
              <p className="eyebrow"><span className="eyebrow-dot" /> RADAR MATCH</p>
              <h2 id="preview-title">{previewItem.title}</h2>
              <div className="spotlight-meta">
                <span className="spotlight-date"><FaCalendar /> {formatDate(previewItem.release_date || previewItem.releaseDate)}</span>
                <span className="spotlight-rating"><FaStar /> {Number(previewItem.vote_average ?? previewItem.rating ?? 0).toFixed(1)}</span>
                <span className="spotlight-type">{mediaLabel(previewItem.media_type || previewItem.mediaType)}</span>
                {getGenreNames(previewItem).map((genre) => <span className="preview-genre-pill" key={genre}>{genre}</span>)}
              </div>
              <p className="preview-synopsis">{previewItem.overview || "Keep this title on your radar. We’ll let you know when there’s more to see."}</p>
              <div className="preview-match">
                <FaWandMagicSparkles /> Matched by <b>{previewItem.matchedRadars?.length ? previewItem.matchedRadars.join(", ") : previewItem.radar || "your interest radars"}</b>
              </div>
              {trailerError && <p className="trailer-error" role="status">{trailerError}</p>}
              <div className="preview-actions">
                {isTrailerLoading ? (
                  <button className="primary-button trailer-button" disabled>
                    <FaCirclePlay /> Finding Trailer…
                  </button>
                ) : trailerKey ? (
                  <button className="primary-button trailer-button" onClick={() => setIsTrailerPlaying((playing) => !playing)}>
                    <FaCirclePlay /> {isTrailerPlaying ? "Hide Trailer" : "Watch Trailer"}
                  </button>
                ) : (
                  <a
                    className="primary-button trailer-button"
                    href={`https://www.youtube.com/results?search_query=${encodeURIComponent(`${previewItem.title} official trailer`)}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <FaMagnifyingGlass /> Search Trailer on YouTube
                  </a>
                )}
                <button className="secondary-button preview-done" onClick={closePreview}>Close</button>
              </div>
            </div>
          </section>
        </div>
      )}

      {isDrawerOpen && (
        <div className="drawer-backdrop" onMouseDown={(event) => event.target === event.currentTarget && setIsDrawerOpen(false)}>
          <aside className="notification-drawer" aria-label="Notifications">
            <div className="drawer-header">
              <div><p className="eyebrow">YOUR UPDATES</p><h2>Notifications {unreadCount > 0 && <span className="drawer-count">{unreadCount}</span>}</h2></div>
              <button className="icon-button" aria-label="Close notifications" onClick={() => setIsDrawerOpen(false)}><FaXmark /></button>
            </div>
            <div className="drawer-tools">
              <span>{notifications.length ? `${notifications.length} recent alerts` : "Nothing new just yet"}</span>
              {unreadCount > 0 && <button onClick={markAllRead}>Mark all as read</button>}
            </div>
            <div className="notification-list">
              {notifications.length ? notifications.map((item) => (
                <NotificationRow item={item} key={item.id} onOpen={() => openNotificationFromDrawer(item)} />
              )) : (
                <div className="drawer-empty"><span className="empty-bell"><FaBell /></span><h3>Quiet for now</h3><p>When a story matches your taste, you’ll find it here.</p><button className="secondary-button" disabled={isChecking || !radars.length} onClick={() => checkForMatches()}><FaArrowRotateRight className={isChecking ? "spin" : ""} /> Check for matches</button></div>
              )}
            </div>
            <button className="drawer-check-button" onClick={() => checkForMatches()} disabled={isChecking || !radars.length}><FaArrowRotateRight className={isChecking ? "spin" : ""} /> {isChecking ? "Checking…" : "Check for New Matches"}</button>
          </aside>
        </div>
      )}
    </main>
  );
}

/* ---------- Cards and rows ---------- */

function TitleCard({ item, index, onPreview, onWatchTrailer }) {
  const posterUrl = item.posterUrl || item.poster || "";
  const [posterFailed, setPosterFailed] = useState(false);
  const radarLabel = item.radarLabel || item.radar;

  useEffect(() => {
    setPosterFailed(false);
  }, [posterUrl]);

  return (
    <article
      className="title-card"
      tabIndex={0}
      role="group"
      aria-label={`Preview ${item.title}`}
      onClick={onPreview}
      onKeyDown={(event) => {
        if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault();
          onPreview();
        }
      }}
    >
      <div className={`poster art-${index % 4}`}>
        {posterUrl && !posterFailed ? (
          <Image
            className="poster-image"
            src={posterUrl}
            alt=""
            fill
            sizes="(max-width: 700px) 50vw, 220px"
            unoptimized
            onError={() => setPosterFailed(true)}
          />
        ) : (
          <div className="poster-fallback">
            <span className="poster-fallback-icon">{item.media_type === "movie" ? <FaFilm /> : <FaTv />}</span>
            <strong>{item.title}</strong>
            <span className="poster-fallback-genre">{getGenreLabel(item)}</span>
          </div>
        )}
        <span className="poster-badge"><FaRegClock /> {getReleaseBadge(item.release_date)}</span>
        <span className="poster-rating"><FaStar /> {Number(item.vote_average || 0).toFixed(1)}</span>
        <div className="poster-action-overlay">
          <button type="button" onClick={(event) => { event.stopPropagation(); onPreview(); }}>
            <FaCirclePlay /> Preview Details
          </button>
          <button type="button" onClick={(event) => { event.stopPropagation(); onWatchTrailer(); }}>
            <FaCirclePlay /> Watch Trailer
          </button>
        </div>
        <div className="poster-overlay">
          {!posterFailed && posterUrl && <span className="poster-title">{item.title}</span>}
          <span className="poster-date">{formatDate(item.release_date)}</span>
          <span className="poster-radar">{radarLabel}</span>
        </div>
      </div>
      <div className="title-card-info">
        <div className="flex items-center justify-between gap-2"><h3>{item.title}</h3><span className="media-icon" title={mediaLabel(item.media_type)}>{item.media_type === "movie" ? <FaFilm /> : <FaTv />}</span></div>
        <p><FaCalendar /> {formatDate(item.release_date)} <span>·</span> <b>{radarLabel}</b></p>
      </div>
    </article>
  );
}

function NotificationCard({ item, onMarkRead, onPreview }) {
  const releaseDate = item.release_date || item.releaseDate;
  const mediaType = item.media_type || "movie";

  return (
    <article className={item.read ? "notification-card read" : "notification-card unread"}>
      <div className="notification-card-poster" style={item.poster ? { backgroundImage: `url("${item.poster.replace("/w200", "/w500")}")` } : undefined}>
        {!item.poster && <FaCirclePlay />}
        <span className="notification-card-rating"><FaStar /> {Number(item.vote_average || 0).toFixed(1)}</span>
      </div>
      <div className="notification-card-content">
        <div className="notification-card-topline">
          <span className="notification-card-type">{mediaLabel(mediaType)}</span>
          <span className="notification-time">{releaseDate ? formatDate(releaseDate) : "Release date TBA"} <i>·</i> {formatRelativeTime(item.createdAt)}</span>
        </div>
        <h2>{item.title}</h2>
        <p className="notification-card-description">{item.overview || item.message || "A new title matched your interests. Open the preview for more details."}</p>
        <div className="notification-card-footer">
          <span className="notification-radar-badge"><FaWandMagicSparkles /> {item.radar || "Interest Radar"}</span>
          <div className="notification-card-actions">
            <button className="notification-preview-button" onClick={onPreview}>Preview Details <FaArrowRight /></button>
            <button className="notification-read-button" onClick={onMarkRead} disabled={item.read}>
              {item.read ? <><FaCheck /> Read</> : <><FaCheck /> Mark Read</>}
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}

function NotificationRow({ item, onOpen }) {
  const message = item.message && item.message !== DEFAULT_NOTIFICATION_MESSAGE
    ? item.message
    : item.radar
      ? `New match on your ${item.radar} radar`
      : DEFAULT_NOTIFICATION_MESSAGE;
  const releaseDate = item.releaseDate || item.release_date;

  return (
    <article
      className={item.read ? "notification-row read" : "notification-row"}
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onOpen();
        }
      }}
      role="button"
      style={{ cursor: "pointer" }}
      tabIndex={0}
      aria-label={`Open ${item.title}`}
    >
      <div className="notification-thumb" style={item.poster ? { backgroundImage: `url("${item.poster}")` } : undefined}>
        {!item.poster && <FaCirclePlay />}
      </div>
      <div className="notification-copy">
        <div className="notification-title"><b>{item.title}</b>{!item.read && <i />}</div>
        <p>{message}</p>
        <small>
          <span>{releaseDate ? formatDate(releaseDate) : "Date TBA"}</span> · {formatRelativeTime(item.createdAt)}
        </small>
      </div>
      <FaChevronRight className="notification-chevron" />
    </article>
  );
}

function EmptyState({ title, copy }) {
  return <div className="empty-state"><span><FaMagnifyingGlass /></span><h3>{title}</h3><p>{copy}</p></div>;
}