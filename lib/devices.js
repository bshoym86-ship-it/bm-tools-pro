"use strict";

/**
 * Device / mobile fingerprint engine.
 *
 * The tool builds a fully coherent mobile profile itself (UA + Client Hints +
 * screen + locale + timezone + hardware + WebGL + noise seeds) instead of
 * forwarding whatever user-agent / fingerprint comes inside captured account
 * data. Profiles are deterministic: the same (seed, model, locale, account)
 * always produces exactly the same fingerprint, so every account can keep its
 * own stable identity while different accounts look like different phones.
 */

const crypto = require("crypto");

const IOS_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS {ios} like Mac OS X) AppleWebKit/605.1.15 " +
  "(KHTML, like Gecko) Version/{safari} Mobile/15E148 Safari/604.1";
const ANDROID_UA =
  "Mozilla/5.0 (Linux; Android {android}; {model}) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/{chrome} Mobile Safari/537.36";

const CATALOG = [
  // ── iOS / Safari ───────────────────────────────────────────────────────────
  {
    key: "iphone15promax", name: "iPhone 15 Pro Max", kind: "ios",
    os: "iOS", browser: "Safari", ios: ["18.6", "18.5", "18.4"],
    screen: [430, 932], dpr: 3, hc: [6],
    webgl: ["Apple Inc.", "Apple GPU"],
  },
  {
    key: "iphone15pro", name: "iPhone 15 Pro", kind: "ios",
    os: "iOS", browser: "Safari", ios: ["18.6", "18.5", "18.4"],
    screen: [393, 852], dpr: 3, hc: [6],
    webgl: ["Apple Inc.", "Apple GPU"],
  },
  {
    key: "iphone15", name: "iPhone 15", kind: "ios",
    os: "iOS", browser: "Safari", ios: ["18.6", "18.5", "18.4"],
    screen: [393, 852], dpr: 3, hc: [6],
    webgl: ["Apple Inc.", "Apple GPU"],
  },
  {
    key: "iphone14", name: "iPhone 14", kind: "ios",
    os: "iOS", browser: "Safari", ios: ["18.5", "18.4", "17.6"],
    screen: [390, 844], dpr: 3, hc: [6],
    webgl: ["Apple Inc.", "Apple GPU"],
  },
  {
    key: "iphone13", name: "iPhone 13", kind: "ios",
    os: "iOS", browser: "Safari", ios: ["18.5", "18.4", "17.6"],
    screen: [390, 844], dpr: 3, hc: [6],
    webgl: ["Apple Inc.", "Apple GPU"],
  },
  {
    key: "iphonese3", name: "iPhone SE (3rd gen)", kind: "ios",
    os: "iOS", browser: "Safari", ios: ["18.5", "18.4", "17.6"],
    screen: [375, 667], dpr: 2, hc: [4],
    webgl: ["Apple Inc.", "Apple GPU"],
  },

  // ── Android / Chrome ──────────────────────────────────────────────────────
  {
    key: "s24ultra", name: "Galaxy S24 Ultra", kind: "android",
    os: "Android", browser: "Chrome", build: "SM-S928B",
    android: ["14", "15"], chrome: ["141.0.0.0", "140.0.0.0"],
    screen: [412, 915], dpr: 3.5, hc: [8], mem: [8],
    webgl: ["Qualcomm", "Adreno (TM) 750"],
  },
  {
    key: "s23ultra", name: "Galaxy S23 Ultra", kind: "android",
    os: "Android", browser: "Chrome", build: "SM-S918B",
    android: ["13", "14"], chrome: ["140.0.0.0", "139.0.0.0"],
    screen: [412, 915], dpr: 3.5, hc: [8], mem: [8],
    webgl: ["Qualcomm", "Adreno (TM) 740"],
  },
  {
    key: "s23", name: "Galaxy S23", kind: "android",
    os: "Android", browser: "Chrome", build: "SM-S911B",
    android: ["13", "14"], chrome: ["140.0.0.0", "139.0.0.0"],
    screen: [360, 780], dpr: 3, hc: [8], mem: [8],
    webgl: ["Qualcomm", "Adreno (TM) 740"],
  },
  {
    key: "a54", name: "Galaxy A54 5G", kind: "android",
    os: "Android", browser: "Chrome", build: "SM-A546B",
    android: ["13", "14"], chrome: ["140.0.0.0", "139.0.0.0"],
    screen: [412, 915], dpr: 2.625, hc: [8], mem: [4, 6],
    webgl: ["ARM", "Mali-G68 MP5"],
  },
  {
    key: "a34", name: "Galaxy A34 5G", kind: "android",
    os: "Android", browser: "Chrome", build: "SM-A346B",
    android: ["13", "14"], chrome: ["140.0.0.0", "139.0.0.0"],
    screen: [412, 915], dpr: 2.625, hc: [8], mem: [4, 6],
    webgl: ["ARM", "Mali-G68 MP4"],
  },
  {
    key: "pixel8pro", name: "Pixel 8 Pro", kind: "android",
    os: "Android", browser: "Chrome", build: "Pixel 8 Pro",
    android: ["14", "15"], chrome: ["141.0.0.0", "140.0.0.0"],
    screen: [412, 915], dpr: 2.625, hc: [8, 9], mem: [8],
    webgl: ["ARM", "Mali-G715-Immortalis MC10"],
  },
  {
    key: "pixel8", name: "Pixel 8", kind: "android",
    os: "Android", browser: "Chrome", build: "Pixel 8",
    android: ["14", "15"], chrome: ["141.0.0.0", "140.0.0.0"],
    screen: [412, 915], dpr: 2.625, hc: [9], mem: [8],
    webgl: ["ARM", "Mali-G715 MC10"],
  },
  {
    key: "pixel7", name: "Pixel 7", kind: "android",
    os: "Android", browser: "Chrome", build: "Pixel 7",
    android: ["13", "14"], chrome: ["140.0.0.0", "139.0.0.0"],
    screen: [412, 915], dpr: 2.625, hc: [8], mem: [8],
    webgl: ["ARM", "Mali-G710 MC10"],
  },
  {
    key: "xiaomi13", name: "Xiaomi 13", kind: "android",
    os: "Android", browser: "Chrome", build: "2211133G",
    android: ["13", "14"], chrome: ["140.0.0.0", "139.0.0.0"],
    screen: [393, 873], dpr: 2.75, hc: [8], mem: [8],
    webgl: ["Qualcomm", "Adreno (TM) 740"],
  },
  {
    key: "redminote12", name: "Redmi Note 12", kind: "android",
    os: "Android", browser: "Chrome", build: "22111317G",
    android: ["12", "13"], chrome: ["139.0.0.0", "138.0.0.0"],
    screen: [393, 873], dpr: 2.75, hc: [8], mem: [4, 6],
    webgl: ["Qualcomm", "Adreno (TM) 610"],
  },
  {
    key: "oneplus11", name: "OnePlus 11", kind: "android",
    os: "Android", browser: "Chrome", build: "CPH2449",
    android: ["13", "14"], chrome: ["140.0.0.0", "139.0.0.0"],
    screen: [412, 919], dpr: 3.5, hc: [8], mem: [8],
    webgl: ["Qualcomm", "Adreno (TM) 740"],
  },
];

