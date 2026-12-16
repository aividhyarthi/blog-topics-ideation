---
title: "How Much Notice Do You Actually Owe Subscribers Before Raising Your Price?"
description: "Both platforms require you to tell subscribers before a price increase hits. What they actually require, and how firm the numbers are, differs more between Apple and Google than most developers assume."
theme: "App Store"
image: "/blog/og/subscription-price-increase-notice-requirements.png"
publishDate: 2026-12-16
keyword: "subscription price increase notice requirements"
faqs:
  - question: "Does Apple require a specific number of days of notice before a subscription price increase?"
    answer: "Apple's own documentation describes automatic notifications, through push, email, and in-app messaging, and states that some larger or more frequent increases need subscriber opt-in. It doesn't state a fixed day count for notice on its public subscriptions page."
  - question: "What exact notice period does Google Play require?"
    answer: "Google's documentation states a prominent in-app notice at least 30 days before an opt-out price increase takes effect, with some countries requiring 60 days. Opt-in increases give subscribers at least 30 days to agree before any higher charge applies."
  - question: "What happens if a subscriber doesn't respond to a price increase notice on either platform?"
    answer: "On Apple, if a required opt-in isn't given, the subscription expires at the end of the current billing cycle. On Google, an opt-out increase applies automatically unless the subscriber cancels, while an opt-in increase that isn't accepted leads to the subscription being canceled before the higher charge."
---

Both platforms make you tell subscribers before a price goes up. How specific that rule actually is turns out to differ more than most developers assume.

## Key points

- Apple's documentation describes automatic notices through push, email, and in-app messages. Some increases need subscriber opt-in. No fixed day count is stated publicly.
- Google's documentation gives an exact number. At least 30 days notice for an opt-out increase, 60 days in some countries.
- For an opt-in increase on Google, subscribers get at least 30 days to agree before the higher charge applies.
- Not responding leads to different outcomes depending on the platform and the type of increase. Don't assume one rule covers both.
- Check each platform's current page directly before a price change. Don't rely on a number from a general ASO article, this one included.

## What each platform actually states

Apple's subscriptions page says it notifies subscribers of a price increase on its own, through push notifications, email, and in-app messages. Some price increases need the subscriber to actively opt in. Smaller, less frequent increases can go through with just a notice. Apple's public page doesn't give an exact number of days. Google Play's page is more specific. An opt-out price increase needs a clear in-app notice at least 30 days before the new price kicks in. Some countries require 60 days. An opt-in increase gives subscribers at least 30 days to agree.

| Platform | Stated notice detail |
|---|---|
| Apple | Automatic notifications; opt-in required for some increases; no public fixed day count |
| Google Play | At least 30 days notice (60 in some countries) for opt-out; at least 30 days to agree for opt-in |

## Why assuming one platform's rule applies to both is a real risk

It's easy to read Google's specific 30-day figure and assume the same number applies on Apple's side too, since both platforms are solving a similar problem. Apple's own page doesn't publish that number. Treating 30 days as a safe bet for Apple isn't backed by anything Apple itself states. The safer move is checking each platform's current page on its own, rather than carrying one platform's number over to the other.

> **Real-world scenario:** A subscription app planning a price rise on both platforms assumed Google's 30-day rule applied equally to their Apple subscribers too, since they'd read about it in a general context. They built one launch timeline around that single number for both. Before going ahead, a quick check of Apple's current page showed no matching day count there. Just a description of automatic notices and opt-in rules for bigger increases. They changed course and followed each platform's own stated process on its own, rather than using Google's number everywhere.

## What to actually do about it

1. **Check each platform's current page on its own** before planning a price increase. Don't carry one platform's exact number over to the other.
2. **Expect Google's process to involve a specific day count.** At least 30 days for opt-out, more in some countries. Plan your timeline around it directly.
3. **Expect Apple's process to center on automatic notices and opt-in rules.** Not a published fixed day count. Plan your messaging around that.
4. **Know what happens if a subscriber doesn't respond.** The outcome differs by platform and by whether the increase needs opt-in.

Planning a subscription price change? [Check your app's standing with AppRankr](/rank) as you plan the rollout.
