"use strict";

/**
 * Meta Ads creation flow (Campaign → AdSet → Creative → Ad) with verification.
 * All calls go through lib/meta so the request device fingerprint / proxy is
 * applied consistently.
 */

const meta = require("./meta");

const OBJECTIVES = {
  MSG:   { key: "MSG",   label: "💬 رسايل",              objective: "OUTCOME_ENGAGEMENT", optimization_goal: "CONVERSATIONS",   destination_type: "MESSENGER", promotedPage: true },
  ENG:   { key: "ENG",   label: "👍 تفاعل مع المنشور",   objective: "OUTCOME_ENGAGEMENT", optimization_goal: "POST_ENGAGEMENT", destination_type: "ON_POST",   promotedPage: true, story: true },
  LINK:  { key: "LINK",  label: "🔗 لينكات (زيارات)",    objective: "OUTCOME_TRAFFIC",    optimization_goal: "LINK_CLICKS",     destination_type: "WEBSITE",   link: true },
  VID:   { key: "VID",   label: "🎬 مشاهدات فيديو",      objective: "OUTCOME_ENGAGEMENT", optimization_goal: "THRUPLAY",        destination_type: "ON_VIDEO",  promotedPage: true, story: true },
  REACH: { key: "REACH", label: "📣 وصول",               objective: "OUTCOME_AWARENESS",  optimization_goal: "REACH",           story: true },
};

const STATE_AR = {
  ACTIVE: "شغّال", PAUSED: "متوقف", PENDING_REVIEW: "تحت المراجعة",
  IN_PROCESS: "قيد المعالجة", WITH_ISSUES: "فيه مشاكل", DISAPPROVED: "مرفوض",
};

function failText(r) {
  const hint = meta.hintOf(r);
  return meta.errOf(r) + (hint ? " — " + hint : "");
}

function parseTime(t) {
  const n = Date.parse(String(t || "").replace(/([+-]\d{2})(\d{2})$/, "$1:$2"));
  return Number.isFinite(n) ? n : 0;
}

async function listAccounts(auth, agent) {
  const r = await meta.graphGetAll("me/adaccounts",
    { fields: "account_id,name,currency,account_status", access_token: auth.token }, auth, 300, agent);
  if (r.error && !r.data.length) throw new Error(failText({ error: r.error }));
  return r.data.map((a) => ({
    id: String(a.account_id || a.id || "").replace(/^act_/, ""),
    name: a.name || a.account_id,
    currency: a.currency || "",
    status: a.account_status,
  })).filter((a) => a.id);
}

async function pageTokens(auth, agent) {
  const map = new Map();
  const r = await meta.graphGetAll("me/accounts",
    { fields: "id,name,access_token", access_token: auth.token }, auth, 300, agent);
  for (const p of r.data || []) {
    if (p.access_token) map.set(String(p.id), { token: p.access_token, name: p.name || p.id });
  }
  return map;
}

async function listPages(auth, agent) {
  const [promote, tokens] = await Promise.all([
    meta.graphGetAll("me/promote_pages", { fields: "id,name", access_token: auth.token }, auth, 200, agent),
    pageTokens(auth, agent),
  ]);
  const map = new Map();
  for (const p of promote.data || []) map.set(String(p.id), p.name || p.id);
  if (!map.size) for (const [id, v] of tokens) map.set(id, v.name);
  return [...map.entries()].map(([id, name]) => ({ id, name }));
}

async function listPosts(auth, pageId, agent) {
  const tokens = await pageTokens(auth, agent);
  const pageToken = tokens.get(String(pageId))?.token;
  const pageAuth = pageToken ? { ...auth, token: pageToken } : auth;
  const endpoints = ["posts", "ads_posts", "promotable_posts"];
  const results = await Promise.all(endpoints.map((e) =>
    meta.graphGet(`${pageId}/${e}`,
      { fields: "id,message,created_time,full_picture", limit: 25, access_token: pageAuth.token },
      pageAuth, 2, agent)));
  const map = new Map();
  for (const r of results) for (const p of r.data || []) map.set(String(p.id), p);
  const posts = [...map.values()]
    .sort((a, b) => String(b.created_time || "").localeCompare(String(a.created_time || "")));
  const error = results.find((r) => r.error)?.error;
  return { data: posts, error };
}

