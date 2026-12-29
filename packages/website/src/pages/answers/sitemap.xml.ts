import type { APIRoute } from "astro"
import { getCollection } from "astro:content"

// The answers' own sitemap, listed in robots.txt beside the site's.
export const GET: APIRoute = async ({ site }) => {
  const answers = (await getCollection("answers")).sort((a, b) => a.data.order - b.data.order)
  const urls = [
    `  <url><loc>${new URL("/answers/", site).href}</loc></url>`,
    ...answers.map(
      (a) =>
        `  <url><loc>${new URL(`/answers/${a.id}/`, site).href}</loc><lastmod>${a.data.updated.toISOString().slice(0, 10)}</lastmod></url>`,
    ),
  ]
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`,
    { headers: { "content-type": "application/xml" } },
  )
}
