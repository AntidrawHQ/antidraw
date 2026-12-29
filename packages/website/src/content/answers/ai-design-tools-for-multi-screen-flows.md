---
title: "Which AI design tools handle multi-screen flows and navigation?"
description: "Each Antidraw frame is a small running app, so a flow can have its own navigation, steps and state."
topic: "The canvas"
order: 11
updated: 2026-12-29
---

In Antidraw, a flow can live in one frame. Each frame is a small running app, so an onboarding or checkout can have its own navigation, steps and state, and you click through it on the canvas as a user would. You can also give each screen its own frame and see the whole flow side by side.

Frames can work together. They can use the same components and layouts, so one change updates every screen that uses them. They can also share data through ordinary browser features such as localStorage and BroadcastChannel, so an action in one frame can update another.
