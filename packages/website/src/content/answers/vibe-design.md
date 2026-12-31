---
title: "What is vibe design, and how do you do it well?"
description: "Vibe design means exploring a design with AI: research, ask for many versions, combine the best parts. The method, step by step, with prompts."
topic: "The canvas"
order: 6.5
updated: 2026-12-31
summary: "Vibe design is designing by describing what you want to an AI agent and reacting to what it makes. It works best for exploring: research how others solved the problem, ask for many versions, then combine the best parts into one."
faq:
  - q: "What is the difference between vibe design and vibe coding?"
    a: "Vibe coding ends in code you keep, so sooner or later you have to care about the code. Vibe design ends in a decision about how something should look and work, so you can explore freely and throw most of it away."
  - q: "Do I need to be a designer?"
    a: "No. You need to know the problem you're solving and be able to say what you like and what you don't. The agent makes the versions."
  - q: "How many versions should I ask for?"
    a: "Ten is a good start for one specific problem. Ask for more if they look too similar, and name what should change between them, such as the layout or the flow."
  - q: "What tools do I need for vibe design?"
    a: "An AI agent, somewhere to find references, and a canvas where you can see every version side by side. Antidraw is a free, open source canvas for macOS that runs Claude Code with your own account and works with other agents through MCP."
sources:
  - https://docs.mobbin.com/mcp/clients/claude-code-cli
---

The hardest part of designing a screen is often the start: a blank canvas and no idea what goes first. Vibe design solves that. You describe the problem, an AI agent gives you ten or twenty ways to solve it, and you react to what you see.

That makes it very good for exploration. A version costs you a sentence, so you can try ideas you'd never have had time to draw.

## Vibe design vs vibe coding

They feel similar, because in both you describe what you want and AI builds it. The difference is what you keep.

| | Vibe coding | Vibe design |
|---|---|---|
| You're trying to | Build something that runs | Decide what to build |
| You keep | The code | The decision |
| You judge it by | Whether it works | How it looks, feels and flows |
| A good session gives you | One working result | Many versions, and one clear winner |

## How to vibe design, step by step

### 1. Pick one specific problem

"Design my app" is too big. "How should people choose a plan?" is a problem an agent can explore from many sides.

### 2. Research how others solved it

Before anything gets designed, send your agent to look. Ask how other companies handle this exact problem, and what people have written about it. You can have several agents research at once.

For real screens, connect a reference library such as [Mobbin, which has an MCP server](https://docs.mobbin.com/mcp/clients/claude-code-cli), so the agent can search it for you.

> Research how other products solve this: helping someone choose between three pricing plans. Find real examples on Mobbin and good articles about it. List the different approaches, and what each one does well.

### 3. Ask for many versions

Now turn the research into designs: one version inspired by each reference, then one that combines the best of them.

> Make one version inspired by each approach you found, each in its own frame. Then make one more that combines the best parts of all of them. Use the same content in every version.

### 4. Look at them side by side

You need all of this on an infinite canvas. Seeing two versions next to each other tells you more than looking at them one at a time. Click through each one too, because a screen can look good and still feel wrong to use.

If you want another opinion, share the versions and ask people which one they'd choose.

### 5. Mix, match and give feedback

The winner is rarely one of the first versions. Take the header from one and the layout from another, and say what isn't working.

> Take the layout from version 3 and the plan cards from version 7. The comparison table is too heavy, so show only the rows that differ.

Repeat until you stop finding things to change.

## Why AI designs look generic

Because people stop at the first result. **Never settle for a one-shot design.** If you can get it in one shot, so can everyone else.

The way out is feedback:

1. **Learn the patterns.** After a few sessions you'll recognise the look AI falls back on, and you'll spot it right away.
2. **Call it out.** Each time it shows up, leave a comment and have it removed.
3. **Turn it into a skill.** Put the patterns you keep removing into a skill for your agent, so it avoids them from the start.

> Look at every comment I've left on these designs. Write a skill that lists the patterns I keep asking you to remove and what I prefer instead, and follow it from now on.

## It's not only about looks

You can vibe design anything you'd want to try more than one way:

- **States:** empty, loading, error and full.
- **Flows:** three ways to get someone through sign-up.
- **Variations:** one component at different densities, sizes or tones.

States and flows only make sense if the design runs. If your product is built in React, with components that have their own logic, the design needs React too. Otherwise you spend your time translating between formats instead of solving the design problem.

## Vibe design in Antidraw

We design Antidraw this way: almost every screen in the app was designed in Antidraw, following these steps.

Each version is its own frame, and each frame is a small running React app. Your own components and npm packages work in it, along with their states and logic.

- **Explore:** ask for ten versions and get ten live frames on one canvas.
- **React:** press **C** and pin a comment on the exact part you want changed.
- **Share:** publish the canvas and send one link, so others can try every version in their browser.
- **Teach:** Antidraw runs your own Claude Code, so your skills and MCP servers work here too.
