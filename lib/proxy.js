const { HttpsProxyAgent } = require("https-proxy-agent");
const { SocksProxyAgent } = require("socks-proxy-agent");

/**
 * Parse any proxy format into a normalized URL string.
 * Supported:
 *  - http://host:port
 *  - http://user:pass@host:port
 *  - https://user:pass@host:port
 *  - socks4://host:port
 *  - socks5://user:pass@host:port
 *  - socks5h://user:pass@host:port
 *  - host:port:user:pass
 *  - host:port
 *  - user:pass@host:port  (without protocol)
 */
function parseProxyUrl(raw) {
  if (!raw) return null;
  raw = String(raw).trim().replace(/^["']|["']$/g, "");
  if (!raw) return null;

  // Already has a protocol
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
    try { new URL(raw); return raw; } catch (_) { /* try to fix unescaped credentials */ }
    const m = raw.match(/^([a-z][a-z0-9+.-]*):\/\/([\s\S]*)$/i);
    if (!m) return null;
    const rest = m[2];
    const at = rest.lastIndexOf("@");
    if (at === -1) return null;
    const cred = rest.slice(0, at);
    const hostport = rest.slice(at + 1);
    const c = cred.split(":");
    const user = c.shift();
    const pass = c.join(":");
    if (!hostport) return null;
    return `${m[1]}://${encodeURIComponent(user)}:${encodeURIComponent(pass)}@${hostport}`;
  }

  // user:pass@host:port (password may contain @ or :)
  if (raw.includes("@")) {
    const at = raw.lastIndexOf("@");
    const cred = raw.slice(0, at);
    const hostport = raw.slice(at + 1);
    if (!cred || !hostport) return null;
    const c = cred.split(":");
    const user = c.shift();
    const pass = c.join(":");
    return `http://${encodeURIComponent(user)}:${encodeURIComponent(pass)}@${hostport}`;
  }

  const parts = raw.split(":");

  // host:port:user:pass  (password may contain ":")
  if (parts.length >= 4 && /^\d+$/.test(parts[1])) {
    const host = parts[0];
    const port = parts[1];
    const user = parts[2];
    const pass = parts.slice(3).join(":");
    return `http://${encodeURIComponent(user)}:${encodeURIComponent(pass)}@${host}:${port}`;
  }

  // host:port
  if (parts.length === 2 && /^\d+$/.test(parts[1])) return `http://${raw}`;

  // last resort: assume http
  return `http://${raw}`;
}

/**
 * Build a proxy agent for outgoing requests.
 * Returns null ONLY when no proxy was requested (type "none").
 * Throws when a proxy was requested but cannot be built — never silently
 * falls back to a direct connection.
 */
function buildAgent(proxyConf, settings) {
  if (!proxyConf || proxyConf.type === "none" || !proxyConf.type) return null;

  let proxyUrl = null;

  if (proxyConf.type === "custom") {
    proxyUrl = parseProxyUrl(proxyConf.url);
    if (!proxyUrl) throw new Error("رابط البروكسي الخاص غير صالح");
  } else if (proxyConf.type === "tool") {
    const cc = String(proxyConf.country || "").trim().toUpperCase();
    if (!cc) throw new Error("من فضلك اختر الدولة");

    const customRelays = (settings && settings.customRelays) || {};
    const customUrl = customRelays[cc];
    if (customUrl) {
      proxyUrl = parseProxyUrl(customUrl);
      if (!proxyUrl) throw new Error(`البروكسي المخصص لدولة ${cc} غير صالح`);
    } else {
      const relay = (settings && settings.relay) || {};
      if (!relay.host || !relay.username || !relay.password) {
        throw new Error("بروكسي الأداة غير مضبوط من الإدارة — اختر بروكسي خاص");
      }
      const username = `customer-${relay.username}-cc-${cc.toLowerCase()}`;
      proxyUrl = `https://${encodeURIComponent(username)}:${encodeURIComponent(relay.password)}@${relay.host}:${relay.port || 7777}`;
    }
  } else {
    throw new Error("نوع البروكسي غير معروف");
  }

  if (!proxyUrl) throw new Error("تعذر تجهيز البروكسي");

  let protocol;
  try { protocol = new URL(proxyUrl).protocol.replace(":", "").toLowerCase(); }
  catch (_) { throw new Error("صيغة البروكسي غير صالحة"); }

  try {
    if (protocol.startsWith("socks")) {
      return new SocksProxyAgent(proxyUrl);
    }
    return new HttpsProxyAgent(proxyUrl);
  } catch (e) {
    throw new Error("تعذر إنشاء اتصال بالبروكسي: " + e.message);
  }
}

/**
 * Check if a country is available for the tool relay
 */
function getCountryStatus(cc, settings) {
  cc = (cc || "").toUpperCase();
  if (!cc) return "unknown";
  const disabled = (settings.disabledCountries || []).map(x => x.toUpperCase());
  if (disabled.includes(cc)) return "disabled";
  const customRelays = settings.customRelays || {};
  if (customRelays[cc]) return "available";
  const relay = settings.relay || {};
  if (!relay.username || !relay.password) return "unavailable";
  const enabled = (settings.enabledCountries || []).map(x => x.toUpperCase());
  if (enabled.length === 0 || enabled.includes(cc)) return "available";
  return "unavailable";
}

module.exports = { parseProxyUrl, buildAgent, getCountryStatus };
