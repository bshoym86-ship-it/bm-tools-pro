const API_ORIGIN = "https://bm-tools-pro.bm-tools-pro.workers.dev";

export default {
  async fetch(request, env) {
    const incoming = new URL(request.url);

    if (incoming.pathname.startsWith("/api/")) {
      const target = new URL(incoming.pathname + incoming.search, API_ORIGIN);
      return fetch(new Request(target, request));
    }

    if (incoming.pathname.replace(/\/+$/, "").toLowerCase() === "/admin") {
      // Normalize /ADMIN and /admin/ to the clean route that Pages maps to admin.html.
      const adminUrl = new URL(request.url);
      adminUrl.pathname = "/admin";
      return env.ASSETS.fetch(new Request(adminUrl, request));
    }

    return env.ASSETS.fetch(request);
  },
};
