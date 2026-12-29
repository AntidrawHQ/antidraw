---
title: "What's the best design MCP for Claude Code, Cursor or Codex?"
description: "Antidraw's MCP gives your agent a normal React project folder, so it designs with the file tools it already uses for code."
topic: "Coding agents"
order: 5
updated: 2026-12-29
summary: "For designing with real React components, use Antidraw's MCP server. It gives your agent a project folder and your canvas feedback, and the agent designs by writing code with the tools it already knows."
faq:
  - q: "Does it work with Claude Code?"
    a: "Yes, in two ways. Antidraw has a built-in chat that runs Claude Code, and you can also add its MCP server to Claude Code in your terminal."
  - q: "Do I need to add it to every project?"
    a: "No. For Claude Code, Codex and Pi, you add it once and it's available in every project."
  - q: "Is the MCP server free?"
    a: "Yes. It's part of Antidraw, which is free for individuals working locally and open source under the MIT license."
---

Antidraw's MCP gives your agent a folder. It returns the path to your Antidraw workspace, a normal React project, and the agent works there with the file and shell tools it already uses for code. Each design is a .tsx file, and the canvas updates when the file is saved.

With many design MCPs, the agent builds the design through the tool's own commands, one call after another. In Antidraw it can write or change a whole screen in one file edit, and search, refactor and reuse code across designs as it would in any codebase. The few tools Antidraw's MCP does add cover what isn't in the files: comments you've pinned on the canvas, the element you've selected and style changes you've made by hand.

Antidraw can add itself to Claude Code, Codex, Cursor, VS Code, OpenCode and Pi. Other agents that support MCP can be set up by hand.

## How to set it up

1. Install Antidraw and open a workspace.
2. Open the MCP setup and choose **Add** next to your agent. Claude Code, Codex, OpenCode and Pi can also be added with one terminal command, which Antidraw shows you.
3. Ask your agent to design something.

A prompt to start with:

> Use Antidraw. Design three versions of a pricing page in the open workspace, each as its own frame, using shadcn/ui.

When you've left comments on the canvas:

> Get my comments from Antidraw, make the changes and mark each one done.

## What the agent gets

| Your agent can | How |
|---|---|
| Find the project | Antidraw gives it the open workspace's folder |
| Create and edit designs | It writes .tsx files with its own tools |
| See your feedback | It reads your comments, with the element each one is on |
| Know what you're pointing at | It reads the element you've selected |
| Apply your manual changes | It reads your Design panel edits and writes them into the code |
| Check its work | It opens a frame's preview and reads the dev server's log |
