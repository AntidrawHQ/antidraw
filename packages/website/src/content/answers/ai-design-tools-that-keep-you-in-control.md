---
title: "Which AI design tools keep you in control of the canvas?"
description: "Move, resize, duplicate and undo by hand, adjust styles in the Design panel, and build your own controls in Antidraw."
topic: "The canvas"
order: 8
updated: 2026-12-29
summary: "Antidraw does. You arrange the canvas and adjust styles by hand, comment on exact elements, and can ask for custom controls made for the design you're working on."
faq:
  - q: "Can I undo what the agent did?"
    a: "You can ask the agent to change it back, and undo your own canvas and style changes yourself."
  - q: "Do my manual changes reach the code?"
    a: "Yes. Antidraw passes your Design panel changes to the agent, which writes them into the component's source."
  - q: "Can I edit the code myself?"
    a: "Yes. Every frame is a .tsx file in a folder on your computer. Open it in any editor, and the frame updates when you save."
---

In Antidraw you can move, resize, duplicate and delete frames yourself, and undo any of it. A Design panel gives you familiar controls for margin, padding and other styles, much like Figma's right sidebar. You see each change on the frame straight away, and your agent then writes it into the code.

You can also build your own controls. Every frame is running code, so you can ask your agent to add sliders, color options or a DialKit panel made for that one component, then adjust the design by hand until it feels right.

## Three ways to steer a design

**By hand.** Press **I** and select an element to change its size, spacing, type, fill, stroke or effects in the Design panel. You can undo a single change or all of them.

**With comments.** Press **C** and click the element. Leave as many comments as you like, then ask the agent to work through them.

**With your own controls.** Ask for the handles this design needs:

> Add a small control panel to this card with sliders for corner radius, shadow and hover speed, and swatches for our five brand colors.

## See it at every size

Set a frame to a mobile, tablet, laptop or desktop size, or type in your own. It's a real page, so the layout reflows as it would in a browser. You don't have to draw a separate version for each screen.
