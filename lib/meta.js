"use strict";

const fetch = require("node-fetch");
const devices = require("./devices");

const API_VERSION = "v23.0";
const G = `https://graph.facebook.com/${API_VERSION}`;
const RETRY_CODES = new Set([1, 2, 4, 17, 32, 341, 613]);

const CURRENCIES = "USD EGP EUR GBP SAR AED KWD QAR BHD OMR JOD TRY INR PKR CAD AUD NZD CHF SEK NOK DKK PLN CZK HUF RON RUB UAH ZAR NGN KES DZD MAD TND IDR MYR PHP THB VND SGD HKD TWD KRW JPY CNY BRL MXN ARS CLP COP PEN BOB CRC GTQ HNL NIO PYG UYU VES ILS ISK MOP BDT".split(" ");

const TZ_NAMES = ("AMERICA_LOS_ANGELES AMERICA_DENVER PACIFIC_HONOLULU AMERICA_ANCHORAGE AMERICA_PHOENIX AMERICA_CHICAGO AMERICA_NEW_YORK ASIA_DUBAI " +
"AMERICA_ARGENTINA_SAN_LUIS AMERICA_ARGENTINA_BUENOS_AIRES AMERICA_ARGENTINA_SALTA EUROPE_VIENNA AUSTRALIA_PERTH AUSTRALIA_BROKEN_HILL AUSTRALIA_SYDNEY EUROPE_SARAJEVO " +
"ASIA_DHAKA EUROPE_BRUSSELS EUROPE_SOFIA ASIA_BAHRAIN AMERICA_LA_PAZ AMERICA_NORONHA AMERICA_CAMPO_GRANDE AMERICA_BELEM AMERICA_SAO_PAULO AMERICA_NASSAU AMERICA_DAWSON " +
"AMERICA_VANCOUVER AMERICA_DAWSON_CREEK AMERICA_EDMONTON AMERICA_RAINY_RIVER AMERICA_REGINA AMERICA_ATIKOKAN AMERICA_IQALUIT AMERICA_TORONTO AMERICA_BLANC_SABLON " +
"AMERICA_HALIFAX AMERICA_ST_JOHNS EUROPE_ZURICH PACIFIC_EASTER AMERICA_SANTIAGO ASIA_SHANGHAI AMERICA_BOGOTA AMERICA_COSTA_RICA ASIA_NICOSIA EUROPE_PRAGUE EUROPE_BERLIN " +
"EUROPE_COPENHAGEN AMERICA_SANTO_DOMINGO PACIFIC_GALAPAGOS AMERICA_GUAYAQUIL EUROPE_TALLINN AFRICA_CAIRO ATLANTIC_CANARY EUROPE_MADRID EUROPE_HELSINKI EUROPE_PARIS " +
"EUROPE_LONDON AFRICA_ACCRA EUROPE_ATHENS AMERICA_GUATEMALA ASIA_HONG_KONG AMERICA_TEGUCIGALPA EUROPE_ZAGREB EUROPE_BUDAPEST ASIA_JAKARTA ASIA_MAKASSAR ASIA_JAYAPURA " +
"EUROPE_DUBLIN ASIA_JERUSALEM ASIA_KOLKATA ASIA_BAGHDAD ATLANTIC_REYKJAVIK EUROPE_ROME AMERICA_JAMAICA ASIA_AMMAN ASIA_TOKYO AFRICA_NAIROBI ASIA_SEOUL ASIA_KUWAIT " +
"ASIA_BEIRUT ASIA_COLOMBO EUROPE_VILNIUS EUROPE_LUXEMBOURG EUROPE_RIGA AFRICA_CASABLANCA EUROPE_SKOPJE EUROPE_MALTA INDIAN_MAURITIUS INDIAN_MALDIVES AMERICA_TIJUANA " +
"AMERICA_HERMOSILLO AMERICA_MAZATLAN AMERICA_MEXICO_CITY ASIA_KUALA_LUMPUR AFRICA_LAGOS AMERICA_MANAGUA EUROPE_AMSTERDAM EUROPE_OSLO PACIFIC_AUCKLAND ASIA_MUSCAT " +
"AMERICA_PANAMA AMERICA_LIMA ASIA_MANILA ASIA_KARACHI EUROPE_WARSAW AMERICA_PUERTO_RICO ASIA_GAZA ATLANTIC_AZORES EUROPE_LISBON AMERICA_ASUNCION ASIA_QATAR " +
"EUROPE_BUCHAREST EUROPE_BELGRADE EUROPE_KALININGRAD EUROPE_MOSCOW EUROPE_SAMARA ASIA_YEKATERINBURG ASIA_OMSK ASIA_KRASNOYARSK ASIA_IRKUTSK ASIA_YAKUTSK ASIA_VLADIVOSTOK " +
"ASIA_MAGADAN ASIA_KAMCHATKA ASIA_RIYADH EUROPE_STOCKHOLM ASIA_SINGAPORE EUROPE_LJUBLJANA EUROPE_BRATISLAVA AMERICA_EL_SALVADOR ASIA_BANGKOK AFRICA_TUNIS EUROPE_ISTANBUL " +
"AMERICA_PORT_OF_SPAIN ASIA_TAIPEI EUROPE_KIEV AMERICA_MONTEVIDEO AMERICA_CARACAS ASIA_HO_CHI_MINH AFRICA_JOHANNESBURG AMERICA_WINNIPEG AMERICA_DETROIT AUSTRALIA_MELBOURNE " +
"ASIA_KATHMANDU ASIA_BAKU AFRICA_ABIDJAN AFRICA_ADDIS_ABABA AFRICA_ALGIERS AFRICA_ASMARA AFRICA_BAMAKO AFRICA_BANGUI AFRICA_BANJUL AFRICA_BISSAU AFRICA_BLANTYRE " +
"AFRICA_BRAZZAVILLE AFRICA_BUJUMBURA AFRICA_CEUTA AFRICA_CONAKRY AFRICA_DAKAR AFRICA_DAR_ES_SALAAM AFRICA_DJIBOUTI AFRICA_DOUALA AFRICA_EL_AAIUN AFRICA_FREETOWN " +
"AFRICA_GABORONE AFRICA_HARARE AFRICA_JUBA AFRICA_KAMPALA AFRICA_KHARTOUM AFRICA_KIGALI AFRICA_KINSHASA AFRICA_LIBREVILLE AFRICA_LOME AFRICA_LUANDA AFRICA_LUBUMBASHI " +
"AFRICA_LUSAKA AFRICA_MALABO AFRICA_MAPUTO AFRICA_MASERU AFRICA_MBABANE AFRICA_MOGADISHU AFRICA_MONROVIA AFRICA_NDJAMENA AFRICA_NIAMEY AFRICA_NOUAKCHOTT " +
"AFRICA_OUAGADOUGOU AFRICA_PORTO_NOVO AFRICA_SAO_TOME AFRICA_TRIPOLI AFRICA_WINDHOEK").split(" ");

