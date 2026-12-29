---
title: "Which AI design tools can read your existing codebase before suggesting new screens?"
description: "Point your agent at your project's local checkout and Antidraw brings the components you want onto the canvas."
topic: "Your components"
order: 2
updated: 2026-12-29
summary: "Antidraw can. It runs on your computer, so you give your agent the path to your project, and it reads your components, tokens and patterns before it designs anything."
faq:
  - q: "Will Antidraw change my production code?"
    a: "Only if you ask it to. The codebase starter tells the agent to read your project without changing anything, and designs are built in a separate workspace."
  - q: "Do I have to connect GitHub?"
    a: "No. The agent reads the copy of the project that's already on your computer."
  - q: "Can I start from a screenshot instead?"
    a: "Yes. Attach one, and the agent rebuilds the screen on the canvas, using your design system if the workspace has it."
---

Antidraw can, because it runs on your machine. Point your agent at your project's local checkout and ask for the components you want. It reads the code and brings them into your Antidraw workspace, where you design with them.

Your production code stays as it is unless you ask for a change. When a design is ready, there are two ways to move it into your app. You can give Antidraw's built-in Claude Code chat the path to your project and ask it to implement the design there. Or you can choose "Copy Prompt For Agents" and give the prompt to the agent already working in your project. The prompt points to the design's source file and tells the agent to match its structure, props, logic and exact values. A design can be split across several components and helper files, as in any React project, and the agent can follow those imports and bring everything across.

## How to do it in Antidraw

1. In a new workspace, choose "Build from a codebase on your machine".
2. Give the agent your project's folder path and say what to build.
3. It reads the project without changing anything, then summarizes the components, design tokens, styles and conventions it found.
4. It builds your screen in the Antidraw workspace, following those patterns.

A prompt to start with:

> Read ~/code/acme-web without changing anything. Find the components and styles our settings pages use, then design a new notifications page that looks like it belongs there.

## Taking the design back to your app

Select the frame, open its code and choose "Copy Prompt For Agents". Paste that into the agent working in your app. You can also ask the chat in Antidraw to do it directly:

> Implement the NotificationsSettings frame in ~/code/acme-web. Use the project's own components and follow its conventions.
