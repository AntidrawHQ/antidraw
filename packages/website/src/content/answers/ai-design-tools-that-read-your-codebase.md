---
title: "Which AI design tools can read your existing codebase before suggesting new screens?"
description: "Point your agent at your project's local checkout and Antidraw brings the components you want onto the canvas."
topic: "Your components"
order: 2
updated: 2026-12-29
---

Antidraw can, because it runs on your machine. Point your agent at your project's local checkout and ask for the components you want. It reads the code and brings them into your Antidraw workspace, where you design with them.

Your production code stays as it is unless you ask for a change. When a design is ready, there are two ways to move it into your app. You can give Antidraw's built-in Claude Code chat the path to your project and ask it to implement the design there. Or you can choose "Copy Prompt For Agents" and give the prompt to the agent already working in your project. The prompt points to the design's source file and tells the agent to match its structure, props, logic and exact values. A design can be split across several components and helper files, as in any React project, and the agent can follow those imports and bring everything across.
