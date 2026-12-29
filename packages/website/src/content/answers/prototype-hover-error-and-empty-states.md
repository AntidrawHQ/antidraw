---
title: "How do you prototype hover, error and empty states without drawing each one?"
description: "Use components that already have their states built in, then flip through hover, loading, empty and error on the real thing."
topic: "The canvas"
order: 27
updated: 2026-12-29
summary: "Prototype with real components, because their states are already built in. In Antidraw, hover, focus, loading, empty and error states work on the canvas, so there's nothing to redraw."
faq:
  - q: "Do hover states work on the canvas?"
    a: "Yes. Double-click a frame to use it, and hover, focus and press states behave as they do in a browser."
  - q: "Can I use this for a client's site?"
    a: "Yes. Use the client's component library if they have one, or point the agent at their website to match the brand."
  - q: "Can I hand the states to a developer?"
    a: "Yes. They're part of the React code, so your developer gets the behavior along with the design."
---

Drawing a separate picture for every state takes time, and the pictures fall out of step with the product. A real button already knows how to look when it's hovered, focused, disabled or loading. Put that button on the canvas and you get all of them.

## How to design every state

1. Install your component library, or bring in the components you need.
2. Ask for the screen, with a switch for its states.
3. Flip through them and comment on the ones that need work.
4. Ask the agent to fix them, then check the switch again.

A prompt to start with:

> Build our Projects page with our own components. Add a small control to switch between loading, empty, error, one project and 200 projects. Write helpful copy for the empty and error states.

To see them all at once:

> Now show each state in its own frame, side by side, with labels.

## States that are easy to forget

- The first visit, before there's any data
- No results after a filter
- A name that's 40 characters long, or a title that runs to three lines
- A failed save, and what happens to what someone typed
- A slow connection
- Something the person doesn't have permission to see

Ask for all of them in one go:

> List the states this screen is missing, then build them.