const LOCALE_BY_CC = {
  US: "en-US", GB: "en-GB", CA: "en-CA", AU: "en-AU", NZ: "en-NZ", IE: "en-IE",
  IN: "en-IN", PK: "en-PK", PH: "en-PH", SG: "en-SG", MY: "en-MY", NG: "en-NG",
  KE: "en-KE", GH: "en-GH", ZA: "en-ZA",
  EG: "ar-EG", SA: "ar-SA", AE: "ar-AE", KW: "ar-KW", QA: "ar-QA", BH: "ar-BH",
  OM: "ar-OM", JO: "ar-JO", LB: "ar-LB", IQ: "ar-IQ", MA: "ar-MA", DZ: "ar-DZ",
  TN: "ar-TN", LY: "ar-LY", SD: "ar-SD",
  DE: "de-DE", FR: "fr-FR", IT: "it-IT", ES: "es-ES", NL: "nl-NL", SE: "sv-SE",
  NO: "nb-NO", DK: "da-DK", FI: "fi-FI", PL: "pl-PL", PT: "pt-PT", CH: "de-CH",
  AT: "de-AT", BE: "nl-BE", TR: "tr-TR", RU: "ru-RU", UA: "uk-UA",
  BR: "pt-BR", MX: "es-MX", AR: "es-AR", CL: "es-CL", CO: "es-CO", PE: "es-PE",
  ID: "id-ID", TH: "th-TH", VN: "vi-VN", JP: "ja-JP", KR: "ko-KR", CN: "zh-CN",
  TW: "zh-TW", HK: "zh-HK",
};