async function accountCurrency(auth, accountId, agent) {
  const r = await meta.graphGet(`act_${accountId}`,
    { fields: "currency,account_id,name", access_token: auth.token }, auth, 2, agent);
  return r?.currency || "USD";
}

async function readStatus(auth, id, withStart, agent) {
  const fields = withStart ? "status,effective_status,start_time" : "status,effective_status";
  const r = await meta.graphGet(id, { fields, access_token: auth.token }, auth, 2, agent);
  if (r?.error) throw new Error(failText(r));
  return r;
}

async function verifyItem(auth, item, want, agent, add) {
  try {
    let info = await readStatus(auth, item.id, !!item.startTs, agent);
    if (item.startTs && Math.abs(parseTime(info.start_time) / 1000 - item.startTs) > 120) {
      await meta.graphPost(item.id, { start_time: item.startTs }, auth, agent);
      info = await readStatus(auth, item.id, true, agent);
    }
    if (info.status !== want) {
      const fix = await meta.graphPost(item.id, { status: want }, auth, agent);
      if (fix?.error) throw new Error(failText(fix));
      info = await readStatus(auth, item.id, !!item.startTs, agent);
    }
    const startOk = !item.startTs || Math.abs(parseTime(info.start_time) / 1000 - item.startTs) <= 120;
    const ok = info.status === want && startOk;
    const state = STATE_AR[info.status] || info.status;
    const eff = info.effective_status && info.effective_status !== info.status
      ? ` (${STATE_AR[info.effective_status] || info.effective_status})` : "";
    add(ok ? "ok" : "err",
      `${ok ? "✓" : "✗"} ${item.label}: ${state}${eff}${startOk ? "" : " · الجدولة مش مطابقة"}`);
    return ok;
  } catch (e) {
    add("err", `✗ ${item.label}: ${e.message}`);
    return false;
  }
}

