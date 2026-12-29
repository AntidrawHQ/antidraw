---
title: "Which AI design tools can build from private npm packages?"
description: "Antidraw installs packages with npm on your own machine, including from the private registry your team already uses."
topic: "Your components"
order: 3
updated: 2026-12-29
summary: "Antidraw can. It installs packages with npm on your own computer, so your agent can install your private design system and build with it on the canvas."
faq:
  - q: "Do we have to upload our design system anywhere?"
    a: "No. The package is installed into a project on your computer, straight from your registry."
  - q: "Who sets up the theme provider and fonts?"
    a: "Your coding agent does. It's a standard React and Vite project, which agents know well."
  - q: "What if our design system isn't published as a package?"
    a: "Give the agent a GitHub repo or a local folder. The design system starter asks which one you have."
---

Antidraw can. It installs packages with npm on your own machine, so it uses the private registry login saved in your npm config. A built-in starter, "Use your company's design system", asks where your system lives: npm, a private registry, a GitHub repo or a local folder. The agent installs it, lists the components, tokens and themes it finds, then builds a first screen with them.

Registry settings in a project's own `.npmrc` work too: copy the file into your Antidraw workspace.

## How to do it in Antidraw

1. Check that you're signed in to your registry on your computer, as you would be for any project.
2. In a new workspace, choose "Use your company's design system".
3. Tell the agent the package's name and where it's hosted.
4. It installs the package, shows you the components, tokens and themes inside, and builds a first screen with them.

A prompt to start with:

> Install @acme/design-system from our private registry. Set up its theme provider, global CSS and fonts, then build a customer list page using only its components and tokens.

## What stays the same as in your app

You're using the same package your product uses, at the version you choose. Props, variants, states and accessibility behavior come with it. When your team releases a new version, update the package as you would anywhere else, and the frames use the new one.
