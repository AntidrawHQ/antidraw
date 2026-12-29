---
title: "How do you turn a Figma mockup into a clickable, working prototype?"
description: "Give your coding agent the Figma link and get a working React prototype your client or team can click through."
topic: "The canvas"
order: 31
updated: 2026-12-29
summary: "Give your coding agent the Figma link and ask it to rebuild the design in Antidraw. You get a working React prototype with real buttons, inputs and navigation, ready to share by link."
faq:
  - q: "Can I use a screenshot instead of a Figma link?"
    a: "Yes. Attach the image, and the agent rebuilds the screen from it."
  - q: "Does the client need an account?"
    a: "No. They open the link in a browser."
  - q: "Can my developer use the result?"
    a: "Yes. It's React code. If it's built with the components engineering ships, it's a head start on the real thing."
---

## How to do it

1. Connect Figma's MCP server to your coding agent. If you'd rather not, export the screens as images.
2. In Antidraw, give the agent the link and say what should work.
3. Compare it with the mockup, and comment on any differences.
4. Publish it and send the link for review.

A prompt to start with:

> Rebuild this Figma design [link] as a working prototype. Make the navigation, tabs and donation amount buttons work. Match the spacing, type and colors closely, and make it responsive.

For a client with a component library:

> Rebuild this mockup using the client's components from @client/ui wherever there's a match. List anything that didn't have one.

## Decide what needs to work

Not everything has to. Pick the parts the review is about:

- **The main path**, from the first screen to the last
- **One or two moments that matter**, such as a filter, a calculator or a menu
- **The states a client will ask about**, such as mobile, empty and error

## Getting a better client review

Send the link with one task and one question: "Try to make a $25 donation. Was anything unclear?" You'll get more useful feedback than from "let me know what you think".