const TZ_AR = { 53:"مصر",126:"السعودية",8:"الإمارات",80:"الكويت",112:"قطر",20:"البحرين",101:"عُمان",72:"العراق",76:"الأردن",81:"لبنان",86:"المغرب",133:"تونس",149:"الجزائر",190:"ليبيا",170:"السودان",134:"تركيا",58:"لندن",7:"نيويورك",1:"لوس أنجلوس" };

function tzLabel(id) {
  const n = TZ_NAMES[id - 1] || "";
  const t = n.replace("_", " / ").replace(/_/g, " ").toLowerCase().replace(/(^|[ /])([a-z])/g, (m, a, b) => a + b.toUpperCase());
  return `${TZ_AR[id] ? TZ_AR[id] + " · " : ""}${t} (${id})`;
}

const HINTS = {
  3979: "وصلت للحد الأقصى لعدد الحسابات المسموح بها في الحافظة دي",
  3980: "في حساب إعلاني في الحافظة تحت مراجعة أو حالته سيئة — لازم كل الحسابات تبقى سليمة",
  3902: "مشكلة تقنية من Meta — جرّب تاني بعد شوية",
  100: "بارام غلط أو غير مدعوم — راجع القيم (جرّب تمسح الحقول الاختيارية)",
  200: "صلاحيات ناقصة — لازم تكون Admin على الحافظة والتوكن عنده business_management",
  10: "صلاحيات ناقصة على التوكن (business_management / ads_management)",
  3947: "عندك حافظة بنفس الاسم ده بالفعل — اختار اسم تاني",
  3973: "اسم الحافظة غير صالح — شيل الرموز الخاصة وجرّب اسم تاني",
  3974: "اسم الحافظة غير صالح — جرّب اسم تاني",
  3918: "الصفحة دي مملوكة لحافظة تانية — اختار صفحة تانية أو اطلب الوصول ليها",
  3912: "مشكلة تقنية من Meta ومحصلش حفظ — جرّب تاني",
  3913: "مفيش عندك صلاحية تنشئ حافظة جديدة (لازم Admin + التوكن يسمح)",
  3911: "محتاج صلاحية لإعداد حافظة جديدة",
  1690021: "media_agency و partner و end_advertiser لازم كل واحد ID مختلف (أو NONE) — خلّي media_agency و partner = NONE",
  368: "Meta اعتبرت الإجراء مقيّد أو مخالف — ممكن الحساب عليه قيود مؤقتة",
  190: "التوكن منتهي أو غير صالح — ارجع للإكستنشن واعمل التقاط جديد"
};

