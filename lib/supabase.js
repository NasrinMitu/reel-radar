import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

let supabase;

export function getSupabaseClient() {
  if (!isSupabaseConfigured) return null;
  if (!supabase) {
    supabase = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
      },
    });
  }
  return supabase;
}

// Reads the stored session. It never creates one, so a request that is still in
// flight after sign-out can't silently spin up a brand-new guest account.
export async function getSupabaseSession() {
  const client = getSupabaseClient();
  if (!client) return null;
  const { data, error } = await client.auth.getSession();
  if (error) throw error;
  return data.session ?? null;
}

let pendingSession = null;

// Returns the current session, signing in anonymously only when there is none.
// Concurrent callers (for example React StrictMode's double effect run) share one
// request, so only a single anonymous user is created.
export function ensureSupabaseSession() {
  if (!pendingSession) {
    pendingSession = (async () => {
      const client = getSupabaseClient();
      if (!client) return null;

      let session = await getSupabaseSession();
      if (!session) {
        const { data, error } = await client.auth.signInAnonymously();
        if (error) throw error;
        session = data.session;
      }

      if (!session?.access_token) {
        throw new Error("Supabase did not return an authenticated session.");
      }
      return session;
    })().finally(() => {
      pendingSession = null;
    });
  }
  return pendingSession;
}

// Kept for backwards compatibility with older imports.
export async function getSupabaseAccessToken() {
  const session = await ensureSupabaseSession();
  return session?.access_token ?? null;
}

// Calls one of the app's API routes as the signed-in user.
// Pass { expectedUserId } so a write started for one account is refused if the
// session has since changed to another (sign-in, sign-out, or another tab).
export async function supabaseApiRequest(path, options = {}, { expectedUserId } = {}) {
  if (!isSupabaseConfigured) throw new Error("Supabase is not configured.");

  const session = await getSupabaseSession();
  if (!session?.access_token) {
    throw new Error("You’re not signed in to a Supabase session. Refresh the page and try again.");
  }
  if (expectedUserId && session.user?.id !== expectedUserId) {
    throw new Error("Your account changed while this request was starting. Please try again.");
  }

  const response = await fetch(path, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
      Authorization: `Bearer ${session.access_token}`,
    },
  });

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    throw new Error(data?.error || `Supabase request failed (${response.status}).`);
  }
  return data ?? {};
}
