---
title: "Antidraw vs Paper: which design canvas works with your React components?"
description: "Paper's canvas is built on HTML and CSS. Antidraw's canvas runs your real React components, with their logic and state."
topic: "Comparisons"
order: 122
updated: 2026-12-29
sources:
  - https://paper.design/roadmap
  - https://paper.design/docs/mcp
  - https://paper.design/pricing
summary: "Both are canvases that work with coding agents. Paper's is built on HTML and CSS. Antidraw's runs your real React components, so designs behave like your product."
faq:
  - q: "Do both work with Claude Code and Codex?"
    a: "Yes, both have an MCP server. Antidraw also has a built-in chat that runs Claude Code."
  - q: "Can I bring a Paper design into Antidraw?"
    a: "Yes. Copy it out of Paper as code, give it to your agent, and ask for a React frame that uses your components."
  - q: "Is Antidraw free?"
    a: "Yes, for individuals working locally, and it's open source under the MIT license."
---

Antidraw puts your real React project on a canvas, on your own computer. Your components run there with their logic, state and animations, and your own coding agent does the designing.

Paper has a canvas built on HTML and CSS, and its roadmap lists using your code components as in progress. In Antidraw, your React components already run on the canvas, with their interactions and animations, so you can build and try a complete web experience.

Agents work differently in each. Paper's MCP server gives them its own design commands. Antidraw's gives them a normal project folder, so they write and edit files as they would in any codebase.

Any React package on npm that runs in the browser works, with no approved list to stick to. Antidraw is free for individuals working locally, and open source under the MIT license.

## Side by side

| | Paper | Antidraw |
|---|---|---|
| What's on the canvas | HTML and CSS | Running React apps |
| Your code components | Listed as in progress on its roadmap | Work today |
| How agents design | Through Paper's MCP commands | By editing files in a project folder |
| MCP usage | 100 calls a week on the free plan | No limit from Antidraw |
| Getting to production | Export the design as code | It's React in a project folder |

## When to choose Antidraw

- You want to design with your own React components.
- You want to click through a design, with real state, data and motion.
- You want your agent to work the way it does in your codebase.
- You want to use libraries such as shadcn/ui, Motion or Recharts directly.

A prompt to try the difference:

> Install Motion and shadcn/ui. Build a draggable kanban board with realistic tasks, and make the cards spring into place.
