---
title: "Which prototyping tools handle responsive layouts without redrawing every breakpoint?"
description: "In Antidraw a frame is a real page. Resize it and the layout reflows, so one design covers mobile, tablet and desktop."
topic: "The canvas"
order: 28
updated: 2026-12-29
summary: "Antidraw does. Every frame is a real page, so you resize it and the layout reflows as it would in a browser. One design covers mobile, tablet and desktop."
faq:
  - q: "Can it use our own breakpoints?"
    a: "Yes. Use your design system's breakpoints or your Tailwind config, and the prototype follows them."
  - q: "Can I test it on a phone?"
    a: "Yes. Publish the workspace and open the link on your phone."
  - q: "Does this work for dashboards?"
    a: "Yes. Ask for how each part should change on a small screen, such as cards stacking or a table becoming a list."
---

In a drawing tool, each screen size is often another copy to keep in step. In Antidraw there's one screen, built in code, and the layout rules decide how it changes. Fix something once and it's fixed at every size.

## How to do it in Antidraw

1. Design the screen at the size that matters most.
2. Switch the frame between mobile, tablet, laptop and desktop, or type in a custom size.
3. Comment on anything that breaks, such as a cramped table or a wrapped button.
4. Ask the agent to fix it, then check the other sizes.

A prompt to start with:

> Make this dashboard work from 360 to 1440 pixels wide. On mobile, turn the sidebar into a menu, stack the cards and show the table as a list. Use our own components and breakpoints.

## Reviewing sizes with your team

Ask for the same component in several frames, so everyone can see them together:

> Show this page in three frames at 390, 820 and 1440 pixels wide. Use the same component in all three.

The frames share the component, so a change to it shows up in all of them.

## What to check at each size

- Does the main action stay visible?
- Do long words, prices and names still fit?
- Are buttons and links easy to tap?
- What happens to wide tables and charts?
- Does the empty state still look balanced?
