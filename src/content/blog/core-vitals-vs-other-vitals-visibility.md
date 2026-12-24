---
title: "Core Vitals vs Other Vitals: Which Ones Actually Touch Your Visibility?"
description: "Android vitals tracks far more than crash rate and ANR rate. Most of that longer list sits in a category Google never says affects your Play Store visibility at all."
theme: "App Quality & Vitals"
keyword: "core vitals other vitals play visibility"
image: "/blog/og/core-vitals-vs-other-vitals-visibility.png"
publishDate: 2026-12-24
faqs:
  - question: "What exactly makes something a 'core vital' in Android vitals?"
    answer: "Google's own FAQ says it directly. Core vitals are the most important metrics in Android vitals, and they affect the visibility of your app on Google Play. Only six metrics carry that label: crash rate, ANR rate, excessive partial wake locks, excessive battery use for Wear OS watch faces, memory usage, and bitmap memory usage."
  - question: "What's in the 'other vitals' list, and does it affect visibility too?"
    answer: "It covers excessive wakeups, stuck partial wake locks, excessive background Wi-Fi scans, excessive background network usage, app startup time, slow rendering, slow sessions, low memory killers, and permission denials. Google's page never says these affect visibility. It never flatly says they don't, either. It's just silent on the question."
  - question: "Should I actually ignore the other vitals list then?"
    answer: "No. Silence isn't a safety guarantee. Most of these are real user problems worth fixing either way. Put the six named core vitals first, since they carry a stated cost. Treat the rest as good practice, not a confirmed rank lever."
---

**Key points:**
- Google's Android vitals FAQ draws a sharp line in its own words. Core vitals are the most important metrics in Android vitals, and they affect the visibility of your app on Google Play.
- Only six metrics get that label. User-perceived crash rate, user-perceived ANR rate, excessive partial wake locks, excessive battery use for Wear OS watch faces, memory usage, and bitmap memory usage.
- A longer list sits under "All other vitals." Excessive wakeups, stuck wake locks, excessive background Wi-Fi scans, excessive background network use, app startup time, slow rendering, slow sessions, low memory killers, and permission denials.
- Nowhere on the page does Google say these other vitals touch visibility. It also never flatly rules that out. The page stays quiet on it, for every item on that list.
- One thing sits outside both lists. DEX code optimization. Google says it "may also affect" visibility, even though it isn't a core vital.

## Two lists, one stated claim

Google's vitals docs do something a lot of developers miss. They name which metrics carry the visibility claim. They keep that claim to a short, specific set. Crash rate, ANR rate, wake locks, Wear OS battery use, memory usage, and bitmap memory usage are the only six that get the visibility line attached to them directly. Each one also gets its own published bad behavior number.

| List | What's in it | Does the page say it affects visibility? |
|---|---|---|
| Core vitals | Crash rate, ANR rate, wake locks, Wear OS battery, memory, bitmap memory | Yes, stated directly |
| Other vitals | Wakeups, background Wi-Fi/network use, startup time, slow rendering, slow sessions, LMKs, permission denials | Not stated either way |
| DEX code optimization | Not a core vital, tracked on its own | Yes, in a later note |

## Why silence here isn't the same as "safe to ignore"

It would be a mistake to read the other vitals list as cleared, just because Google doesn't attach the visibility line to it. The page simply never makes a claim either way for those nine metrics. That's a real gap. Worth naming plainly. Don't round it off into "these matter for rank" or "these definitely don't." Several of them are real user problems on their own terms. A slow app startup. Janky rendering. Too many permission denials. These plausibly feed into rating and engagement even with no direct, published rule behind them.

> **Real-world scenario:** A team noticed their app's startup time had crept up a lot after a recent release. They debated how urgent it really was. It wasn't one of the six core vitals with a published number. They checked Google's vitals docs directly. Startup time sat under "other vitals," with no visibility claim attached either way. They fixed it anyway, for the real cost it was putting on users. They kept their most urgent focus on crash rate and memory usage instead. Those are the metrics that actually carry a stated visibility cost.

## What to actually do about this

1. **Treat the six named core vitals as your real priority list.** Crash rate, ANR rate, wake locks, Wear OS battery, memory use, and bitmap memory use are the only ones with a stated visibility link and a published number.
2. **Don't assume the other vitals list is risk-free just because it's undocumented.** Silence on visibility isn't a guarantee. Several of these are real quality problems either way.
3. **Fix other-vitals issues for their own sake, not for an unconfirmed rank payoff.** A slow startup and janky rendering hurt real users whether or not Google ties them to visibility directly.
4. **Watch for Google adding to this list over time.** DEX code optimization already sits in a documented in-between spot. That suggests this boundary isn't fixed forever.

Want to see whether a quality fix is actually showing up in your rank? [Check it with AppRankr](/rank).
