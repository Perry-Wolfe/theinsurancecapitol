// Supabase client, signed-in account and server calls.
import { createClient } from '@supabase/supabase-js';

export const config = JSON.parse(document.getElementById('config').textContent);

export const supabase = createClient(config.supabaseUrl, config.supabaseKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
});

let profile = null;

export async function currentUser() {
  const { data } = await supabase.auth.getSession();
  return data.session ? data.session.user : null;
}

export async function loadProfile(force = false) {
  if (profile && !force) return profile;
  const user = await currentUser();
  if (!user) {
    profile = null;
    return null;
  }
  const { data, error } = await supabase.from('profiles').select('*').eq('id', user.id).single();
  if (error) throw error;
  profile = data;
  return profile;
}

export function clearProfile() {
  profile = null;
}

export function hasRole(role) {
  return Boolean(profile && profile.roles.includes(role));
}

export async function rpc(name, args = {}) {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw error;
  return data;
}

export async function must(query) {
  const { data, error } = await query;
  if (error) throw error;
  return data;
}

// Calls an edge function with the signed-in session.
export async function callFunction(name, body) {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (error) {
    let message = error.message;
    try {
      const detail = await error.context.json();
      if (detail && detail.error) message = detail.error;
    } catch (_) { /* keep the default message */ }
    throw new Error(message);
  }
  return data;
}

export async function upload(bucket, path, file, contentType) {
  const { error } = await supabase.storage.from(bucket).upload(path, file, {
    contentType: contentType || file.type || 'application/octet-stream',
    upsert: true,
  });
  if (error) throw error;
  return path;
}

export async function download(bucket, path) {
  const { data, error } = await supabase.storage.from(bucket).download(path);
  if (error) throw error;
  return data;
}

export async function objectUrl(bucket, path) {
  return URL.createObjectURL(await download(bucket, path));
}
