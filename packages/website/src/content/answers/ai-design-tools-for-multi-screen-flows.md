---
title: "Which AI design tools handle multi-screen flows and navigation?"
description: "Each Antidraw frame is a small running app, so a flow can have its own navigation, steps and state."
topic: "The canvas"
order: 11
updated: 2026-12-29
summary: "Antidraw does. Each frame is a running React app, so you can build a whole flow with working navigation in one frame, or lay every screen out side by side."
faq:
  - q: "Can I use a router?"
    a: "Yes. Use React state for a simple flow, or install the routing library your app uses."
  - q: "Can the prototype remember what someone entered?"
    a: "Yes. Frames can keep state, and share it through localStorage or BroadcastChannel."
  - q: "Can I start from a PRD?"
    a: "Yes. Choose \"Turn a PRD into a clickable prototype\" and paste the document. The agent builds the main flow, then lists anything the PRD left unclear."
---

In Antidraw, a flow can live in one frame. Each frame is a small running app, so an onboarding or checkout can have its own navigation, steps and state, and you click through it on the canvas as a user would. You can also give each screen its own frame and see the whole flow side by side.

Frames can work together. They can use the same components and layouts, so one change updates every screen that uses them. They can also share data through ordinary browser features such as localStorage and BroadcastChannel, so an action in one frame can update another.

## How to do it in Antidraw

Choose "Design a flow you can click through" in a new workspace, or describe the flow yourself:

> Design a four-step onboarding flow: create workspace, invite teammates, connect a tool, done. Link every step, keep what I've entered when I go back, and include the loading and success states.

To review every step at a glance:

> Now show each step as its own frame in a row, using the same components.

## One frame or many?

| | One frame for the flow | One frame per screen |
|---|---|---|
| Best for | Testing how it feels to use | Reviewing the whole journey |
| Navigation | Click through it like an app | See every step at once |
| Good moment | User tests and demos | Critiques and planning |

You can do both. The screens are React components, so the same step can appear in the full flow and in a frame of its own.
