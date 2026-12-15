---
title: "Apple's New App Replacement Feature: What It Actually Does, and What's Still Unclear"
description: "Apple just announced a real way to migrate users from an old app to a new one, icon, data, and Home Screen spot included. Here's what's documented, and the one big thing it doesn't say."
theme: "App Store"
image: "/blog/og/apple-app-replacement-feature-explained.png"
publishDate: 2026-12-15
keyword: "apple app replacement feature"
faqs:
  - question: "What does Apple's App Replacement feature actually do?"
    answer: "Starting with iOS and iPadOS 27.2, it lets a developer move existing users from an old app to a new one with the same purpose and functionality. The new app takes over the original's icon and Home Screen position, and users keep their data and settings."
  - question: "What are the eligibility requirements for using App Replacement?"
    answer: "Both apps must belong to the same Apple Developer Program account, both must have substantively the same primary purpose and functionality, and the new app needs a specific entitlement listing the original app's identifier, requested directly from Apple."
  - question: "Does App Replacement carry over the original app's ratings, reviews, or ranking history?"
    answer: "Apple's announcement doesn't say, one way or the other. That's a real, unanswered gap in the documentation as of this writing, so don't assume either outcome without further confirmation from Apple."
---

Apple just announced a real, built-in way to move users from an old app to a new one. It's a genuinely useful tool, and it leaves one important question open.

## Key points

- App Replacement, announced December 14, 2026, lets a developer move users from an old app to a new one, starting with iOS and iPadOS 27.2.
- The new app takes over the old app's icon and Home Screen spot. Users keep their data and settings.
- Both apps need the same developer account and roughly the same purpose. The new app also needs a specific entitlement, requested from Apple.
- Apple's announcement doesn't say whether ratings, reviews, or rank history carry over to the new app. Treat that as unconfirmed, not assumed either way.
- Testing the full flow in TestFlight before release is part of Apple's own stated process.

## What's actually documented

Apple describes App Replacement as a way to move existing users over to a new app with the same purpose. The new app takes the original's Home Screen icon and spot. User data and settings move over too. On the user's side, opening the new app triggers a prompt. It asks if they want to bring over their settings and data from the old app. If they say yes, the icon gets swapped and the old app gets removed on its own.

| Requirement | What Apple states |
|---|---|
| Developer account | Both apps must be under the same account |
| App purpose | Must be substantively the same functionality |
| Entitlement | New app needs a specific entitlement naming the old app's identifier |
| Testing | Apple recommends testing the full flow in TestFlight first |

## The one thing the announcement doesn't say

Apple's own announcement doesn't say what happens to the old app's star rating, written reviews, or rank history during a replacement. That's a real gap for anyone weighing this for a rebrand or a technical relaunch. A lot of planning hinges on whether years of review history move with the app, or get left behind on one that's now removed. Until Apple spells this out, treat it as an open question. Don't assume a clean carryover. Don't assume a hard reset either.

> **Real-world scenario:** A team running an older app with a strong review history looked at App Replacement to move users to a rebuilt version under a new bundle ID. Before committing, they reached out through Apple's own request process to ask directly about ratings and reviews. They didn't guess from the announcement alone. They built their timeline around getting a clear answer first, rather than risk losing years of trust built up in reviews on a guess the public page never actually backed up.

## What to actually do about it

1. **Read Apple's announcement as a starting point, not the full picture.** It leaves ratings and review carryover unanswered.
2. **Ask Apple directly about ratings and reviews** before you rely on this feature for anything tied to your existing review history.
3. **Test the full migration flow in TestFlight.** Do this exactly as Apple recommends, before you commit to a real release.
4. **Check your eligibility early.** The same-account and same-purpose rules, plus the entitlement request, can take real time to sort out.

Planning a migration of your own? [Check your app's standing with AppRankr](/rank) before and after the move.