function errOf(r) {
  return r?.error ? `[${r.error.code || ""}${r.error.error_subcode ? "/" + r.error.error_subcode : ""}] ${r.error.error_user_msg || r.error.message}` : JSON.stringify(r);
}
function hintOf(r) {
  const m = String(r?.error?.message || "").match(/parameter (\w+) is required/i);
  if (m) return `Meta بتطلب الحقل ${m[1]} في الطلب ده`;
  if (/Can only pass one of/i.test(String(r?.error?.message || ""))) return "Meta بتقبل واحد بس من (funding_id / invoice / io)";
  return HINTS[r?.error?.error_subcode] || HINTS[r?.error?.code] || "";
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Meta uses minor currency units. Zero-decimal currencies must not be multiplied by 100.
const CUR_OFF = Object.freeze({
  JPY: 1, KRW: 1, VND: 1, CLP: 1, ISK: 1, PYG: 1, UGX: 1,
  COP: 1, CRC: 1, HUF: 1, IDR: 1, TWD: 1,
});
function currencyOffset(currency) {
  return CUR_OFF[String(currency || "").toUpperCase()] || 100;
}
function toMinorUnits(raw, currency) {
  const value = String(raw ?? "").trim()
    .replace(/[٠-٩]/g, d => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/٫/g, ".").replace(/[,،٬\s]/g, "");
  if (!/^\d+(\.\d+)?$/.test(value)) return { error: "المبلغ لازم يكون رقم موجب" };
  const offset = currencyOffset(currency);
  const decimals = offset === 1 ? 0 : 2;
  const fraction = value.split(".")[1] || "";
  if (fraction.length > decimals) {
    return { error: decimals ? "العملة بتقبل خانتين عشريتين بالكتير" : "العملة دي مفيهاش كسور" };
  }
  const major = Number(value);
  if (!Number.isFinite(major) || major <= 0 || major > 1e9) return { error: "المبلغ غير صالح" };
  const minor = Math.round(major * offset);
  if (!Number.isSafeInteger(minor) || minor < 1) return { error: "المبلغ غير صالح" };
  return { value: minor };
}

// Proxy-aware fetch wrapper
async function gfetch(url, opts = {}, tries = 3, agent = null) {
  let last;
  const fetchOpts = agent ? { ...opts, agent } : opts;

  for (let a = 0; a < tries; a++) {
    const ac = new AbortController();
    const to = setTimeout(() => ac.abort(), 30000);
    try {
      const r = await fetch(url, { ...fetchOpts, signal: ac.signal });
      const j = await r.json();
      clearTimeout(to);
      if (j && typeof j === "object") {
        try { Object.defineProperty(j, "__http", { value: r.status, enumerable: false }); } catch (_) {}
      }
      if (j?.error && RETRY_CODES.has(j.error.code) && a < tries - 1) { await sleep(1500 * (a + 1)); last = j; continue; }
      return j;
    } catch (e) {
      clearTimeout(to);
      last = { error: { message: e.name === "AbortError" ? "انتهت مهلة الطلب" : "حدث خطأ في الاتصال" } };
      if (a < tries - 1) await sleep(1000 * (a + 1));
    }
  }
  return last;
}

function qs(params) { return new URLSearchParams(params).toString(); }

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36";

function cookieHeader(cookies) {
  return Object.entries(cookies || {}).map(([k, v]) => `${k}=${v}`).join("; ");
}

/**
 * Keep Meta requests natural and minimal.
 *
 * The selected device changes the outgoing User-Agent, but the HTTP request
 * must not be padded with synthetic Client-Hints, Sec-Fetch, Origin, Referer,
 * or locale headers. The working reference server sends only Cookie and UA.
 */
function authHeaders(auth) {
  const headers = {};
  if (auth?.cookies && Object.keys(auth.cookies).length) {
    headers["Cookie"] = cookieHeader(auth.cookies);
  }
  const device = auth?.device || devices.defaultProfile();
  headers["User-Agent"] = device.ua || device.headers?.["User-Agent"] || "Mozilla/5.0";
  return headers;
}

function graphGet(endpoint, params = {}, auth, tries, agent) {
  return gfetch(`${G}/${endpoint}?${qs(params)}`, { headers: authHeaders(auth) }, tries, agent);
}
function graphPost(endpoint, params, auth, agent) {
  const body = new URLSearchParams();
  for (const [key, value] of Object.entries(params || {})) {
    if (value === undefined) continue;
    if (key === "access_token") continue; // appended below — never duplicate it
    body.append(key, value !== null && typeof value === "object" ? JSON.stringify(value) : String(value));
  }
  body.append("access_token", auth.token);
  return gfetch(`${G}/${endpoint}`, {
    method: "POST",
    body,
    headers: authHeaders(auth),
  }, 1, agent);
}
async function graphGetAll(endpoint, params, auth, max = 300, agent) {
  let r = await graphGet(endpoint, { ...params, limit: 50 }, auth, 3, agent);
  let out = [], err = r?.error || null;
  while (r && !r.error) {
    out = out.concat(r.data || []);
    if (out.length >= max || !r.paging?.next) break;
    r = await gfetch(r.paging.next, { headers: authHeaders(auth) }, 3, agent);
    if (r?.error) { err = r.error; break; }
  }
  return { data: out, error: err };
}

function jazoest(token) {
  let sum = 0;
  for (const ch of String(token)) sum += ch.charCodeAt(0);
  return "2" + sum;
}
function gqlBody(auth, bizId, name, docId, variables, extra) {
  const pairs = [
    ["av", auth.user], ...(auth.aaid ? [["__aaid", auth.aaid]] : []), ["__bid", bizId],
    ["__user", auth.user], ["__a", "1"], ["fb_dtsg", auth.dtsg], ["jazoest", jazoest(auth.dtsg)], ["lsd", auth.lsd],
    ["__spin_r", auth.spin_r || "1043266448"], ["__spin_b", auth.spin_b || "trunk"], ["__spin_t", auth.spin_t || Date.now()],
    ...(extra || []),
    ["fb_api_caller_class", "RelayModern"], ["fb_api_req_friendly_name", name],
    ["variables", JSON.stringify(variables)], ["server_timestamps", "true"], ["doc_id", docId]
  ];
  return new URLSearchParams(pairs.map(([k, v]) => [k, String(v)]));
}

async function gql(auth, bizId, name, docId, variables, extra, qsStr, agent) {
  // FIX: validate required auth fields before sending — missing any of these
  // causes Business Manager to silently reject the request (returns empty data
  // or a generic error), which made billing/ad-account fetches return nothing.
  if (!auth || !auth.token) throw new Error("ناقص access token — أعد الالتقاط من الإكستنشن");
  if (!auth.dtsg)           throw new Error("ناقص fb_dtsg — افتح صفحة Business Settings وأعد الالتقاط");
  if (!auth.lsd)            throw new Error("ناقص lsd token — أعد الالتقاط من الإكستنشن");
  if (!auth.user)           throw new Error("ناقص user id — أعد الالتقاط من الإكستنشن");
  if (!auth.cookies || !auth.cookies.c_user || !auth.cookies.xs) {
    throw new Error("ناقص كوكيز تسجيل الدخول (c_user/xs) — تأكد إنك مسجل دخول في فيسبوك وأعد الالتقاط");
  }

  const fetchFn = agent
    ? (url, opts) => fetch(url, { ...opts, agent })
    : fetch;
  const headers = {
    "Content-Type": "application/x-www-form-urlencoded",
    "Cookie": cookieHeader(auth.cookies),
    "User-Agent": (auth.device || devices.defaultProfile()).ua || "Mozilla/5.0",
  };
  const r = await fetchFn("https://business.facebook.com/api/graphql/" + (qsStr || ""), {
    method: "POST",
    headers,
    body: gqlBody(auth, bizId, name, docId, variables, extra).toString()
  });
  const t = (await r.text()).replace(/^for \(;;\);/, "");
  let j;
  try { j = JSON.parse(t.split("\n")[0]); } catch { throw new Error("رد غير مفهوم من Business Manager (HTTP " + r.status + ")"); }
  if (j.errors?.length) throw new Error(j.errors[0].message || j.errors[0].summary || "خطأ GraphQL");
  return j;
}

async function fetchBilling(auth, bizId, agent) {
  try {
    if (!auth.dtsg || !auth.lsd || !auth.user) throw new Error("ناقص fb_dtsg/lsd/user — أعد الالتقاط من الإكستنشن");
    const j1 = await gql(auth, bizId, "BillingHubPaymentMethodsViewQuery", "23945721255021756", { businessID: bizId }, [],
      "?_callFlowletID=0&_triggerFlowletID=2596&qpl_active_e2e_trace_ids=&qpl_active_e2e_trace_ids=", agent);
    const payId = j1?.data?.business?.billing_payment_account?.id;
    if (!payId) throw new Error("مفيش حساب فوترة (billing account) للحافظة دي");
    const j2 = await gql(auth, bizId, "BillingHubPaymentMethodsBusinessSectionQuery", "24585166657733775",
      { paymentAccountID: payId, billable_account_types: ["FB_ADS", "WHATSAPP"], connected_asset_limit: 26, connected_asset_detail_limit: 5 },
      [["__jssesw", "1"]],
      "?_callFlowletID=0&_triggerFlowletID=1&qpl_active_e2e_trace_ids=&qpl_active_e2e_trace_ids=", agent);
    const ms = j2?.data?.payment_account?.billing_payment_methods || [];
    const seen = new Set();
    const data = ms.map((m) => {
      const cr = m.credential || {};
      return {
        shared: cr.shared_biz_credential_id ? String(cr.shared_biz_credential_id) : "",
        cred: cr.credential_id ? String(cr.credential_id) : "",
        name: cr.card_association_name || cr.__typename || "وسيلة دفع",
        last4: cr.last_four_digits || ""
      };
    }).filter((x) => {
      const k = x.shared || x.cred;
      if (!k || seen.has(k)) return false;
      seen.add(k); return true;
    });
    return { data, error: null };
  } catch (e) {
    return { data: [], error: e.message };
  }
}

// ─── Add Shared Card to Ad Account ───────────────────────────────────────────
async function addSharedCard(auth, bizId, adAccountId, sharedCredId, agent) {
  const now = Date.now();
  const r1 = Math.random().toString(36).slice(2, 10);
  const r2 = Math.random().toString(36).slice(2, 10);
  const extId = `upl_${now}_${r1}`;
  const sessId = `upl_${now}_${r2}`;
  const wizardSess = `upl_wizard_${now}_${r2}`;
  const mutationId = String(Math.floor(Math.random() * 100));
  const variables = {
    input: {
      payment_legacy_account_id: adAccountId,
      shared_biz_credential_id: sharedCredId,
      upl_logging_data: {
        billing_notification_id: "", context: "billingaddpm",
        credential_id: sharedCredId, credential_type: "INLINE_BM",
        entry_point: "BILLING_HUB", external_flow_id: extId,
        target_name: "BillingSaveSharedBizCardStateMutation",
        user_session_id: sessId, wizard_config_name: "SELECT_PAYMENT_METHOD",
        wizard_name: "ADD_PM_PUX_EP", wizard_screen_name: "wizard_landing_state_display",
        wizard_session_id: wizardSess
      },
      actor_id: auth.user, client_mutation_id: mutationId
    },
    includeCreateNewFromOldFragment: false
  };
  const j = await gql(auth, bizId, "BillingSaveSharedBizCardStateMutation", "25126279877041501",
    variables, [["__jssesw", "1"]],
    "?_callFlowletID=0&_triggerFlowletID=1&qpl_active_e2e_trace_ids=&qpl_active_e2e_trace_ids=", agent);
  if (!j?.data?.billing_save_shared_biz_card)
    throw new Error("استجابة غير متوقعة من إضافة الكارت");
  return j;
}

// ─── Make Card Primary ────────────────────────────────────────────────────────
async function makePrimary(auth, bizId, adAccountId, credId, agent) {
  const now = Date.now();
  const r1 = Math.random().toString(36).slice(2, 10);
  const r2 = Math.random().toString(36).slice(2, 10);
  const extId = `upl_${now}_${r1}`;
  const sessId = `upl_${now}_${r2}`;
  const wizardSess = `upl_wizard_${now}_${r2}`;
  const variables = {
    input: {
      billable_account_payment_legacy_account_id: adAccountId,
      primary_funding_id: credId,
      upl_logging_data: {
        billing_notification_id: "", context: "billingaddpm", credential_id: credId,
        entry_point: "BILLING_HUB", external_flow_id: extId,
        target_name: "BillingMakePrimaryStateMutation",
        user_session_id: sessId, wizard_config_name: "MAKE_PRIMARY",
        wizard_name: "MAKE_PRIMARY", wizard_screen_name: "make_primary_display_state_display",
        wizard_session_id: wizardSess
      },
      actor_id: auth.user, client_mutation_id: String(Math.floor(Math.random() * 100))
    }
  };
  const j = await gql(auth, bizId, "BillingMakePrimaryStateMutation", "24268156329457050",
    variables, [["__jssesw", "1"]],
    "?_callFlowletID=0&_triggerFlowletID=1&qpl_active_e2e_trace_ids=&qpl_active_e2e_trace_ids=", agent);
  const hasData = j?.data && Object.keys(j.data).some(k => j.data[k]);
  if (!hasData) throw new Error("استجابة غير متوقعة من Make Primary");
  return j;
}

module.exports = {
  CURRENCIES, TZ_NAMES, TZ_AR, tzLabel, errOf, hintOf, sleep,
  graphGet, graphPost, graphGetAll, fetchBilling, gql,
  addSharedCard, makePrimary
};
