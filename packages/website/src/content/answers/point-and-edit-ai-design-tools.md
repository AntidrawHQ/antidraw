---
title: "Which AI design tools let you change one element without re-prompting?"
description: "In Antidraw you point at an element, adjust it or pin a comment, and your agent knows exactly where it is in the code."
topic: "The canvas"
order: 9
updated: 2026-12-29
summary: "Antidraw lets you select an element and change its style yourself, or pin a comment to it. Your agent gets the exact element and its place in the code."
faq:
  - q: "What can I change in the Design panel?"
    a: "Size, margin, padding, typography, fill, stroke, opacity and effects such as shadows and blur."
  - q: "Can I leave comments on several frames at once?"
    a: "Yes. The agent can read every open comment in the workspace and work through the list."
  - q: "Does this work with Codex or Cursor?"
    a: "Yes. Connect them through Antidraw's MCP server, and they can read your comments, selection and style changes too."
---

In Antidraw you can point at the exact thing you want changed. Adjust its spacing or style yourself in the Design panel, or pin a comment on it. Each comment tells your agent which element it's on and where that element is written in the code, so you don't have to describe it.

You can leave a whole list of comments across your frames, then ask the agent to work through them in one go.

## How to do it in Antidraw

**To change a style yourself:** press **I**, select the element, and adjust it in the Design panel. The frame updates as you go. When you're happy, ask the agent to apply your changes to the code.

**To ask for a change:** press **C**, click the element and write what you want. Short comments work well, because the agent already knows what you're pointing at:

- "Tighter"
- "Use the secondary button here"
- "This should collapse on mobile"

Then ask for them all at once:

> Work through my open comments.

## Why pointing beats describing

"Make the second button in the third card smaller" can go wrong in several ways. A pinned comment can't be confused with another element, because it carries the element and the file it's written in. The agent spends its effort on the change and not on finding the right place.
