import { defineCollection } from "astro:content"
import { glob } from "astro/loaders"
import { z } from "astro/zod"

// The pages under /answers: one question each, one Markdown file each. The file's name is its address.
const answers = defineCollection({
  loader: glob({ pattern: "*.md", base: "./src/content/answers" }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    // The answer in a sentence or two, at the top of the page.
    summary: z.string(),
    faq: z.array(z.object({ q: z.string(), a: z.string() })),
    topic: z.enum(["Your components", "Coding agents", "The canvas", "Working together", "Demos and launches", "Pricing and security", "Comparisons"]),
    order: z.number(),
    updated: z.coerce.date(),
    // Pages the answer's claims about other tools come from.
    sources: z.array(z.url()).default([]),
  }),
})

export const collections = { answers }
