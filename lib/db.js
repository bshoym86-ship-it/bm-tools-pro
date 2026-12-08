"use strict";
const { createClient } = require("@supabase/supabase-js");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");

// ─── Supabase client (lazy) ───────────────────────────────────────────────────
let _sb = null;
function sb() {
  if (!_sb) {
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_KEY;
    if (!url || !key) throw new Error("SUPABASE_URL أو SUPABASE_SERVICE_KEY مش موجود");
    _sb = createClient(url, key, { auth: { persistSession: false } });
  }
  return _sb;
}

// ─── Local fallback (no Supabase) ────────────────────────────────────────────
// Allows the tool to be tried out temporarily before Supabase is configured.
// Everything here lives in memory and is lost on restart, so it is only meant
// as a quick preview/test mode.
const _mem = {
  settings:       new Map(),
  sessions:       new Map(),
  profiles:       new Map(),
  accountDevices: new Map(),
};
function hasSupabase() {
  return !!(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_KEY);
}

// ─── Helpers ─────────────────────────────────────────────────────────────────
function hashPw(pw) {
  return crypto.createHash("sha256").update(String(pw)).digest("hex");
}
async function bcryptHash(pw)       { return bcrypt.hash(String(pw), 10); }
async function bcryptVerify(pw, h)  { return bcrypt.compare(String(pw), String(h)); }
function generateToken()            { return crypto.randomBytes(48).toString("hex"); }

// ─── Settings ─────────────────────────────────────────────────────────────────
async function getSetting(key) {
  if (!hasSupabase()) return _mem.settings.has(key) ? _mem.settings.get(key) : null;
  const { data } = await sb().from("bm_settings").select("value").eq("key", key).maybeSingle();
  return data?.value ?? null;
}
async function setSetting(key, value) {
  if (!hasSupabase()) { _mem.settings.set(key, value); return; }
  await sb().from("bm_settings").upsert({ key, value }, { onConflict: "key" });
}

// ─── Admin Auth ───────────────────────────────────────────────────────────────
async function adminLogin(password) {
  const hashed = hashPw(password);
  const stored = await getSetting("admin_password") || hashPw(process.env.ADMIN_PASSWORD || "admin123");
  if (hashed !== stored) return null;
  const token = generateToken();
  const exp   = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  await setSetting("admin_token",     token);
  await setSetting("admin_token_exp", exp);
  return token;
}
async function checkAdminToken(token) {
  if (!token) return false;
  const [stored, exp] = await Promise.all([getSetting("admin_token"), getSetting("admin_token_exp")]);
  return stored === token && exp && new Date(exp) > new Date();
}

// ─── Full Settings ────────────────────────────────────────────────────────────
async function getFullSettings() {
  const [relay, customRelays, enabledCountries, disabledCountries] = await Promise.all([
    getSetting("relay"), getSetting("custom_relays"),
    getSetting("enabled_countries"), getSetting("disabled_countries"),
  ]);
  return {
    relay:            relay            || { host: "pr.oxylabs.io", port: 7777, username: "", password: "" },
    customRelays:     customRelays     || {},
    enabledCountries: enabledCountries || [],
    disabledCountries:disabledCountries|| [],
  };
}
async function saveFullSettings({ relay, customRelays, enabledCountries, disabledCountries, newAdminPassword }) {
  const tasks = [];
  if (relay             !== undefined) tasks.push(setSetting("relay",              relay));
  if (customRelays      !== undefined) tasks.push(setSetting("custom_relays",      customRelays));
  if (enabledCountries  !== undefined) tasks.push(setSetting("enabled_countries",  enabledCountries));
  if (disabledCountries !== undefined) tasks.push(setSetting("disabled_countries", disabledCountries));
  if (newAdminPassword)                tasks.push(setSetting("admin_password",     hashPw(newAdminPassword)));
  await Promise.all(tasks);
}