async function createAd(auth, input, agent) {
  const log = [];
  const add = (level, text) => log.push({ level, text });
  const ids = {};
  try {
    const O = OBJECTIVES[input.objective];
    if (!O) throw new Error("الهدف غير معروف");
    const accountId = String(input.accountId || "").replace(/^act_/, "");
    const pageId = String(input.pageId || "");
    const mode = input.mode === "ACTIVE" ? "ACTIVE" : "PAUSED";
    const countries = (input.countries || []).map((c) => String(c).toUpperCase());
    const delayMin = Math.max(0, Math.min(1440, Number(input.delayMin) || 30));
    const acct = "act_" + accountId;

    const currency = await accountCurrency(auth, accountId, agent);
    const minor = meta.toMinorUnits(input.budget, currency);
    if (minor.error) throw new Error(minor.error);

    const startTs = Math.floor(Date.now() / 1000) + delayMin * 60;
    const startLabel = new Date(startTs * 1000).toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" });

    add("info", `🎯 ${O.label} · ${mode === "ACTIVE" ? "نشط" : "متوقف"} · ${countries.join(",")} · ${minor.value} ${currency} (وحدات صغرى)`);

    add("step", "⏳ Campaign...");
    const campaign = await meta.graphPost(`${acct}/campaigns`, {
      name: input.campaignName || "BM Campaign",
      objective: O.objective,
      special_ad_categories: [],
      status: mode,
    }, auth, agent);
    if (!campaign.id) throw new Error(failText(campaign));
    ids.campaign = campaign.id;
    add("ok", `✅ Campaign: ${campaign.id}`);

    add("step", "⏳ AdSet...");
    const adsetParams = {
      name: input.adsetName || "BM AdSet",
      campaign_id: campaign.id,
      daily_budget: minor.value,
      billing_event: "IMPRESSIONS",
      optimization_goal: O.optimization_goal,
      bid_strategy: "LOWEST_COST_WITHOUT_CAP",
      start_time: startTs,
      targeting: {
        geo_locations: { countries },
        age_min: Number(input.ageMin),
        age_max: Number(input.ageMax),
        genders: input.gender === "1" ? [1] : input.gender === "2" ? [2] : [1, 2],
      },
      status: mode,
    };
    if (O.destination_type) adsetParams.destination_type = O.destination_type;
    if (O.promotedPage) adsetParams.promoted_object = { page_id: pageId };
    const adset = await meta.graphPost(`${acct}/adsets`, adsetParams, auth, agent);
    if (!adset.id) throw new Error(failText(adset));
    ids.adset = adset.id;
    add("ok", `✅ AdSet: ${adset.id} · يبدأ ${startLabel}`);

    add("step", "⏳ Creative...");
    const rawPost = String(input.postId || "");
    const fullPostId = rawPost ? (rawPost.includes("_") ? rawPost : `${pageId}_${rawPost}`) : null;
    const tokens = await pageTokens(auth, agent);
    const pageToken = tokens.get(pageId)?.token;
    const creativeAuth = pageToken ? { ...auth, token: pageToken } : auth;

    let creativeParams;
    if (O.story) {
      if (!fullPostId) throw new Error("اختار منشور للهدف ده");
      creativeParams = { name: input.creativeName || "BM Creative", object_story_id: fullPostId };
    } else {
      const link = O.link ? String(input.url || "") : `https://m.me/${pageId}`;
      const cta = O.link
        ? { type: "LEARN_MORE", value: { link } }
        : { type: "MESSAGE_PAGE", value: { app_destination: "MESSENGER", link } };
      let postData = null;
      if (fullPostId) {
        const pr = await meta.graphGet(fullPostId,
          { fields: "message,full_picture", access_token: creativeAuth.token }, creativeAuth, 1, agent);
        if (!pr?.error) postData = pr;
      }
      creativeParams = {
        name: input.creativeName || "BM Creative",
        object_story_spec: {
          page_id: pageId,
          link_data: {
            message: postData?.message || "",
            link,
            picture: postData?.full_picture || "",
            call_to_action: cta,
          },
        },
      };
    }
    const creative = await meta.graphPost(`${acct}/adcreatives`, creativeParams, creativeAuth, agent);
    if (!creative.id) throw new Error(failText(creative));
    ids.creative = creative.id;
    add("ok", `✅ Creative: ${creative.id}`);

    add("step", "⏳ Ad...");
    const ad = await meta.graphPost(`${acct}/ads`, {
      name: input.adName || "BM Ad",
      adset_id: adset.id,
      creative: { creative_id: creative.id },
      status: mode,
    }, auth, agent);
    if (!ad.id) throw new Error(failText(ad));
    ids.ad = ad.id;
    add("ok", `✅ Ad: ${ad.id}`);

    add("step", `🔎 بتأكد إن الحالة ${mode === "ACTIVE" ? "نشطة" : "متوقفة"}...`);
    const checks = await Promise.all([
      verifyItem(auth, { label: "Campaign", id: campaign.id }, mode, agent, add),
      verifyItem(auth, { label: "AdSet", id: adset.id, startTs }, mode, agent, add),
      verifyItem(auth, { label: "Ad", id: ad.id }, mode, agent, add),
    ]);
    const ok = checks.every(Boolean);
    add(ok ? "ok" : "err", ok
      ? `🎉 تم! ${mode === "ACTIVE" ? "نشط" : "متوقف"} ومجدول ${startLabel}`
      : "❌ الحالة مش مطابقة — راجع Ads Manager");
    return { ok, log, ids, currency, startTs };
  } catch (e) {
    add("err", "❌ " + e.message);
    return { ok: false, error: e.message, log, ids };
  }
}

module.exports = {
  OBJECTIVES,
  listAccounts,
  listPages,
  listPosts,
  accountCurrency,
  createAd,
};
