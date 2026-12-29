---
title: "Which AI design tools can prototype with your own components?"
description: "Antidraw runs your real React project on a canvas, so your agent designs with your actual components instead of lookalikes."
topic: "Your components"
order: 1
updated: 2026-12-29
---

Antidraw can. An Antidraw project is a normal Vite + React project, and the canvas shows it running from its own dev server. If your components are in an npm package, your agent runs `npm install` and designs with them directly. There's no conversion step: many design tools make you rebuild components in their own format, so you end up designing with a copy.

It runs locally, and it works with the coding agent and subscription you already have. Antidraw's MCP points the agent to the project folder, and from there it writes code as it would in any other project.

There's no approved list of packages and no cut-down version of React. If a React component is on npm and runs in the browser, you can install it and design with it: shadcn/ui, Mantine, a chart library, an animation library or your own design system.
