---
title: "Which prototyping tools can show pricing totals that update live?"
description: "Build pricing demos and checkouts where changing seats or quantities updates the total on the spot, using your own components."
topic: "Demos and launches"
order: 24
updated: 2026-12-29
summary: "Antidraw can. Its frames are running React apps, so a seat slider, quantity field or plan switch can recalculate the total as you change it, using your own pricing rules and components."
faq:
  - q: "Can I load our prices from a spreadsheet?"
    a: "Yes. Attach it and the agent builds the calculator around it."
  - q: "Can I change prices during a demo?"
    a: "Yes. Ask the agent to add controls for the values you want to adjust, such as the discount or the price per seat."
  - q: "Can I use Antidraw for a demo where the prospect changes quantities themselves?"
    a: "Yes. Publish the demo and send the link, and they can change the quantities and see the price update in their own browser."
---

A pricing mockup that can't change its total means someone has to explain the math out loud. In Antidraw the calculation is part of the prototype, so you change the number and everyone sees the result.

## How to build one

1. Give the agent your pricing rules, as a table, a spreadsheet or a few sentences.
2. Say which controls people should have, such as seats, plan, add-ons and billing period.
3. Ask it to show how the total is worked out.
4. Try the edge cases: one seat, a very large number, and the points where a discount starts.

A prompt to start with:

> Build our pricing page with a working calculator. Seats cost $18 a month up to 50, then $15. Annual billing takes 20% off. Add a slider for seats and a switch for annual billing, update the total live and show the savings. Use our own components.

For a checkout:

> Prototype our cart and checkout summary. When I change a quantity, update the line total, tax and grand total. Include a promo code that takes 10% off.

## Where it helps

- **On a sales call:** set the prospect's real seat count and see their price together.
- **In a focus group:** watch how people react as the total changes, not just to one fixed number.
- **In a webinar or launch demo:** answer "what would it cost for us?" on the spot.
- **In a design review:** settle how discounts, rounding and long numbers should look.