// ─── Users ────────────────────────────────────────────────────────────────────
async function createUser({ email, password, name, expiry, active = true }) {
  const password_hash = await bcryptHash(password);
  const { data, error } = await sb().from("bm_users").insert({
    email: email.toLowerCase().trim(), password_hash,
    name: name || "", active, expiry: expiry || null,
  }).select().single();
  if (error) throw new Error(error.message);
  return data;
}

async function getUserByEmail(email) {
  const { data } = await sb().from("bm_users")
    .select("*").eq("email", email.toLowerCase().trim()).maybeSingle();
  return data || null;
}

async function getUserById(id) {
  const { data } = await sb().from("bm_users").select("*").eq("id", id).maybeSingle();
  return data || null;
}

async function listUsers() {
  if (!hasSupabase()) return [];
  const { data, error } = await sb().from("bm_users")
    .select("id,email,name,active,frozen,freeze_reason,expiry,device_fingerprint,last_active,last_ip,created_at,updated_at")
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return data || [];
}

async function updateUser(id, fields) {
  const allowed = ["name","active","frozen","freeze_reason","expiry","password_hash","device_fingerprint","last_active","last_ip"];
  const patch = { updated_at: new Date().toISOString() };
  for (const k of allowed) if (k in fields) patch[k] = fields[k];
  const { data, error } = await sb().from("bm_users").update(patch).eq("id", id).select().single();
  if (error) throw new Error(error.message);
  return data;
}

async function deleteUser(id) {
  await sb().from("bm_users").delete().eq("id", id);
}

async function resetUserDevice(id) {
  await Promise.all([
    updateUser(id, { device_fingerprint: null, frozen: false, freeze_reason: null }),
    sb().from("bm_sessions").delete().eq("user_id", id),
  ]);
}

async function freezeUser(id, reason) {
  await Promise.all([
    updateUser(id, { frozen: true, freeze_reason: reason || "جهاز مختلف" }),
    sb().from("bm_sessions").delete().eq("user_id", id),
  ]);
}

async function unfreezeUser(id) {
  await Promise.all([
    updateUser(id, { frozen: false, freeze_reason: null, device_fingerprint: null }),
    sb().from("bm_sessions").delete().eq("user_id", id),
  ]);
}

async function changeUserPassword(id, newPassword) {
  const password_hash = await bcryptHash(newPassword);
  await updateUser(id, { password_hash });
  await sb().from("bm_sessions").delete().eq("user_id", id); // force re-login
}

// Touch last_active (non-blocking, ignore errors)
function touchUser(userId, ip) {
  if (!hasSupabase()) return Promise.resolve();
  return sb().from("bm_users")
    .update({ last_active: new Date().toISOString(), last_ip: ip || null, updated_at: new Date().toISOString() })
    .eq("id", userId).then(() => {}).catch(() => {});
}

// ─── Sessions ─────────────────────────────────────────────────────────────────
async function createSession(userId, fingerprint, user = null) {
  const token      = generateToken();
  const expires_at = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  if (hasSupabase()) {
    try {
      const { error } = await sb().from("bm_sessions").insert({ user_id: userId, token, fingerprint, expires_at });
      if (!error) return token;
    } catch (_) { /* fall back to an in-memory session below */ }
  }
  _mem.sessions.set(token, {
    token, user_id: userId, fingerprint, expires_at,
    user: user || { id: userId, email: "", name: "", active: true },
  });
  return token;
}

