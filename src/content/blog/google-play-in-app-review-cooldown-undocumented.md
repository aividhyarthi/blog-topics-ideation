---
title: "Does Google Play Have a Review Prompt Cooldown Like Apple's 3-Times-a-Year Limit?"
description: "Apple publishes a hard number for how often you can show its review prompt. Google's own In-App Review API documentation takes a very different approach to the same question."
theme: "Reviews & Ratings"
image: "/blog/og/google-play-in-app-review-cooldown-undocumented.png"
publishDate: 2026-12-17
keyword: "google play in-app review cooldown"
faqs:
  - question: "Does Google publish an exact number of times per year the In-App Review API can be triggered?"
    answer: "No. Apple states a specific cap, three times per 365 days. Google's own documentation for the In-App Review API doesn't publish a matching fixed count. It describes a quota system without naming the exact number."
  - question: "Can a developer still call the In-App Review API as often as they want on Android?"
    answer: "No. Calling the API doesn't guarantee a prompt shows. Google's own documentation states the prompt only appears within an internal quota that isn't disclosed, so some calls will silently show nothing even though the call itself succeeds."
  - question: "What should a developer do without a published number to plan around?"
    answer: "Treat every call as a request, not a guarantee, and trigger it at genuinely good moments rather than trying to maximize frequency. Since there's no published cap to stay under, over-triggering doesn't get you more prompts, it just risks firing the request at bad moments for no benefit."
---

Apple tells developers exactly how often its review prompt can show. Google's own documentation handles the same question in a very different way.

## Key points

- Apple states a specific number. The native review prompt can show at most three times per 365 days, per app.
- Google's In-App Review API docs describe an internal quota instead of giving a matching fixed count.
- Calling Google's API doesn't guarantee a prompt actually shows. Some calls succeed quietly with no prompt at all, by design.
- With no published number, there's no real upside to calling it more often. Doing so doesn't buy you more prompts.
- The practical approach ends up the same on both platforms, despite the different documentation styles. Trigger it at a genuinely good moment, not as often as you can.

## Two different approaches to the same underlying problem

Both platforms limit how often a user gets asked to rate an app. Showing the prompt all the time would wear users down and hurt the product. Apple handles this by publishing an exact number developers can plan around. Google's In-App Review API documentation takes a different path. It describes the prompt as subject to quota limits managed on Google's side, without ever stating the real number.

| Platform | How the limit is documented |
|---|---|
| Apple | Specific published number: 3 times per 365 days |
| Google Play | Internal quota described, exact number not published |

## Why this matters for how you build the trigger logic

Apple publishes a real number, so a developer can track their own prompt count and know exactly when they're close to the ceiling. Google doesn't give that same precise number, so that kind of tracking isn't really possible there. The honest approach treats every `launchReviewFlow()` call as a request that might or might not actually show anything. It doesn't behave like a guaranteed trigger the way a custom in-app dialog would.

> **Real-world scenario:** A team building review-prompt logic for both platforms first assumed Google's API worked just like Apple's, only with a different number. They spent time hunting for Google's exact limit in docs and forums, hoping to copy their Apple-side tracking logic over to Android. They found no published number. Google's own docs just describe a quota, not a stated count. So they rebuilt their Android logic around firing the call at good moments, without trying to count or predict exactly when it would show. The simpler approach matched what Google's own docs actually supported, instead of forcing a tracking system onto a platform that doesn't expose the number needed for it.

## What to actually do about it

1. **Don't assume Google's limit works like Apple's with just a different number.** Google's docs describe a quota, not a published count.
2. **Treat every API call as a request, not a promise.** Some calls on Android will succeed with no prompt shown, by design.
3. **Trigger at genuinely good moments on both platforms.** Over-triggering doesn't buy extra prompts on either one.
4. **Build your tracking logic around what each platform's docs actually give you.** Don't force the same approach onto both.

Curious how your rating trend compares across platforms? [Check your app's standing with AppRankr](/rank).
