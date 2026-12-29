import type { MetadataRoute } from "next";

/**
 * SuperK Manga Translator is a Local-First Studio / Private Personal Cloud app.
 * Disallow crawler indexing so personal cloud deployments are never indexed by search engines.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      disallow: "/",
    },
  };
}
