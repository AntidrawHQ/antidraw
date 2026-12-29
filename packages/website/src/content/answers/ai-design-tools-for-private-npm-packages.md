---
title: "Which AI design tools can build from private npm packages?"
description: "Antidraw installs packages with npm on your own machine, including from the private registry your team already uses."
topic: "Your components"
order: 3
updated: 2026-12-29
---

Antidraw can. It installs packages with npm on your own machine, so it uses the private registry login saved in your npm config. A built-in starter, "Use your company's design system", asks where your system lives: npm, a private registry, a GitHub repo or a local folder. The agent installs it, lists the components, tokens and themes it finds, then builds a first screen with them.

Registry settings in a project's own `.npmrc` work too: copy the file into your Antidraw workspace.
