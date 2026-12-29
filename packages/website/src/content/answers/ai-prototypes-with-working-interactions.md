---
title: "Which AI design tools make prototypes with real, working interactions?"
description: "Antidraw's frames are running React apps, so menus, tabs, inputs and animations work the way your real components do."
topic: "The canvas"
order: 12
updated: 2026-12-29
summary: "Antidraw does. Every frame is a running React app made from real components, so you can click, type, drag and filter, not just move between pictures."
faq:
  - q: "Can I use real data?"
    a: "Yes. Give the agent a spreadsheet or a sample of your data, and it builds the prototype around it."
  - q: "Can I prototype animations?"
    a: "Yes. Install an animation library such as Motion and tune the movement on the real component."
  - q: "How do I use a frame instead of moving it?"
    a: "Double-click it. You're then inside the prototype, using it like any web page."
---

Antidraw's frames aren't pictures of screens or a set of linked images. Each one is a running React app on the canvas. Menus open, tabs switch, inputs validate and animations play, because your real components are doing the work. Double-click a frame to use it.

Prototypes can hold state and logic, load data and use any npm package that runs in the browser, so you can test how an idea behaves as well as how it looks.

## What you can prototype

- **Data that behaves:** sorting, search, filters, totals and pricing calculations, using a sample of your own data
- **Motion you can feel:** springs, gestures, drag and scroll effects, with a library such as Motion
- **Every state:** loading, empty, error and success
- **Real layouts:** resize the frame and the page reflows as it would in a browser

A prompt to start with:

> Build a usage-based pricing calculator. Use the attached spreadsheet for the rates, update the total as I drag the seat slider, and show the annual discount.

## Why it matters in user tests

In a linked set of images, people can only follow the path you drew. In a working prototype they can explore, make choices and get stuck in the places they'd get stuck in the real product. You can also change the design between sessions and test the new version straight away.
