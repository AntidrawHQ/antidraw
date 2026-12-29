---
title: "Which tools can prototype swipe gestures and spring animations for mobile web?"
description: "Build gestures and springs in real code: cards that follow your thumb, snap back and settle, with controls to tune the feel."
topic: "The canvas"
order: 29
updated: 2026-12-29
summary: "Antidraw can, because its prototypes are real code. Your agent builds the gesture with an animation library such as Motion, and you tune how it follows, snaps and settles on your own components."
faq:
  - q: "Can I test it on a real phone?"
    a: "Yes. Publish the workspace and open the link in your phone's browser to try it by touch."
  - q: "Can it use our component library?"
    a: "Yes. The agent adds the gesture to your own component, so you're testing the thing you'll ship."
  - q: "Which animation library should I use?"
    a: "Motion is a good default for React, with springs, drag and layout transitions. You can install another if your app already uses one."
---

Swipe interactions are hard to judge in tools that move between fixed pictures. What matters is how the card follows your thumb, how far you have to drag, and how it settles when you let go slowly or flick it. Those come from real physics, so it helps to prototype them in real code.

## How to do it in Antidraw

1. Ask your agent to install Motion and build the interaction on your own component.
2. Ask for sliders for the values that change the feel.
3. Try it in the frame, then publish it and try it on your phone.
4. When it feels right, ask the agent to save those values in the code.

A prompt to start with:

> Build a three-step mobile onboarding with cards I can swipe to advance, using Motion and our Card component. The card should follow my finger, snap back if I let go early, and carry its speed when I flick it. Add sliders for stiffness, damping and the distance needed to advance.

## What to tune

| Setting | What it changes |
|---|---|
| Stiffness | How quickly the card moves to its place |
| Damping | How much it bounces before it settles |
| Distance to advance | How far you drag before it moves on |
| Speed to advance | How fast a flick counts, even over a short distance |
| Resistance at the ends | How the first and last cards feel when there's nowhere to go |

## Compare a few by feel

> Make three versions with the same content: one crisp, one soft, one playful. Label each with its spring settings.

## Handing it to your developer

The motion is written in code your developer can read, with the exact values you chose. They can use it as it is, or copy the settings into your app.