async function verifySession(token, fingerprint) {
  if (!token) return { ok: false, reason: "no_token" };

  // In-memory session (temporary login / no Supabase configured)
  const local = _mem.sessions.get(token);
  if (local) {
    if (new Date(local.expires_at) < new Date()) {
      _mem.sessions.delete(token);
      return { ok: false, reason: "expired" };
    }
    return { ok: true, user: local.user, session: local };
  }

  if (!hasSupabase()) return { ok: false, reason: "not_found" };

  const { data: session } = await sb().from("bm_sessions")
    .select("*, bm_users(*)").eq("token", token).maybeSingle();

  if (!session)                              return { ok: false, reason: "not_found" };
  if (new Date(session.expires_at) < new Date()) return { ok: false, reason: "expired" };

  const user = session.bm_users;
  if (!user)        return { ok: false, reason: "user_not_found" };
  if (!user.active) return { ok: false, reason: "disabled" };
  if (user.frozen)  return { ok: false, reason: "frozen" };
  if (user.expiry && new Date(user.expiry) < new Date()) return { ok: false, reason: "expired" };

  // Fingerprint check
  if (fingerprint && user.device_fingerprint) {
    if (user.device_fingerprint !== fingerprint) {
      await freezeUser(user.id, "محاولة دخول من جهاز / متصفح مختلف");
      return { ok: false, reason: "device_changed" };
    }
  }

  return { ok: true, user, session };
}

async function deleteSession(token) {
  _mem.sessions.delete(token);
  if (hasSupabase()) await sb().from("bm_sessions").delete().eq("token", token);
}

async function cleanExpiredSessions() {
  for (const [token, s] of _mem.sessions) {
    if (new Date(s.expires_at) < new Date()) _mem.sessions.delete(token);
  }
  if (!hasSupabase()) return;
  await sb().from("bm_sessions").delete().lt("expires_at", new Date().toISOString());
}

// ─── Temporary env login ─────────────────────────────────────────────────────
// Set TEMP_LOGIN_EMAIL + TEMP_LOGIN_PASSWORD in .env (or the host env) to log
// in with those exact credentials. Meant for short-lived testing only.
function tempLoginConfig() {
  const email    = String(process.env.TEMP_LOGIN_EMAIL || "").trim().toLowerCase();
  const password = String(process.env.TEMP_LOGIN_PASSWORD || "");
  if (!email || !password) return null;
  return { email, password, name: process.env.TEMP_LOGIN_NAME || "Temporary User" };
}

async function tempLogin(cfg, fingerprint, ip) {
  let user = null;

  if (hasSupabase()) {
    try {
      user = await getUserByEmail(cfg.email);
      if (!user) {
        user = await createUser({ email: cfg.email, password: cfg.password, name: cfg.name, active: true });
      } else {
        // For this temporary account the env password is the source of truth.
        const patch = {};
        if (!await bcryptVerify(cfg.password, user.password_hash || "")) patch.password_hash = await bcryptHash(cfg.password);
        if (!user.active) { patch.active = true; }
        if (user.frozen)  { patch.frozen = false; patch.freeze_reason = null; }
        if (user.expiry)  { patch.expiry = null; }
        if (fingerprint)  { patch.device_fingerprint = fingerprint; }
        if (Object.keys(patch).length) user = await updateUser(user.id, patch);
      }
    } catch (_) { user = null; }
  }

  if (!user) {
    // No Supabase: create a stable in-memory identity for the test session.
    user = {
      id: "temp-" + cfg.email.replace(/[^a-z0-9]/g, ""),
      email: cfg.email,
      name: cfg.name,
      active: true,
    };
  }

  await touchUser(user.id, ip);
  const token = await createSession(user.id, fingerprint || "", user);
  return { ok: true, token, user: { id: user.id, email: user.email, name: user.name } };
}

// ─── Login ────────────────────────────────────────────────────────────────────
async function loginUser(email, password, fingerprint, ip) {
  const temp = tempLoginConfig();
  if (temp && String(email || "").trim().toLowerCase() === temp.email && String(password || "") === temp.password) {
    return tempLogin(temp, fingerprint, ip);
  }

  if (!hasSupabase()) return { ok: false, reason: "invalid_credentials" };

  const user = await getUserByEmail(email);
  if (!user) return { ok: false, reason: "invalid_credentials" };

  const ok = await bcryptVerify(password, user.password_hash);
  if (!ok) return { ok: false, reason: "invalid_credentials" };

  if (!user.active) return { ok: false, reason: "disabled" };
  if (user.frozen)  return { ok: false, reason: "frozen" };
  if (user.expiry && new Date(user.expiry) < new Date()) return { ok: false, reason: "expired" };

  // Fingerprint binding
  if (user.device_fingerprint) {
    if (user.device_fingerprint !== fingerprint) {
      await freezeUser(user.id, "محاولة دخول من جهاز / متصفح مختلف");
      return { ok: false, reason: "device_changed" };
    }
  } else if (fingerprint) {
    await updateUser(user.id, { device_fingerprint: fingerprint });
  }

  await updateUser(user.id, { last_active: new Date().toISOString(), last_ip: ip || null });
  const token = await createSession(user.id, fingerprint || "", user);
  return { ok: true, token, user: { id: user.id, email: user.email, name: user.name } };
}

