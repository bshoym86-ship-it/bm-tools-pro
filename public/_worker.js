const API_ORIGIN = "https://bm-tools-pro.bm-tools-pro.workers.dev";

export default {
  async fetch(request, env) {
    const incoming = new URL(request.url);

    if (incoming.pathname.startsWith("/api/")) {
      const target = new URL(incoming.pathname + incoming.search, API_ORIGIN);
      return fetch(new Request(target, request));
    }

    if (incoming.pathname.replace(/\/+$/, "").toLowerCase() === "/admin") {
      // Pages' asset resolver maps the clean /admin URL to admin.html.
      // Fetching /admin.html here would trigger the clean-URL redirect again.
      return env.ASSETS.fetch(request);
    }

    return env.ASSETS.fetch(request);
  },
};
