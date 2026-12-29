---
title: "AI designs don't look like our product. What are teams using instead?"
description: "AI designs look generic when the tool can't use your components. Antidraw puts your real React project on a canvas."
topic: "Your components"
order: 4
updated: 2026-12-29
summary: "Teams are moving to tools that design with their real components. Antidraw runs your React project on a canvas, so new screens are made of the same parts as your product."
faq:
  - q: "Can it match our brand without a design system?"
    a: "Yes. Choose \"Point at your website and build in your brand\". The agent pulls the colors, fonts, logo, spacing and voice from your site, and shows you what it found before it builds."
  - q: "Can we design every state, not just the ideal one?"
    a: "Yes. Ask for the loading, empty and error states, or the longest name a customer might have. They're all real states of the real component."
  - q: "Does it work for products that aren't built in React?"
    a: "You can still design screens in your brand from your website or screenshots. Teams with a React product also get to use their own components."
---

AI output looks generic when the tool can't use your components. It draws something similar in its own format, without the logic and states your real components have. To make it behave like your product, someone has to rebuild that logic for the design tool, then translate it back into React, and do it again whenever something changes.

Antidraw puts a real React project on a canvas. Your components arrive with their logic, state and styles, and the agent builds new screens out of them. Any npm package your product uses, such as a chart or animation library, is one install away.

## How to get screens that look like yours

1. **Bring in the real parts.** Install your design system, or point the agent at your codebase.
2. **Show it a good example.** Ask it to study one of your best screens before designing a new one.
3. **Set the rule.** Tell it to use only your components and tokens.
4. **Refine on the canvas.** Comment on anything that feels off, and the agent fixes it in the code.

A prompt to start with:

> Use only components and tokens from @acme/ui. Look at how our Projects page handles headers, filters and empty states, then design an Invoices page the same way.

## Lookalike or real component?

| | A lookalike | Your real component |
|---|---|---|
| Appearance | Close at first, then drifts | The same as your product |
| Hover, focus and disabled states | Redrawn, if they're there | Built in |
| Logic and data | Rebuilt for the design tool | Comes with the component |
| When the design system changes | Redraw it | Update the package |
| Handing it to engineering | Translate it into code | It's already code |
