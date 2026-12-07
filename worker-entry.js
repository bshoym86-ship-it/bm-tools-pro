import { createRequire } from "node:module";
import { httpServerHandler } from "cloudflare:node";

const require = createRequire(import.meta.url);
globalThis.__BM_WORKER__ = true;
const app = require("./server.js");

app.listen(3000);
const expressHandler = httpServerHandler({ port: 3000 });

export default {
  async fetch(request, env, ctx) {
    process.env.SUPABASE_URL = env.SUPABASE_URL || "";
    process.env.SUPABASE_SERVICE_KEY = env.SUPABASE_SERVICE_KEY || "";
    process.env.ADMIN_PASSWORD = env.ADMIN_PASSWORD || "";

    const url = new URL(request.url);

    if (url.pathname === "/admin") {
      const assetUrl = new URL("/admin.html", request.url);
      return env.ASSETS.fetch(new Request(assetUrl, request));
    }

    if (!url.pathname.startsWith("/api/")) {
      return env.ASSETS.fetch(request);
    }

    return expressHandler.fetch(request, env, ctx);
  },
};
