const API_ORIGIN = "https://bm-tools-pro.bm-tools-pro.workers.dev";

export default {
  async fetch(request, env) {
    const incoming = new URL(request.url);

    if (incoming.pathname.startsWith("/api/")) {
      const target = new URL(incoming.pathname + incoming.search, API_ORIGIN);
      return fetch(new Request(target, request));
    }

    if (incoming.pathname.replace(/\/+$/, "").toLowerCase() === "/admin") {
      const assetUrl = new URL("/admin.html", request.url);
      return env.ASSETS.fetch(new Request(assetUrl, request));
    }

    return env.ASSETS.fetch(request);
  },
};
