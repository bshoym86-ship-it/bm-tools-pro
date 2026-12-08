"use strict";
const express = require("express");
const path    = require("path");
const fetch   = require("node-fetch");
const meta    = require("./lib/meta");
const db      = require("./lib/db");
const proxyLib= require("./lib/proxy");
const devices = require("./lib/devices");
const ads     = require("./lib/ads");
const isWorker = globalThis.__BM_WORKER__ === true;

// Load a local .env file when running with `npm start` (Node >= 22). The file
// is optional and never overrides variables that are already set in the
// environment (Railway / Cloudflare / shell).
if (!isWorker) {
  try {
    if (typeof process.loadEnvFile === "function") {
      process.loadEnvFile(path.join(__dirname, ".env"));
    }
  } catch (_) { /* .env not present — env vars come from the host */ }
}

const app = express();
app.set("trust proxy", true);
app.disable("x-powered-by");
app.use((req, res, next) => {
  const method = req.method || "GET";
  const contentType = String(req.headers["content-type"] || "").toLowerCase();
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(method) || !contentType.includes("application/json")) {
    req.body = req.body || {};
    return next();
  }
  let raw = "";
  let size = 0;
  req.setEncoding("utf8");
  req.on("data", (chunk) => {
    size += Buffer.byteLength(chunk);
    if (size > 2 * 1024 * 1024) {
      req.destroy();
      return;
    }
    raw += chunk;
  });
  req.on("end", () => {
    try {
      req.body = raw ? JSON.parse(raw) : {};
      next();
    } catch (_) {
      res.status(400).json({ error: "JSON غير صالح" });
    }
  });
  req.on("error", next);
});
if (!isWorker) {
  app.use(express.static(path.join(__dirname, "public"), {
    setHeaders(res, filePath) {
      if (filePath.endsWith(".html")) res.setHeader("Cache-Control", "no-store, must-revalidate");
    },
  }));
}

// Wrap handlers so async errors reach the error middleware instead of crashing the process
for (const method of ["get", "post", "put", "delete", "patch", "all"]) {
  const orig = app[method].bind(app);
  app[method] = (routePath, ...handlers) => orig(routePath, ...handlers.map(h =>
    typeof h === "function" && h.length < 4
      ? (req, res, next) => {
          try {
            const out = h(req, res, next);
            if (out && typeof out.catch === "function") out.catch(next);
          } catch (err) { next(err); }
        }
      : h
  ));
}

// Clean expired sessions every hour
if (!isWorker) setInterval(() => db.cleanExpiredSessions().catch(() => {}), 60 * 60 * 1000);

