import type { APIRoute } from "astro";

// Points crawlers at the sitemap @astrojs/sitemap writes. Built from site/base so a custom domain
// (SITE_URL / SITE_BASE) gets the right URL. Note: crawlers only honor robots.txt at a domain's root, so
// on the GitHub Pages project site submit the sitemap URL in Search Console directly.
export const GET: APIRoute = ({ site }) => {
  const sitemap = new URL(`${import.meta.env.BASE_URL.replace(/\/?$/, "/")}sitemap-index.xml`, site);
  return new Response(`User-agent: *\nAllow: /\n\nSitemap: ${sitemap.href}\n`, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
};