// ─── User Profiles ────────────────────────────────────────────────────────────
async function getUserProfile(userId) {
  if (!hasSupabase()) return _mem.profiles.get(userId) || null;
  const { data } = await sb().from("bm_user_profiles").select("*").eq("user_id", userId).maybeSingle();
  return data || null;
}

async function saveUserProfile(userId, profile) {
  if (!hasSupabase()) {
    const row = { user_id: userId, proxy: profile.proxy || null, profile_name: profile.profileName || null };
    _mem.profiles.set(userId, row);
    return row;
  }
  const { data, error } = await sb().from("bm_user_profiles")
    .upsert({ user_id: userId, proxy: profile.proxy || null, profile_name: profile.profileName || null },
            { onConflict: "user_id" }).select().single();
  if (error) throw new Error(error.message);
  return data;
}

async function deleteUserProfile(userId) {
  _mem.profiles.delete(userId);
  if (!hasSupabase()) return;
  await sb().from("bm_user_profiles").delete().eq("user_id", userId);
}

// ─── Per-account device fingerprints ─────────────────────────────────────────
async function listAccountDevices(userId) {
  if (!hasSupabase()) {
    const out = {};
    for (const [k, row] of _mem.accountDevices) {
      if (row.user_id !== userId) continue;
      out[row.account_id] = { model: row.device_model, seed: row.device_seed, country: row.device_country || "" };
    }
    return out;
  }
  const { data, error } = await sb().from("bm_account_devices")
    .select("account_id,device_model,device_seed,device_country").eq("user_id", userId);
  if (error) throw new Error(error.message);
  const out = {};
  for (const row of data || []) {
    out[row.account_id] = {
      model: row.device_model,
      seed: row.device_seed,
      country: row.device_country || "",
    };
  }
  return out;
}

async function saveAccountDevice(userId, accountId, model, seed, country) {
  const row = {
    user_id: userId,
    account_id: String(accountId),
    device_model: String(model),
    device_seed: String(seed),
    device_country: country ? String(country).toUpperCase().slice(0, 2) : null,
    updated_at: new Date().toISOString(),
  };
  if (!hasSupabase()) {
    _mem.accountDevices.set(`${userId}\u0000${row.account_id}`, row);
    return;
  }
  const { error } = await sb().from("bm_account_devices").upsert(row, { onConflict: "user_id,account_id" });
  if (error) throw new Error(error.message);
}

async function deleteAccountDevice(userId, accountId) {
  _mem.accountDevices.delete(`${userId}\u0000${String(accountId)}`);
  if (!hasSupabase()) return;
  await sb().from("bm_account_devices").delete().eq("user_id", userId).eq("account_id", String(accountId));
}

module.exports = {
  hashPw,
  getSetting, setSetting,
  adminLogin, checkAdminToken,
  getFullSettings, saveFullSettings,
  createUser, getUserByEmail, getUserById, listUsers,
  updateUser, deleteUser, resetUserDevice, freezeUser, unfreezeUser, changeUserPassword,
  touchUser,
  createSession, verifySession, deleteSession, cleanExpiredSessions,
  loginUser,
  getUserProfile, saveUserProfile, deleteUserProfile,
  listAccountDevices, saveAccountDevice, deleteAccountDevice,
};
