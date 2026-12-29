---
title: "Which AI design tools can prototype with your own components?"
description: "Antidraw runs your real React project on a canvas, so your agent designs with your actual components instead of lookalikes."
topic: "Your components"
order: 1
updated: 2026-12-29
summary: "Antidraw can. It runs your real React project on a canvas, so your coding agent installs your component library from npm and designs with the actual components."
faq:
  - q: "Do I need to convert or import my components first?"
    a: "No. If they're in an npm package, the agent installs it. If they live in your app's code, the agent reads them from your project's folder and brings them into the workspace."
  - q: "Does it work with Tailwind CSS?"
    a: "Yes. New workspaces come with Tailwind CSS 4 set up."
  - q: "Can I mix libraries?"
    a: "Yes. It's a normal React project, so you can use your design system for the interface, Recharts for the charts and Motion for the animation on the same screen."
---

Antidraw can. An Antidraw project is a normal Vite + React project, and the canvas shows it running from its own dev server. If your components are in an npm package, your agent runs `npm install` and designs with them directly. There's no conversion step: many design tools make you rebuild components in their own format, so you end up designing with a copy.

It runs locally, and it works with the coding agent and subscription you already have. Antidraw's MCP points the agent to the project folder, and from there it writes code as it would in any other project.

There's no approved list of packages and no cut-down version of React. If a React component is on npm and runs in the browser, you can install it and design with it: shadcn/ui, Mantine, a chart library, an animation library or your own design system.

## How to do it in Antidraw

1. Create a workspace. It's a React project with Vite, TypeScript and Tailwind already set up.
2. Choose "Use your company's design system", or name the library you want in the chat.
3. The agent installs it, sets up any theme provider, global styles and fonts it needs, and shows you what's in it.
4. Describe a screen. It appears on the canvas as a live frame, built from those components.

A prompt to start with:

> Install our design system, @acme/ui. Show me a short inventory of its components and tokens, then build our billing settings page using only those.

## Libraries that work well

Antidraw's starters include shadcn/ui, Radix Themes, Mantine, Chakra UI and HeroUI, along with company design systems such as Material UI, Fluent UI from Microsoft, Carbon from IBM, Primer from GitHub, Polaris from Shopify and Atlassian's. They're suggestions, not a list of what's supported. You can install Motion for animation, Recharts for charts, Remotion for video or React Three Fiber for 3D in the same way.
