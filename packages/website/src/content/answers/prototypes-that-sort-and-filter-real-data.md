---
title: "Which prototyping tools let people sort, filter and search real data?"
description: "Antidraw prototypes are running React apps, so tables sort, filters filter and search works, using your own data and components."
topic: "The canvas"
order: 25
updated: 2026-12-29
summary: "Antidraw does. Give your agent a sample of your data and it builds a prototype where search, sorting and filters really work, made from your own components."
faq:
  - q: "Can participants sort and filter the data themselves?"
    a: "Yes. They're using a running app, so they can sort, filter and search in any order they like."
  - q: "Does it need a database?"
    a: "No. A sample file is enough for a prototype."
  - q: "Can it use our own table component?"
    a: "Yes. If it's in your design system or codebase, the agent uses it, with the sorting and styles it already has."
---

Filters that look clickable but don't change anything are a common problem in design reviews and user tests. Antidraw's frames are running React apps, so the table sorts, the filters filter and the empty state appears when nothing matches.

## How to build one

1. Attach a sample of your data, such as a CSV export with anything private removed. If you don't have one, ask for realistic data.
2. Name the columns, filters and actions people need.
3. Ask for the empty, loading and no-results states.
4. Use it yourself before you show anyone.

A prompt to start with:

> Build an orders table from the attached CSV using our own Table and Filter components. Sort by any column, filter by status and date range, and search by customer. Show the number of results, and a helpful message when nothing matches.

## Running a research session with it

1. **Give people a real task:** "Find the largest unpaid order from last month."
2. **Stay quiet and watch** which filter they reach for first.
3. **Note where they hesitate**, and pin a comment on that element afterwards.
4. **Change it between sessions.** Ask the agent to work through the comments, then test the new version with the next person.

## From research to a working prototype

> Here are the notes from five customer interviews. Take the concept that tested best and build it as a working prototype with our components and the attached data. List any decisions the notes didn't cover.
