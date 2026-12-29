---
title: "Which AI design tools can import work from Figma or Claude Design?"
description: "Start from a Figma link, exported HTML or a screenshot, and your agent rebuilds it in Antidraw as a React frame."
topic: "Working together"
order: 14
updated: 2026-12-29
sources:
  - https://support.claude.com/en/articles/17440474-move-from-standalone-claude-design-to-claude
summary: "In Antidraw, your coding agent does the importing. Give it a Figma link, exported files or a screenshot, and it rebuilds the design as a live React frame."
faq:
  - q: "Can I import a screenshot of a live product?"
    a: "Yes. Attach it and the agent rebuilds the screen, using your design system if the workspace has one."
  - q: "Can it use our components instead of copying the pixels?"
    a: "Yes. Tell the agent to match each part to your components, and to list any it couldn't match."
  - q: "Can I bring in work from other AI design tools?"
    a: "Yes, if you can export code or HTML, or take a screenshot."
---

With Antidraw, your coding agent does the importing, so you can start from whatever you have:

- **Figma:** connect Figma's MCP server to your agent, share a link to the design and ask for it in your Antidraw workspace. The agent reads the design and builds it as a React frame.
- **HTML or code:** give the agent the exported files from Claude Design or another tool, and it turns them into a frame.
- **Screenshots:** paste an image and ask the agent to recreate it.

Ask it to use your own components as it goes, and the design you bring in becomes a working screen made from your design system.

## Moving a design from Figma

1. Connect Figma's MCP server to your coding agent.
2. Copy the link to the Figma frame.
3. Ask for it in Antidraw:

> Get this Figma frame [link] and build it as a frame in my Antidraw workspace. Use our components from @acme/ui wherever there's a match, and tell me about anything that didn't have one.

## Moving a project from Claude Design

Claude Design's standalone app closed on December 14, 2026. Projects from it can be downloaded from the Artifacts page in Claude.

1. In Claude, open the Artifacts page, find the project and choose "Download project".
2. Unzip it, and give your agent the folder's path:

> Read the design files in ~/Downloads/my-project. Rebuild each screen as its own React frame, using our components.

## What you gain by moving

An imported design becomes a working screen. Buttons and menus come from your component library, the layout reflows at different sizes, and the result is React code your team can use.
