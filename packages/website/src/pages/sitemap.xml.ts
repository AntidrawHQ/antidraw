import type { APIRoute } from "astro"
import { getCollection } from "astro:content"

// Every page on the site: an answer is listed once its file is added, any other
// page is added here.
export const GET: APIRoute = async ({ site }) => {
  const answers = (await getCollection("answers")).sort((a, b) => a.data.order - b.data.order)
  const urls = [
    ...["/", "/privacy/", "/terms/", "/answers/"].map((path) => `  <url><loc>${new URL(path, site).href}</loc></url>`),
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
