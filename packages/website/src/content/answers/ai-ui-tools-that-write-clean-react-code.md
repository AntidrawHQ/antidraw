---
title: "Which AI UI tools write clean React code, not throwaway prototypes?"
description: "In Antidraw your own coding agent writes ordinary React in a real project, following the standards your team already has."
topic: "Coding agents"
order: 10
updated: 2026-12-29
summary: "In Antidraw, your own coding agent writes standard React and TypeScript in a real project, using your components and following the conventions you give it."
faq:
  - q: "Is it TypeScript?"
    a: "Yes. New workspaces use TypeScript, with a type check and lint command ready to run."
  - q: "Can I put the project in Git?"
    a: "Yes. A workspace is an ordinary folder on your computer."
  - q: "How does the code get into our app?"
    a: "Use \"Copy Prompt For Agents\" on a frame, or ask the built-in chat to implement the design in your project's folder."
---

Antidraw doesn't have its own code generator or format. Your coding agent writes the code, in a real React project, so it can follow the same standards it follows in your product. Give it your team's conventions through its instruction files or skills, and it applies them to designs too: how you name things, split components, handle state and use your design system.

New workspaces come with TypeScript and ESLint set up, and you can swap in your own rules. What you get is ordinary React, built from your own components.

## How to get code your team will recognize

1. **Use your real components.** Most of a clean screen is your design system, used properly.
2. **Give the agent your rules.** Add your conventions to the workspace's instruction file, such as CLAUDE.md or AGENTS.md, or use a skill your team already has.
3. **Bring your lint rules.** Replace the workspace's ESLint config with yours.
4. **Ask for structure.** Tell it how to split components and where helpers should go.

A prompt to start with:

> Follow the conventions in our CLAUDE.md. Split this page into components, move the filtering logic into a hook, then run the type check and lint and fix what they find.

## What a frame is made of

A frame is a .tsx file that exports a React component. It can import other components, hooks, helpers and packages, just like a page in your app. There's no export step and no special format, so you can open the project in any editor, commit it to Git and run it with `npm run dev`.