// ─── Helpers ─────────────────────────────────────────────────────────────────
function getClientIp(req) {
  return (req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.socket?.remoteAddress || null;
}

// User session middleware
async function requireUserAuth(req, res, next) {
  const token       = req.headers["x-session-token"];
  const fingerprint = req.headers["x-device-fingerprint"] || "";
  const check = await db.verifySession(token, fingerprint);
  if (!check.ok) {
    const msgs = {
      no_token:       "مش مسجل دخول",
      not_found:      "الجلسة منتهية — سجل دخول تاني",
      expired:        "الجلسة انتهت — سجل دخول تاني",
      disabled:       "الحساب متوقف — تواصل مع الأدمن",
      frozen:         "الحساب مجمّد — تواصل مع الأدمن",
      device_changed: "تم اكتشاف جهاز مختلف — الحساب اتجمّد تلقائياً",
      user_not_found: "الحساب مش موجود",
    };
    return res.status(401).json({ error: msgs[check.reason] || "غير مصرح", reason: check.reason });
  }
  db.touchUser(check.user.id, getClientIp(req)); // non-blocking
  req.sessionUser = check.user;
  next();
}

// Build the mobile fingerprint profile for this request. The tool owns this
// completely: model + seed + locale are chosen in the UI, and the profile is
// derived server-side so captured UA/fingerprint fields are never forwarded.
function deviceFromReq(req) {
  const d = (req.body && req.body.device) || {};
  // FIX: always prefer the seed from the request body (sent by the UI device
  // picker). Fall back to the authenticated user's id so every user gets a
  // stable, distinct fingerprint instead of sharing the generic "bm" default.
  // Using "bm" as the fallback caused all sessions without an explicit device
  // payload to produce the SAME fingerprint, so Meta saw identical browser
  // fingerprints across different accounts — a likely cause of rejections.
  const seed = d.seed
    || (req.sessionUser && req.sessionUser.id)
    || (req.body && req.body.auth && req.body.auth.user)
    || "bm";
  return devices.buildProfile({
    model: d.model,
    seed,
    country: d.country,
    locale: d.locale,
    account: d.account || (req.params && req.params.id) || "",
  });
}

// Meta token middleware (requires req.body.auth.token)
function requireMetaAuth(req, res, next) {
  if (!req.body?.auth?.token)
    return res.status(400).json({ error: "مفيش توكن Meta — الصق بيانات الحساب الأول" });
  req.auth = { ...req.body.auth, device: deviceFromReq(req) };
  next();
}

// Admin middleware
async function requireAdmin(req, res, next) {
  const token = req.headers["x-admin-token"] || req.body?.adminToken;
  if (!await db.checkAdminToken(token)) return res.status(401).json({ error: "غير مصرح" });
  next();
}

async function getAgentAsync(req) {
  const proxyConf = req.body?.proxy || { type: "none" };
  const settings  = await db.getFullSettings();
  return proxyLib.buildAgent(proxyConf, settings);
}

// ─── Health ───────────────────────────────────────────────────────────────────
app.get("/api/health", (req, res) => res.json({ ok: true }));

// ─── Admin panel route ────────────────────────────────────────────────────────
app.get("/admin", (req, res) => {
  res.setHeader("Cache-Control", "no-store, must-revalidate");
  res.sendFile(path.join(__dirname, "public", "admin.html"));
});

// ─── Public API ───────────────────────────────────────────────────────────────
app.get("/api/meta", (req, res) => {
  res.json({
    currencies: meta.CURRENCIES,
    tzNames: meta.TZ_NAMES,
    tzAr: meta.TZ_AR,
    objectives: Object.values(ads.OBJECTIVES).map((o) => ({
      key: o.key,
      label: o.label,
      needPost: !!o.story,
      needUrl: !!o.link,
      needPage: !!o.promotedPage,
    })),
  });
});

// ─── Device fingerprints ──────────────────────────────────────────────────────
app.get("/api/devices", (req, res) => {
  res.json({ devices: devices.list() });
});

// Preview is safe/public: it only derives a profile from user-chosen values.
app.post("/api/device/preview", (req, res) => {
  const d = (req.body && req.body.device) || req.body || {};
  const profile = devices.buildProfile({
    model: d.model,
    seed: d.seed,
    country: d.country,
    locale: d.locale,
    account: d.account,
  });
  res.json({ profile });
});

app.post("/api/devices/saved", requireUserAuth, async (req, res) => {
  try {
    res.json({ devices: await db.listAccountDevices(req.sessionUser.id) });
  } catch (e) {
    // Table may not be migrated yet — client keeps its localStorage copy.
    res.json({ devices: {}, warning: e.message });
  }
});

app.post("/api/devices/save", requireUserAuth, async (req, res) => {
  const { accountId, seed, country } = req.body || {};
  if (!accountId) return res.status(400).json({ error: "accountId مطلوب" });
  const model = devices.normalizeModel(String(req.body.model || ""));
  const safeSeed = String(seed || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
  if (!safeSeed) return res.status(400).json({ error: "seed مطلوب" });
  try {
    await db.saveAccountDevice(req.sessionUser.id, String(accountId).slice(0, 40), model, safeSeed, country);
    res.json({ ok: true, persisted: true });
  } catch (e) {
    res.json({ ok: true, persisted: false, warning: e.message });
  }
});

app.post("/api/devices/delete", requireUserAuth, async (req, res) => {
  const accountId = String(req.body?.accountId || "");
  if (!accountId) return res.status(400).json({ error: "accountId مطلوب" });
  try { await db.deleteAccountDevice(req.sessionUser.id, accountId); } catch (_) {}
  res.json({ ok: true });
});

// ─── Business info auto-fill (USA pool rotates, others via randomuser.me) ────
const USA_POOL = [
  { first: "Chauncey",   last: "Johnson",       s1: "10535 LEM TURNER RD", s2: "APT 1219", city: "Jacksonville", st: "FL", zip: "32218" },
  { first: "Marvin",     last: "Young",         s1: "2985 VICTOR ST",      s2: "",         city: "Shreveport",   st: "LA", zip: "71107" },
  { first: "Otis",       last: "Steele",        s1: "6920 GOLD LEAF CIR",  s2: "",         city: "Shreveport",   st: "LA", zip: "71109" },
  { first: "Kayla",      last: "Knickerbocker", s1: "85075 BEACON PT",     s2: "",         city: "Yulee",        st: "FL", zip: "32097" },
  { first: "Aliece",     last: "Lathbury",      s1: "3536 OMELA TER",      s2: "",         city: "North Port",   st: "FL", zip: "34286" },
  { first: "Julia",      last: "Santelli",      s1: "5321 ALTOONA ST",     s2: "",         city: "Sarasota",     st: "FL", zip: "34232" },
  { first: "Stephanie",  last: "Goldsby",       s1: "3741 GATEWOOD DR",    s2: "",         city: "Sarasota",     st: "FL", zip: "34232" },
  { first: "Jacqueline", last: "Marcelin",      s1: "1205 NW 155TH LN",    s2: "APT 307",  city: "Miami",        st: "FL", zip: "33169" },
  { first: "Berta",      last: "Gabriel",       s1: "6601 NW 12TH AVE",    s2: "APT 7",    city: "Miami",        st: "FL", zip: "33150" },
  { first: "Jasmine",    last: "Rider",         s1: "181 S ELM ST",        s2: "",         city: "Bunker Hill",  st: "IN", zip: "46914" },
];
const RND_NAT = new Set(["AU", "BR", "CA", "CH", "DE", "DK", "ES", "FI", "FR", "GB", "IE", "IN", "MX", "NL", "NO", "NZ", "RS", "TR", "UA", "US"]);
let usaCursor = 0;

app.post("/api/autofill", requireUserAuth, async (req, res) => {
  const cc = String(req.body?.cc || "US").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 2) || "US";
  try {
    if (cc === "US") {
      const p = USA_POOL[usaCursor % USA_POOL.length];
      usaCursor = (usaCursor + 1) % USA_POOL.length;
      return res.json({
        source: "usa-pool",
        slot: usaCursor,
        total: USA_POOL.length,
        fields: {
          business_name: `${p.first} ${p.last}`,
          business_street: p.s1,
          business_street2: p.s2,
          business_city: p.city,
          business_state: p.st,
          business_zip: p.zip,
          business_country_code: "US",
        },
      });
    }
    const nat = RND_NAT.has(cc) ? `nat=${cc}&` : "";
    const r = await fetch(`https://randomuser.me/api/?${nat}inc=name,location&noinfo`, { timeout: 20000 });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const j = await r.json();
    const u = j?.results?.[0];
    if (!u) throw new Error("مفيش نتائج من randomuser");
    const loc = u.location || {};
    res.json({
      source: "randomuser",
      fields: {
        business_name: `${u.name.first} ${u.name.last}`,
        business_street: `${loc.street?.number || ""} ${loc.street?.name || ""}`.trim(),
        business_street2: "",
        business_city: loc.city || "",
        business_state: loc.state || "",
        business_zip: String(loc.postcode || ""),
        business_country_code: cc,
      },
    });
  } catch (e) {
    res.status(400).json({ error: "تعذر التعبئة التلقائية: " + e.message });
  }
});

// ─── Auth ─────────────────────────────────────────────────────────────────────
app.post("/api/auth/login", async (req, res) => {
  const { email, password, fingerprint } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: "أدخل البريد وكلمة المرور" });
  try {
    const result = await db.loginUser(email, password, fingerprint || "", getClientIp(req));
    if (!result.ok) {
      const msgs = {
        invalid_credentials: "البريد الإلكتروني أو كلمة المرور غلط",
        disabled:            "الحساب متوقف — تواصل مع الأدمن",
        frozen:              "الحساب مجمّد — تواصل مع الأدمن",
        device_changed:      "تم اكتشاف جهاز مختلف — الحساب اتجمّد تلقائياً — تواصل مع الأدمن",
        expired:             "انتهت مدة الاشتراك — تواصل مع الأدمن",
      };
      return res.status(401).json({ error: msgs[result.reason] || "خطأ في الدخول", reason: result.reason });
    }
    res.json({ token: result.token, user: result.user });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post("/api/auth/logout", requireUserAuth, async (req, res) => {
  const token = req.headers["x-session-token"];
  await db.deleteSession(token).catch(() => {});
  res.json({ ok: true });
});

app.post("/api/auth/verify", async (req, res) => {
  const token       = req.headers["x-session-token"];
  const fingerprint = req.headers["x-device-fingerprint"] || "";
  const check = await db.verifySession(token, fingerprint);
  if (!check.ok) return res.status(401).json({ ok: false, reason: check.reason });
  res.json({ ok: true, user: { id: check.user.id, email: check.user.email, name: check.user.name } });
});

// ─── Proxy health check ───────────────────────────────────────────────────────
// Reports ONLY the exit country (and whether it matches the requested one).
// Never returns the proxy host, IP, provider, city or any other detail.
function countryName(code) {
  try { return new Intl.DisplayNames(["en"], { type: "region" }).of(String(code).toUpperCase()) || code; }
  catch (_) { return String(code).toUpperCase(); }
}

function safeProxyError(e) {
  const msg = String((e && e.message) || "");
  if (/الدولة|البروكسي|اختر|غير معروف|غير صالح|غير مضبوط|مفيش/.test(msg)) return msg;
  return "تعذر الاتصال بالبروكسي — راجع البيانات وحاول تاني";
}

async function probeExitCountry(agent) {
  const probes = [
    { url: "https://ipwho.is/?fields=success,country,country_code", pick: (j) => ({ code: j.country_code, name: j.country }) },
    { url: "https://ipinfo.io/json", pick: (j) => ({ code: j.country, name: "" }) },
  ];
  let lastErr = null;
  for (const p of probes) {
    try {
      const r = await fetch(p.url, {
        agent,
        timeout: 20000,
        headers: { "User-Agent": "BM-Tools/2.1", "Accept": "application/json" },
      });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const j = await r.json();
      const got = p.pick(j) || {};
      const code = String(got.code || "").toUpperCase();
      if (!/^[A-Z]{2}$/.test(code)) throw new Error("bad country");
      return { code, name: got.name || countryName(code) };
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error("PROXY_FAILED");
}

function proxyTestResponse(exit, requested) {
  const wanted = String(requested || "").toUpperCase();
  return {
    ok: true,
    connected: true,
    country: { code: exit.code, name: exit.name },
    requested: wanted || null,
    matched: wanted ? exit.code === wanted : null,
  };
}

app.post("/api/proxy/test", requireUserAuth, async (req, res) => {
  const conf = req.body?.proxy || req.body || {};
  const type = String(conf.type || "none");
  if (!["none", "tool", "custom"].includes(type))
    return res.status(400).json({ ok: false, error: "نوع البروكسي غير معروف" });
  try {
    if (type === "none") {
      const exit = await probeExitCountry(null);
      return res.json(proxyTestResponse(exit, ""));
    }
    const settings = await db.getFullSettings();
    const agent = proxyLib.buildAgent(conf, settings);
    const exit = await probeExitCountry(agent);
    res.json(proxyTestResponse(exit, type === "tool" ? conf.country : ""));
  } catch (e) {
    res.status(400).json({ ok: false, error: safeProxyError(e) });
  }
});

// ─── Proxy countries (public) ─────────────────────────────────────────────────
app.get("/api/proxy/countries", async (req, res) => {
  const settings = await db.getFullSettings();
  const relay    = settings.relay || {};
  const hasRelay = !!(relay.username && relay.password);
  const enabled  = (settings.enabledCountries  || []).map(x => x.toUpperCase());
  const disabled = (settings.disabledCountries || []).map(x => x.toUpperCase());
  const cr       = settings.customRelays || {};
  const statusMap = {};
  COUNTRY_LIST.forEach(c => {
    const cc = c.cc.toUpperCase();
    if (disabled.includes(cc))                               { statusMap[cc] = "unavailable"; return; }
    if (cr[cc])                                              { statusMap[cc] = "available";   return; }
    if (!hasRelay)                                           { statusMap[cc] = "unavailable"; return; }
    if (enabled.length === 0 || enabled.includes(cc))        { statusMap[cc] = "available";   return; }
    statusMap[cc] = "unavailable";
  });
  res.json({ statusMap, hasRelay });
});

app.get("/api/countries", (req, res) => res.json({ countries: COUNTRY_LIST }));

// ─── User Profile ─────────────────────────────────────────────────────────────
app.post("/api/profile/get", requireUserAuth, async (req, res) => {
  const profile = await db.getUserProfile(req.sessionUser.id);
  res.json({ profile });
});

app.post("/api/profile/save", requireUserAuth, async (req, res) => {
  const { proxy, profileName } = req.body;
  const saved = await db.saveUserProfile(req.sessionUser.id, { proxy, profileName });
  res.json({ ok: true, profile: saved });
});

app.post("/api/profile/reset", requireUserAuth, async (req, res) => {
  await db.deleteUserProfile(req.sessionUser.id);
  res.json({ ok: true });
});

// ─── Businesses ───────────────────────────────────────────────────────────────
app.post("/api/businesses", requireUserAuth, requireMetaAuth, async (req, res) => {
  const agent = await getAgentAsync(req);
  let r = await meta.graphGetAll("me/businesses",
    { fields: "id,name,verification_status,is_disabled_for_integrity_reasons", access_token: req.auth.token },
    req.auth, 300, agent);
  if (r.error && !r.data.length)
    r = await meta.graphGetAll("me/businesses", { fields: "id,name", access_token: req.auth.token }, req.auth, 300, agent);
  if (r.error) return res.status(400).json({ error: meta.errOf(r), hint: meta.hintOf(r) });
  res.json({ data: r.data });
});

app.post("/api/business/:id/data", requireUserAuth, requireMetaAuth, async (req, res) => {
  const id    = req.params.id;
  const agent = await getAgentAsync(req);
  const [acc, pages, cl, billing] = await Promise.all([
    meta.graphGetAll(`${id}/owned_ad_accounts`,
      { fields: "name,account_status,currency,timezone_id,funding_source,funding_source_details", access_token: req.auth.token },
      req.auth, 300, agent),
    meta.graphGetAll(`${id}/owned_pages`, { fields: "id,name", access_token: req.auth.token }, req.auth, 100, agent),
    meta.graphGetAll(`${id}/extendedcredits`, { fields: "id,legal_entity_name", access_token: req.auth.token }, req.auth, 20, agent),
    meta.fetchBilling(req.auth, id, agent),
  ]);
  res.json({
    ownedAdAccounts: acc.data, ownedAdAccountsError: acc.error ? meta.errOf(acc) : null,
    pages: pages.data, pagesError: pages.error ? meta.errOf(pages) : null,
    creditLines: cl.data, hasCredit: !cl.error && cl.data.length > 0,
    billing: billing.data, billingError: billing.error,
  });
});

app.post("/api/user/pages", requireUserAuth, requireMetaAuth, async (req, res) => {
  const agent = await getAgentAsync(req);
  const r = await meta.graphGetAll("me/accounts", { fields: "id,name", access_token: req.auth.token }, req.auth, 100, agent);
  if (r.error) return res.status(400).json({ error: meta.errOf(r), hint: meta.hintOf(r) });
  res.json({ data: r.data });
});

// ─── Create Ad Account ────────────────────────────────────────────────────────
app.post("/api/business/:id/create-account", requireUserAuth, requireMetaAuth, async (req, res) => {
  const id    = req.params.id;
  const p     = req.body.payload || {};
  const agent = await getAgentAsync(req);
  const r     = await meta.graphPost(`${id}/adaccount`, p, req.auth, agent);
  if (!r.id && !r.account_id)
    return res.status(400).json({ error: meta.errOf(r), hint: meta.hintOf(r), raw: r.error || null });
  const actId  = r.id || `act_${r.account_id}`;
  await meta.sleep(1500);
  const fields = "name,account_status,disable_reason,currency,timezone_name,funding_source,funding_source_details";
  let a = await meta.graphGet(actId, { fields, access_token: req.auth.token }, req.auth, 3, agent);
  if (a?.error) { await meta.sleep(2500); a = await meta.graphGet(actId, { fields, access_token: req.auth.token }, req.auth, 3, agent); }
  res.json({ id: actId, account: a?.error ? null : a, readError: a?.error ? meta.errOf(a) : null });
});

// ─── Update Ad Account ────────────────────────────────────────────────────────
app.post("/api/account/:id/update", requireUserAuth, requireMetaAuth, async (req, res) => {
  const id      = req.params.id;
  const payload = req.body.payload || {};
  const agent   = await getAgentAsync(req);
  const r       = await meta.graphPost(id, payload, req.auth, agent);
  if (r.error) return res.status(400).json({ error: meta.errOf(r), hint: meta.hintOf(r), raw: r.error || null });
  await meta.sleep(1000);
  const fields = "name,account_status,disable_reason,currency,timezone_name,timezone_id,end_advertiser,media_agency,partner,funding_source,funding_source_details,spend_cap";
  const a = await meta.graphGet(id, { fields, access_token: req.auth.token }, req.auth, 3, agent);
  res.json({ success: true, account: a?.error ? null : a, readError: a?.error ? meta.errOf(a) : null });
});

app.post("/api/business/:id/accounts-list", requireUserAuth, requireMetaAuth, async (req, res) => {
  const id    = req.params.id;
  const agent = await getAgentAsync(req);
  const r     = await meta.graphGetAll(`${id}/owned_ad_accounts`,
    { fields: "id,name,account_status,currency,timezone_id,timezone_name", access_token: req.auth.token },
    req.auth, 300, agent);
  if (r.error) return res.status(400).json({ error: meta.errOf(r), hint: meta.hintOf(r) });
  res.json({ data: r.data });
});

// ─── Create Portfolio ─────────────────────────────────────────────────────────
app.post("/api/create-portfolio", requireUserAuth, requireMetaAuth, async (req, res) => {
  const { path: createPath, payload } = req.body;
  const agent = await getAgentAsync(req);
  if (!createPath) return res.status(400).json({ error: "ناقص path" });

  const uniq = [{ label: "كل الحقول", p: payload }];
  if ("email" in payload) { const { email, ...q } = payload; uniq.push({ label: "من غير email", p: q }); }

  const startedAt = Date.now();
  let result = null, used = null, last = null;
  for (let i = 0; i < uniq.length; i++) {
    if (i > 0) {
      const list = await meta.graphGetAll(createPath,
        { fields: "id,name,created_time", access_token: req.auth.token }, req.auth, 100, agent);
      const ex = list.data.find(b =>
        b.name === payload.name &&
        startedAt - Date.parse(String(b.created_time).replace(/([+-]\d{2})(\d{2})$/, "$1:$2")) < 180000);
      if (ex) { result = { id: ex.id, name: ex.name }; used = uniq[i - 1]; break; }
    }
    const r = await meta.graphPost(createPath, uniq[i].p, req.auth, agent);
    if (r.id) { result = r; used = uniq[i]; break; }
    last = r;
    if (![1, 2, 100].includes(r?.error?.code)) break;
  }

  if (!result) return res.status(400).json({ error: meta.errOf(last), hint: meta.hintOf(last), raw: last?.error || null });

  const dropped = Object.keys(payload).filter(k => !(k in used.p));
  await meta.sleep(1200);
  const b = await meta.graphGet(result.id,
    { fields: "id,name,created_time,verification_status,timezone_id,vertical,primary_page{name}", access_token: req.auth.token },
    req.auth, 3, agent);
  res.json({ id: result.id, name: result.name, dropped, business: b?.error ? null : b, readError: b?.error ? meta.errOf(b) : null });
});

app.post("/api/business/:id/pages", requireUserAuth, requireMetaAuth, async (req, res) => {
  const agent = await getAgentAsync(req);
  const r     = await meta.graphGetAll(`${req.params.id}/owned_pages`,
    { fields: "id,name", access_token: req.auth.token }, req.auth, 100, agent);
  if (r.error) return res.status(400).json({ error: meta.errOf(r), hint: meta.hintOf(r) });
  res.json({ data: r.data });
});

// ─── Advanced account updater (permissions / spend cap / business_info / share)
const BI_FIELDS = [
  "business_name", "business_street", "business_street2", "business_city",
  "business_state", "business_zip", "business_country_code", "tax_id", "tax_id_type",
];
const ACCOUNT_READ_FIELDS = "name,account_status,currency,timezone_id,timezone_name,spend_cap,amount_spent,funding_source,funding_source_details," + BI_FIELDS.join(",");
const ACCOUNT_READ_FIELDS_SAFE = "name,account_status,currency,timezone_id,timezone_name,spend_cap,amount_spent,funding_source,funding_source_details,business_name,business_street,business_street2,business_city,business_state,business_zip,business_country_code";
const USER_TASKS = new Set(["MANAGE", "ADVERTISE", "ANALYZE"]);

function failText(r) {
  const hint = meta.hintOf(r);
  return meta.errOf(r) + (hint ? " — " + hint : "");
}

async function readAccountDetails(id, auth, agent) {
  let r = await meta.graphGet(id, { fields: ACCOUNT_READ_FIELDS, access_token: auth.token }, auth, 3, agent);
  if (r?.error) r = await meta.graphGet(id, { fields: ACCOUNT_READ_FIELDS_SAFE, access_token: auth.token }, auth, 3, agent);
  return r;
}

app.post("/api/business/:id/update-data", requireUserAuth, requireMetaAuth, async (req, res) => {
  const id = req.params.id;
  const agent = await getAgentAsync(req);
  const f = "name,account_status,currency";
  const [own, cli, billing, buResult, myBu] = await Promise.all([
    meta.graphGetAll(`${id}/owned_ad_accounts`, { fields: f, access_token: req.auth.token }, req.auth, 300, agent),
    meta.graphGetAll(`${id}/client_ad_accounts`, { fields: f, access_token: req.auth.token }, req.auth, 300, agent),
    meta.fetchBilling(req.auth, id, agent),
    meta.graphGetAll(`${id}/business_users`, { fields: "id,name,email,role", access_token: req.auth.token }, req.auth, 300, agent),
    meta.graphGet("me/business_users", { fields: "id,business", access_token: req.auth.token }, req.auth, 1, agent),
  ]);

  const seen = new Set();
  const accounts = [...own.data, ...cli.data].filter((a) => {
    if (!a.id || seen.has(a.id)) return false;
    seen.add(a.id);
    return true;
  }).map((a) => ({
    id: String(a.id).replace(/^act_/, ""),
    rawId: a.id,
    name: a.name || a.id,
    currency: a.currency || "",
    status: a.account_status,
  }));
  accounts.sort((a, b) => (a.status === 1 ? 0 : 1) - (b.status === 1 ? 0 : 1) || String(a.name).localeCompare(String(b.name)));

  let businessUsers = buResult.data || [];
  if (buResult.error && !businessUsers.length) {
    const retry = await meta.graphGetAll(`${id}/business_users`, { fields: "id,name", access_token: req.auth.token }, req.auth, 300, agent);
    businessUsers = retry.data || [];
  }
  const myBusinessUserId = ((myBu?.data || []).find((x) => String(x?.business?.id) === String(id)) || {}).id || "";

  res.json({
    accounts,
    billing: billing.data || [],
    billingError: billing.error || null,
    businessUsers,
    businessUsersError: buResult.error ? meta.errOf({ error: buResult.error }) : null,
    myBusinessUserId,
    clientAccountsError: cli.error ? meta.errOf({ error: cli.error }) : null,
  });
});

app.post("/api/account/:id/details", requireUserAuth, requireMetaAuth, async (req, res) => {
  const agent = await getAgentAsync(req);
  const r = await readAccountDetails(req.params.id, req.auth, agent);
  if (r?.error) return res.status(400).json({ error: failText(r) });
  res.json({ account: r });
});

app.post("/api/account/:id/execute", requireUserAuth, requireMetaAuth, async (req, res) => {
  const id = req.params.id;
  const agent = await getAgentAsync(req);
  const payload = { ...(req.body.payload || {}) };
  delete payload.access_token;
  delete payload.appsecret_proof;
  const permissions = req.body.permissions;
  const share = req.body.share;
  const log = [];
  const add = (level, text) => log.push({ level, text });
  let ok = true;
  let accountAfter = null;

  const before = await readAccountDetails(id, req.auth, agent);
  if (before?.error) add("warn", "⚠️ تعذرت قراءة الحساب قبل التحديث: " + meta.errOf(before));

  // 1) Permissions
  if (permissions && permissions.enabled) {
    const user = String(permissions.user || "").trim();
    const business = String(permissions.business || "").trim();
    const tasks = Array.isArray(permissions.tasks)
      ? permissions.tasks.filter((t) => USER_TASKS.has(t)) : [];
    if (!/^\d+$/.test(user)) {
      ok = false; add("err", "❌ اختار المستخدم اللي هياخد الصلاحيات (أرقام فقط)");
    } else if (!tasks.length) {
      ok = false; add("err", "❌ اختار صلاحية واحدة على الأقل");
    } else {
      add("step", `🔑 [1] صلاحيات ${id} · user=${user} · tasks=${tasks.join(",")} · business=${business}`);
      const pre = await meta.graphGetAll(`${id}/assigned_users`,
        { business, fields: "id,name,tasks", access_token: req.auth.token }, req.auth, 100, agent);
      const mine0 = (pre.data || []).find((u) => String(u.id) === user);
      if (mine0 && tasks.every((t) => (mine0.tasks || []).includes(t))) {
        add("ok", `✅ المستخدم عنده الصلاحيات دي فعلًا (${(mine0.tasks || []).join(",")}) — تخطي`);
      } else {
        const r = await meta.graphPost(`${id}/assigned_users`, { user, tasks, business }, req.auth, agent);
        if (r?.error) {
          ok = false; add("err", "❌ الصلاحيات فشلت: " + failText(r));
        } else {
          await meta.sleep(1200);
          const after = await meta.graphGetAll(`${id}/assigned_users`,
            { business, fields: "id,name,tasks", access_token: req.auth.token }, req.auth, 100, agent);
          const mine = (after.data || []).find((u) => String(u.id) === user);
          const good = !!mine && tasks.every((t) => (mine.tasks || []).includes(t));
          if (!good) ok = false;
          add(good ? "ok" : "warn", good
            ? `✅ اتأكدت: صلاحيات المستخدم = ${(mine.tasks || []).join(",")}`
            : `⚠️ Meta رجّعت نجاح بس الصلاحيات المطلوبة مش ظاهرة (الظاهر: ${mine ? ((mine.tasks || []).join(",") || "—") : "المستخدم مش في القايمة"})`);
        }
      }
    }
  }

  // 2) Account update
  if (Object.keys(payload).length) {
    add("step", `📝 [2] تحديث ${id}\n   ${JSON.stringify(payload)}`);
    const r = await meta.graphPost(id, payload, req.auth, agent);
    if (r?.error) {
      ok = false; add("err", "❌ " + failText(r));
    } else {
      await meta.sleep(1500);
      let after = await readAccountDetails(id, req.auth, agent);
      if (after?.error) { await meta.sleep(2500); after = await readAccountDetails(id, req.auth, agent); }
      if (after?.error) {
        add("warn", "⚠️ التحديث اتبعت بس تعذرت قراءة الحساب: " + meta.errOf(after));
      } else {
        const diffs = [];
        const cmp = (k) => {
          if (String(before?.[k] ?? "") !== String(after[k] ?? "")) diffs.push(`• ${k}: ${before?.[k] || "—"} → ${after[k] || "—"}`);
        };
        cmp("spend_cap"); cmp("amount_spent");
        for (const k of BI_FIELDS) cmp(k);
        const fs = (a) => a?.funding_source_details?.display_string || a?.funding_source || "—";
        if (fs(before) !== fs(after)) diffs.push(`• وسيلة الدفع: ${fs(before)} → ${fs(after)}`);
        add(diffs.length ? "ok" : "warn", diffs.length
          ? "✅ اللي اتغيّر فعلًا:\n" + diffs.join("\n")
          : "ℹ️ Meta رجّعت نجاح بس مفيش أي قيمة اتغيّرت في القراءة");
        if (payload.funding_id) add("warn", "⚠️ funding_id: غالبًا مش بارام موثّق في التحديث (موثّق عند الإنشاء بس) — راجع إن وسيلة الدفع اتغيرت");
        if (payload.spend_cap_action === "delete" && Number(after.spend_cap) > 0) {
          add("warn", "⚠️ الحد لسه موجود بعد الإلغاء — راجع Payment Settings");
        }
        accountAfter = after;
      }
    }
  }

  // 3) Share with another portfolio
  if (share) {
    const business = String(share.business || "").trim();
    const tasks = Array.isArray(share.tasks) ? share.tasks.filter((t) => USER_TASKS.has(t)) : [];
    if (!/^\d{5,}$/.test(business)) {
      ok = false; add("err", "❌ Business ID للمشاركة لازم يكون أرقام فقط");
    } else if (!tasks.length) {
      ok = false; add("err", "❌ اختار صلاحية واحدة على الأقل للمشاركة");
    } else {
      add("step", `🤝 [3] مشاركة ${id} مع الحافظة ${business} · ${tasks.join(",")}`);
      const r = await meta.graphPost(`${id}/agencies`, { business, permitted_tasks: tasks }, req.auth, agent);
      if (r?.error) {
        ok = false; add("err", "❌ المشاركة فشلت: " + failText(r) + "\n💡 بتشتغل بس لو الحساب مملوك لحافظتك (owned) مش client");
      } else {
        await meta.sleep(1200);
        const ag = await meta.graphGetAll(`${id}/agencies`,
          { fields: "id,name,access_status,permitted_tasks", access_token: req.auth.token }, req.auth, 100, agent);
        if (ag.error) {
          add("warn", "⚠️ المشاركة اتبعتت بس تعذرت قراءتها: " + meta.errOf({ error: ag.error }));
        } else {
          const m = (ag.data || []).find((x) => String(x.id) === business);
          if (!m) ok = false;
          add(m ? "ok" : "warn", m
            ? `✅ اتأكدت: ${m.name || m.id} · ${m.access_status || "—"} · ${(m.permitted_tasks || []).join(",")}`
            : "⚠️ Meta رجّعت نجاح بس الحافظة مش ظاهرة في agencies");
        }
      }
    }
  }

  if (!log.length) add("warn", "⚠️ مفيش أي خطوة اتنفذت");
  res.json({ ok, log, account: accountAfter || null });
});

app.post("/api/account/:id/probe", requireUserAuth, requireMetaAuth, async (req, res) => {
  const id = req.params.id;
  const agent = await getAgentAsync(req);
  const tests = [
    { label: "1) بارام مش موجود أصلًا (bm_probe_unknown)", params: { bm_probe_unknown: "1" } },
    { label: "2) بارام موجود بقيمة غلط (spend_cap=abc)", params: { spend_cap: "abc" } },
  ];
  const out = [];
  for (const t of tests) {
    const r = await meta.graphPost(id, t.params, req.auth, agent);
    out.push({
      label: t.label,
      accepted: !r?.error,
      http: r?.__http ?? null,
      response: r?.error ? meta.errOf(r) : r,
    });
  }
  res.json({ tests: out });
});


// ─── Billing / Add Cards ───────────────────────────────────────────────────────

// جلب قائمة الكروت المتاحة في الحافظة (نفس منطق fetchBilling لكن مع adAccountId مطلوب)
app.post("/api/billing/cards", requireUserAuth, requireMetaAuth, async (req, res) => {
  const bizId = String(req.body?.bizId || "");
  if (!bizId) return res.status(400).json({ error: "bizId مطلوب" });
  const agent = await getAgentAsync(req);
  const result = await meta.fetchBilling(req.auth, bizId, agent);
  if (result.error) return res.status(400).json({ error: result.error });
  res.json({ cards: result.data });
});

// إضافة كارت مشترك على حساب إعلاني
app.post("/api/billing/add-card", requireUserAuth, requireMetaAuth, async (req, res) => {
  const bizId        = String(req.body?.bizId || "");
  const adAccountId  = String(req.body?.adAccountId || "").replace(/^act_/, "");
  const sharedCredId = String(req.body?.sharedCredId || "");
  if (!bizId || !adAccountId || !sharedCredId)
    return res.status(400).json({ error: "bizId و adAccountId و sharedCredId مطلوبين" });
  if (!/^\d+$/.test(adAccountId))
    return res.status(400).json({ error: "adAccountId لازم يكون أرقام فقط" });
  const agent = await getAgentAsync(req);
  try {
    await meta.addSharedCard(req.auth, bizId, adAccountId, sharedCredId, agent);
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// تعيين كارت كـ Primary
app.post("/api/billing/make-primary", requireUserAuth, requireMetaAuth, async (req, res) => {
  const bizId       = String(req.body?.bizId || "");
  const adAccountId = String(req.body?.adAccountId || "").replace(/^act_/, "");
  const credId      = String(req.body?.credId || "");
  if (!bizId || !adAccountId || !credId)
    return res.status(400).json({ error: "bizId و adAccountId و credId مطلوبين" });
  const agent = await getAgentAsync(req);
  try {
    await meta.makePrimary(req.auth, bizId, adAccountId, credId, agent);
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ─── Ads creation ─────────────────────────────────────────────────────────────
app.post("/api/ads/accounts", requireUserAuth, requireMetaAuth, async (req, res) => {
  const agent = await getAgentAsync(req);
  try {
    res.json({ data: await ads.listAccounts(req.auth, agent) });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/ads/pages", requireUserAuth, requireMetaAuth, async (req, res) => {
  const agent = await getAgentAsync(req);
  const r = await ads.listPages(req.auth, agent);
  res.json({ data: r });
});

app.post("/api/ads/posts", requireUserAuth, requireMetaAuth, async (req, res) => {
  const pageId = String(req.body?.pageId || "");
  if (!/^\d+$/.test(pageId)) return res.status(400).json({ error: "pageId غلط" });
  const agent = await getAgentAsync(req);
  const r = await ads.listPosts(req.auth, pageId, agent);
  res.json({ data: r.data, error: r.error ? meta.errOf({ error: r.error }) : null });
});

app.post("/api/ads/create", requireUserAuth, requireMetaAuth, async (req, res) => {
  const b = req.body || {};
  const accountId = String(b.accountId || "").replace(/^act_/, "");
  const pageId = String(b.pageId || "");
  const objective = String(b.objective || "");
  const countries = Array.isArray(b.countries)
    ? [...new Set(b.countries.map((c) => String(c).toUpperCase().trim()).filter(Boolean))]
    : [];
  const ageMin = parseInt(b.ageMin, 10);
  const ageMax = parseInt(b.ageMax, 10);
  const budget = Number(b.budget);

  if (!/^\d+$/.test(accountId)) return res.status(400).json({ error: "اختار حساب إعلاني صحيح" });
  if (!/^\d+$/.test(pageId)) return res.status(400).json({ error: "اختار صفحة صحيحة" });
  if (!ads.OBJECTIVES[objective]) return res.status(400).json({ error: "اختار هدف صحيح" });
  if (!countries.length || countries.some((c) => !/^[A-Z]{2}$/.test(c)))
    return res.status(400).json({ error: "كود الدولة غلط (مثال: EG,SA)" });
  if (!(ageMin >= 13) || !(ageMax <= 65) || ageMin > ageMax)
    return res.status(400).json({ error: "السن لازم بين 13 و65 و(من ≤ إلى)" });
  if (!Number.isFinite(budget) || budget <= 0)
    return res.status(400).json({ error: "اكتب ميزانية يومية صحيحة" });
  if (!ads.OBJECTIVES[objective].link && !b.postId)
    return res.status(400).json({ error: "اختار منشور للهدف ده" });
  if (ads.OBJECTIVES[objective].link && !/^https?:\/\/\S+\.\S+/.test(String(b.url || "")))
    return res.status(400).json({ error: "اكتب رابط صحيح يبدأ بـ https://" });

  const agent = await getAgentAsync(req);
  const result = await ads.createAd(req.auth, {
    accountId, pageId, postId: b.postId, url: b.url, objective,
    countries, gender: b.gender, budget, ageMin, ageMax,
    mode: b.mode, delayMin: b.delayMin,
    campaignName: b.campaignName, adsetName: b.adsetName,
    creativeName: b.creativeName, adName: b.adName,
  }, agent);
  res.status(result.ok ? 200 : 400).json(result);
});

// ─── Admin API ────────────────────────────────────────────────────────────────
app.post("/api/admin/login", async (req, res) => {
  const { password } = req.body;
  const token = await db.adminLogin(password);
  if (!token) return res.status(401).json({ error: "كلمة مرور غلط" });
  res.json({ token });
});

app.get("/api/admin/settings", requireAdmin, async (req, res) => {
  const s = await db.getFullSettings();
  res.json(s);
});

app.post("/api/admin/settings", requireAdmin, async (req, res) => {
  await db.saveFullSettings(req.body);
  res.json({ ok: true });
});

// Test a proxy (tool relay for a country, or a custom URL) and report only the
// exit country — never the proxy host/IP/provider.
app.post("/api/admin/test-proxy", requireAdmin, async (req, res) => {
  const { type = "tool", country = "", url = "" } = req.body || {};
  try {
    const settings = await db.getFullSettings();
    const agent = proxyLib.buildAgent({ type, country, url }, settings);
    const exit = await probeExitCountry(agent);
    res.json(proxyTestResponse(exit, type === "tool" ? country : ""));
  } catch (e) {
    res.status(400).json({ ok: false, error: safeProxyError(e) });
  }
});

// ─── Admin User Management ────────────────────────────────────────────────────
app.get("/api/admin/users", requireAdmin, async (req, res) => {
  try {
    const users = await db.listUsers();
    res.json({ users });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post("/api/admin/users", requireAdmin, async (req, res) => {
  const { email, password, name, expiry, active } = req.body;
  if (!email || !password) return res.status(400).json({ error: "البريد وكلمة المرور مطلوبان" });
  try {
    const user = await db.createUser({ email, password, name, expiry: expiry || null, active: active !== false });
    res.json({ ok: true, user });
  } catch (e) {
    if (e.message.includes("duplicate") || e.message.includes("unique"))
      return res.status(400).json({ error: "البريد الإلكتروني مستخدم بالفعل" });
    res.status(500).json({ error: e.message });
  }
});

app.put("/api/admin/users/:id", requireAdmin, async (req, res) => {
  const { name, expiry, active, newPassword } = req.body;
  try {
    const fields = {};
    if (name     !== undefined) fields.name   = name;
    if (expiry   !== undefined) fields.expiry = expiry || null;
    if (active   !== undefined) fields.active = active;
    if (Object.keys(fields).length) await db.updateUser(req.params.id, fields);
    if (newPassword) await db.changeUserPassword(req.params.id, newPassword);
    const user = await db.getUserById(req.params.id);
    res.json({ ok: true, user });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete("/api/admin/users/:id", requireAdmin, async (req, res) => {
  await db.deleteUser(req.params.id);
  res.json({ ok: true });
});

app.post("/api/admin/users/:id/freeze", requireAdmin, async (req, res) => {
  await db.freezeUser(req.params.id, req.body?.reason || "تجميد يدوي من الأدمن");
  res.json({ ok: true });
});

app.post("/api/admin/users/:id/unfreeze", requireAdmin, async (req, res) => {
  await db.unfreezeUser(req.params.id);
  res.json({ ok: true });
});

app.post("/api/admin/users/:id/reset-device", requireAdmin, async (req, res) => {
  await db.resetUserDevice(req.params.id);
  res.json({ ok: true });
});

// ─── Countries ────────────────────────────────────────────────────────────────
const COUNTRY_LIST = [
  { cc:"US", name:"🇺🇸 الولايات المتحدة",          group:"أمريكا الشمالية" },
  { cc:"VI", name:"🇻🇮 جزر العذراء الأمريكية",    group:"أمريكا الشمالية" },
  { cc:"PR", name:"🇵🇷 بورتو ريكو",               group:"أمريكا الشمالية" },
  { cc:"CA", name:"🇨🇦 كندا",                     group:"أمريكا الشمالية" },
  { cc:"MX", name:"🇲🇽 المكسيك",                  group:"أمريكا الشمالية" },
  { cc:"BR", name:"🇧🇷 البرازيل",                 group:"أمريكا الجنوبية" },
  { cc:"AR", name:"🇦🇷 الأرجنتين",                group:"أمريكا الجنوبية" },
  { cc:"CL", name:"🇨🇱 تشيلي",                    group:"أمريكا الجنوبية" },
  { cc:"CO", name:"🇨🇴 كولومبيا",                 group:"أمريكا الجنوبية" },
  { cc:"PE", name:"🇵🇪 بيرو",                     group:"أمريكا الجنوبية" },
  { cc:"VE", name:"🇻🇪 فنزويلا",                  group:"أمريكا الجنوبية" },
  { cc:"EC", name:"🇪🇨 الإكوادور",                group:"أمريكا الجنوبية" },
  { cc:"BO", name:"🇧🇴 بوليفيا",                  group:"أمريكا الجنوبية" },
  { cc:"PY", name:"🇵🇾 باراغواي",                 group:"أمريكا الجنوبية" },
  { cc:"UY", name:"🇺🇾 أوروغواي",                 group:"أمريكا الجنوبية" },
  { cc:"GB", name:"🇬🇧 المملكة المتحدة",           group:"أوروبا" },
  { cc:"DE", name:"🇩🇪 ألمانيا",                  group:"أوروبا" },
  { cc:"FR", name:"🇫🇷 فرنسا",                    group:"أوروبا" },
  { cc:"IT", name:"🇮🇹 إيطاليا",                  group:"أوروبا" },
  { cc:"ES", name:"🇪🇸 إسبانيا",                  group:"أوروبا" },
  { cc:"NL", name:"🇳🇱 هولندا",                   group:"أوروبا" },
  { cc:"BE", name:"🇧🇪 بلجيكا",                   group:"أوروبا" },
  { cc:"CH", name:"🇨🇭 سويسرا",                   group:"أوروبا" },
  { cc:"AT", name:"🇦🇹 النمسا",                   group:"أوروبا" },
  { cc:"SE", name:"🇸🇪 السويد",                   group:"أوروبا" },
  { cc:"NO", name:"🇳🇴 النرويج",                  group:"أوروبا" },
  { cc:"DK", name:"🇩🇰 الدنمارك",                 group:"أوروبا" },
  { cc:"FI", name:"🇫🇮 فنلندا",                   group:"أوروبا" },
  { cc:"PL", name:"🇵🇱 بولندا",                   group:"أوروبا" },
  { cc:"PT", name:"🇵🇹 البرتغال",                 group:"أوروبا" },
  { cc:"CZ", name:"🇨🇿 التشيك",                   group:"أوروبا" },
  { cc:"RO", name:"🇷🇴 رومانيا",                  group:"أوروبا" },
  { cc:"HU", name:"🇭🇺 المجر",                    group:"أوروبا" },
  { cc:"GR", name:"🇬🇷 اليونان",                  group:"أوروبا" },
  { cc:"UA", name:"🇺🇦 أوكرانيا",                 group:"أوروبا" },
  { cc:"RU", name:"🇷🇺 روسيا",                    group:"أوروبا" },
  { cc:"TR", name:"🇹🇷 تركيا",                    group:"أوروبا" },
  { cc:"SA", name:"🇸🇦 السعودية",                 group:"الشرق الأوسط" },
  { cc:"AE", name:"🇦🇪 الإمارات",                 group:"الشرق الأوسط" },
  { cc:"QA", name:"🇶🇦 قطر",                      group:"الشرق الأوسط" },
  { cc:"KW", name:"🇰🇼 الكويت",                   group:"الشرق الأوسط" },
  { cc:"BH", name:"🇧🇭 البحرين",                  group:"الشرق الأوسط" },
  { cc:"OM", name:"🇴🇲 عُمان",                    group:"الشرق الأوسط" },
  { cc:"JO", name:"🇯🇴 الأردن",                   group:"الشرق الأوسط" },
  { cc:"LB", name:"🇱🇧 لبنان",                    group:"الشرق الأوسط" },
  { cc:"IL", name:"🇮🇱 إسرائيل",                  group:"الشرق الأوسط" },
  { cc:"IQ", name:"🇮🇶 العراق",                   group:"الشرق الأوسط" },
  { cc:"EG", name:"🇪🇬 مصر",                      group:"أفريقيا الشمالية" },
  { cc:"MA", name:"🇲🇦 المغرب",                   group:"أفريقيا الشمالية" },
  { cc:"DZ", name:"🇩🇿 الجزائر",                  group:"أفريقيا الشمالية" },
  { cc:"TN", name:"🇹🇳 تونس",                     group:"أفريقيا الشمالية" },
  { cc:"LY", name:"🇱🇾 ليبيا",                    group:"أفريقيا الشمالية" },
  { cc:"SD", name:"🇸🇩 السودان",                  group:"أفريقيا الشمالية" },
  { cc:"ZA", name:"🇿🇦 جنوب أفريقيا",             group:"أفريقيا" },
  { cc:"NG", name:"🇳🇬 نيجيريا",                  group:"أفريقيا" },
  { cc:"KE", name:"🇰🇪 كينيا",                    group:"أفريقيا" },
  { cc:"GH", name:"🇬🇭 غانا",                     group:"أفريقيا" },
  { cc:"ET", name:"🇪🇹 إثيوبيا",                  group:"أفريقيا" },
  { cc:"CN", name:"🇨🇳 الصين",                    group:"آسيا" },
  { cc:"JP", name:"🇯🇵 اليابان",                  group:"آسيا" },
  { cc:"KR", name:"🇰🇷 كوريا الجنوبية",           group:"آسيا" },
  { cc:"IN", name:"🇮🇳 الهند",                    group:"آسيا" },
  { cc:"SG", name:"🇸🇬 سنغافورة",                 group:"آسيا" },
  { cc:"HK", name:"🇭🇰 هونغ كونغ",               group:"آسيا" },
  { cc:"TW", name:"🇹🇼 تايوان",                   group:"آسيا" },
  { cc:"ID", name:"🇮🇩 إندونيسيا",                group:"آسيا" },
  { cc:"PH", name:"🇵🇭 الفلبين",                  group:"آسيا" },
  { cc:"TH", name:"🇹🇭 تايلاند",                  group:"آسيا" },
  { cc:"VN", name:"🇻🇳 فيتنام",                   group:"آسيا" },
  { cc:"MY", name:"🇲🇾 ماليزيا",                  group:"آسيا" },
  { cc:"PK", name:"🇵🇰 باكستان",                  group:"آسيا" },
  { cc:"BD", name:"🇧🇩 بنغلاديش",                 group:"آسيا" },
  { cc:"KZ", name:"🇰🇿 كازاخستان",                group:"آسيا" },
  { cc:"AU", name:"🇦🇺 أستراليا",                 group:"أوقيانوسيا" },
  { cc:"NZ", name:"🇳🇿 نيوزيلندا",                group:"أوقيانوسيا" },
];

// ─── Start ────────────────────────────────────────────────────────────────────
if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_KEY) {
  console.warn("⚠️  SUPABASE_URL / SUPABASE_SERVICE_KEY غير مضبوطين — إعدادات المستخدمين مش هتشتغل.");
}

app.use((err, req, res, next) => {
  console.error("❌", err && err.stack ? err.stack : err);
  if (res.headersSent) return next(err);
  res.status(500).json({ error: (err && err.message) || "خطأ داخلي في السيرفر" });
});

process.on("unhandledRejection", (err) => console.error("Unhandled rejection:", err));

const PORT = process.env.PORT || 3000;
if (!isWorker) {
  app.listen(PORT, "0.0.0.0", () => console.log(`✅ BM Tools Pro على http://localhost:${PORT}`));
}

module.exports = app;