const TZ_BY_CC = {
  US: "America/New_York", CA: "America/Toronto", GB: "Europe/London",
  DE: "Europe/Berlin", FR: "Europe/Paris", IT: "Europe/Rome", ES: "Europe/Madrid",
  NL: "Europe/Amsterdam", SE: "Europe/Stockholm", NO: "Europe/Oslo",
  DK: "Europe/Copenhagen", FI: "Europe/Helsinki", PL: "Europe/Warsaw",
  PT: "Europe/Lisbon", CH: "Europe/Zurich", AT: "Europe/Vienna",
  BE: "Europe/Brussels", IE: "Europe/Dublin", TR: "Europe/Istanbul",
  RU: "Europe/Moscow", UA: "Europe/Kyiv",
  EG: "Africa/Cairo", SA: "Asia/Riyadh", AE: "Asia/Dubai", KW: "Asia/Kuwait",
  QA: "Asia/Qatar", BH: "Asia/Bahrain", OM: "Asia/Muscat", JO: "Asia/Amman",
  LB: "Asia/Beirut", IQ: "Asia/Baghdad", MA: "Africa/Casablanca",
  DZ: "Africa/Algiers", TN: "Africa/Tunis", LY: "Africa/Tripoli",
  SD: "Africa/Khartoum",
  IN: "Asia/Kolkata", PK: "Asia/Karachi", BD: "Asia/Dhaka", ID: "Asia/Jakarta",
  MY: "Asia/Kuala_Lumpur", PH: "Asia/Manila", TH: "Asia/Bangkok",
  VN: "Asia/Ho_Chi_Minh", SG: "Asia/Singapore", HK: "Asia/Hong_Kong",
  TW: "Asia/Taipei", JP: "Asia/Tokyo", KR: "Asia/Seoul", CN: "Asia/Shanghai",
  AU: "Australia/Sydney", NZ: "Pacific/Auckland", BR: "America/Sao_Paulo",
  MX: "America/Mexico_City", AR: "America/Argentina/Buenos_Aires",
  CL: "America/Santiago", CO: "America/Bogota", PE: "America/Lima",
  ZA: "Africa/Johannesburg", NG: "Africa/Lagos", KE: "Africa/Nairobi",
  GH: "Africa/Accra",
};

const FONTS_IOS = [
  "-apple-system", "Helvetica Neue", "Helvetica", "Arial", "Courier New",
  "Georgia", "Times New Roman", "Verdana", "Trebuchet MS", "Arial Hebrew",
  "Geeza Pro", "Menlo", "Monaco",
];
const FONTS_ANDROID = [
  "Roboto", "Noto Sans", "Arial", "sans-serif", "monospace", "Droid Sans",
  "Droid Serif", "Noto Naskh Arabic", "Noto Sans Arabic", "sans-serif-condensed",
];

function normCC(v) {
  return String(v || "").trim().toUpperCase().replace(/[^A-Z]/g, "").slice(0, 2);
}

function resolveContext(country, locale) {
  const raw = String(locale || "").trim().replace("_", "-");
  if (/^[a-z]{2}-[A-Za-z]{2}$/.test(raw)) {
    const cc = raw.split("-")[1].toUpperCase();
    return { locale: raw, country: cc };
  }
  const cc = normCC(country) || "US";
  return { locale: LOCALE_BY_CC[cc] || "en-US", country: cc };
}

function acceptLanguage(locale) {
  const [lang] = locale.split("-");
  if (lang === "en") return `${locale},en;q=0.9`;
  const list = [`${locale}`, `${lang};q=0.9`, "en-US;q=0.8"];
  if (locale !== "en-US") list.push("en;q=0.7");
  return list.join(",");
}

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(arr, rnd) {
  return arr[Math.min(arr.length - 1, Math.floor(rnd() * arr.length))];
}

