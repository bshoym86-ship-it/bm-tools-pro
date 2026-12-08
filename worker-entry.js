import { httpServerHandler } from "cloudflare:node";

globalThis.__BM_WORKER__ = true;
const serverModule = await import("./server.js");
const app = serverModule.default || serverModule;

app.listen(3000);
const expressHandler = httpServerHandler({ port: 3000 });

export default {
  async fetch(request, env, ctx) {
    process.env.SUPABASE_URL = env.SUPABASE_URL || "";
    process.env.SUPABASE_SERVICE_KEY = env.SUPABASE_SERVICE_KEY || "";
    process.env.ADMIN_PASSWORD = env.ADMIN_PASSWORD || "";
    process.env.TEMP_LOGIN_EMAIL = env.TEMP_LOGIN_EMAIL || "";
    process.env.TEMP_LOGIN_PASSWORD = env.TEMP_LOGIN_PASSWORD || "";
    process.env.TEMP_LOGIN_NAME = env.TEMP_LOGIN_NAME || "";

    const url = new URL(request.url);

    if (url.pathname.replace(/\/+$/, "").toLowerCase() === "/admin") {
      const assetUrl = new URL("/admin.html", request.url);
      return env.ASSETS.fetch(new Request(assetUrl, request));
    }

    if (!url.pathname.startsWith("/api/")) {
      return env.ASSETS.fetch(request);
    }

    return expressHandler.fetch(request, env, ctx);
  },
};
