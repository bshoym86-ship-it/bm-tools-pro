"use strict";

// Cloudflare Workers adapter for the existing Express application.
globalThis.__BM_WORKER__ = true;

const { httpServerHandler } = require("cloudflare:node");
const app = require("./server.js");

app.listen(3000);
const expressHandler = httpServerHandler({ port: 3000 });

module.exports = {
  async fetch(request, env, ctx) {
    // The application currently reads configuration through process.env.
    // Values are assigned per request from Worker bindings and secrets.
    process.env.SUPABASE_URL = env.SUPABASE_URL || "";
    process.env.SUPABASE_SERVICE_KEY = env.SUPABASE_SERVICE_KEY || "";
    process.env.ADMIN_PASSWORD = env.ADMIN_PASSWORD || "";

    const url = new URL(request.url);

    // Static HTML is served by Cloudflare Workers Assets. The /admin route
    // remains compatible with the original Express URL.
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