function buildProfile({ model, seed, country, locale, account } = {}) {
  const dev = CATALOG.find((d) => d.key === model) || CATALOG[0];
  const ctx = resolveContext(country, locale);
  const seedStr = String(seed || "bm-default").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64) || "bm-default";
  const accStr = String(account || "").replace(/[^a-zA-Z0-9_]/g, "").slice(0, 40);

  const digest = crypto.createHash("sha256")
    .update(`${seedStr}|${dev.key}|${ctx.locale}|${ctx.country}|${accStr}`)
    .digest();
  const rnd = mulberry32(digest.readUInt32LE(0));

  let ua, osVersion, browserVersion, clientHints = null;

  if (dev.kind === "ios") {
    osVersion = pick(dev.ios, rnd);
    browserVersion = osVersion;
    ua = IOS_UA
      .replace(/{ios}/g, osVersion.replace(/\./g, "_"))
      .replace(/{safari}/g, osVersion);
  } else {
    osVersion = pick(dev.android, rnd);
    browserVersion = pick(dev.chrome, rnd);
    const major = browserVersion.split(".")[0];
    ua = ANDROID_UA
      .replace("{android}", osVersion)
      .replace("{model}", dev.build)
      .replace("{chrome}", browserVersion);
    clientHints = {
      brands: `"Google Chrome";v="${major}", "Chromium";v="${major}", "Not_A Brand";v="24"`,
      fullVersionList: `"Google Chrome";v="${browserVersion}", "Chromium";v="${browserVersion}", "Not_A Brand";v="24.0.0.0"`,
      platform: "Android",
      mobile: true,
    };
  }

  const hardwareConcurrency = pick(dev.hc, rnd);
  const deviceMemory = dev.mem ? pick(dev.mem, rnd) : null;
  const [screenW, screenH] = dev.screen;
  const chromePx = dev.kind === "ios" ? 106 : 132;
  const viewportH = Math.max(480, screenH - chromePx - Math.floor(rnd() * 6));

  const langList = [ctx.locale, ctx.locale.split("-")[0]];
  if (!langList.includes("en-US")) langList.push("en-US");

  const headers = {
    "User-Agent": ua,
    "Accept-Language": acceptLanguage(ctx.locale),
    "Accept": "*/*",
    "Sec-Fetch-Dest": "empty",
    "Sec-Fetch-Mode": "cors",
    "Sec-Fetch-Site": "same-origin",
  };
  if (clientHints) {
    headers["Sec-CH-UA"] = clientHints.brands;
    headers["Sec-CH-UA-Mobile"] = "?1";
    headers["Sec-CH-UA-Platform"] = '"Android"';
  }

  const id = digest.toString("hex").slice(0, 16);
  return {
    id,
    seedHash: digest.toString("hex").slice(0, 12),
    model: dev.key,
    name: dev.name,
    kind: dev.kind,
    os: dev.os,
    osVersion,
    browser: dev.browser,
    browserVersion,
    ua,
    platform: dev.kind === "ios" ? "iPhone" : "Linux armv8l",
    vendor: dev.kind === "ios" ? "Apple Computer, Inc." : "Google Inc.",
    screen: {
      width: screenW,
      height: screenH,
      availWidth: screenW,
      availHeight: screenH - (dev.kind === "ios" ? 0 : 24),
      colorDepth: 24,
      pixelDepth: 24,
    },
    viewport: { width: screenW, height: viewportH },
    dpr: dev.dpr,
    timezone: TZ_BY_CC[ctx.country] || "UTC",
    country: ctx.country,
    locale: ctx.locale,
    languages: langList,
    acceptLanguage: acceptLanguage(ctx.locale),
    hardwareConcurrency,
    deviceMemory,
    maxTouchPoints: 5,
    webgl: { vendor: dev.webgl[0], renderer: dev.webgl[1] },
    fonts: dev.kind === "ios" ? FONTS_IOS.slice() : FONTS_ANDROID.slice(),
    canvasNoise: digest.toString("hex").slice(0, 12),
    audioNoise: Number((rnd() * 2 - 1).toFixed(6)),
    doNotTrack: rnd() < 0.12 ? "1" : null,
    colorScheme: rnd() < 0.65 ? "light" : "dark",
    reducedMotion: rnd() < 0.05,
    clientHints,
    headers,
  };
}

function applyDeviceHeaders(headers, device, opts = {}) {
  const out = { ...(headers || {}) };
  if (!device || !device.headers) return out;
  Object.assign(out, device.headers);
  if (opts.site) out["Sec-Fetch-Site"] = opts.site;
  if (opts.origin) out["Origin"] = opts.origin;
  if (opts.referer) out["Referer"] = opts.referer;
  if (opts.accept) out["Accept"] = opts.accept;
  return out;
}

function normalizeModel(model) {
  return CATALOG.some((d) => d.key === model) ? model : CATALOG[0].key;
}

function list() {
  return CATALOG.map((d) => ({
    key: d.key,
    name: d.name,
    os: d.os,
    browser: d.browser,
    screen: d.screen.join("×"),
    dpr: d.dpr,
  }));
}

let _fallback = null;
function defaultProfile() {
  if (!_fallback) {
    _fallback = buildProfile({ model: "pixel8pro", seed: "bm-fallback", country: "US" });
  }
  return _fallback;
}

module.exports = {
  buildProfile,
  applyDeviceHeaders,
  normalizeModel,
  defaultProfile,
  list,
  resolveContext,
};
