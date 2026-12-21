---
title: "Does Backend Downtime Count the Same Way as a Crash for Your Ranking?"
description: "Your app's own code never crashed, but your API server went down for an hour and every request failed. Does Android vitals treat that like a crash, or is it tracking something narrower than you think?"
theme: "App Quality & Vitals"
keyword: "backend downtime android vitals ranking"
image: "/blog/og/backend-downtime-android-vitals-ranking.png"
publishDate: 2026-12-21
faqs:
  - question: "Does Google Play's Android vitals track my server's uptime?"
    answer: "Not based on what Google documents. Android vitals describes its crash and ANR data as coming from the device itself, tracked by the Android system. It doesn't come from your backend. Nothing in the docs mentions server or API monitoring."
  - question: "So is my app safe from a ranking hit during a backend outage?"
    answer: "Not necessarily. A failed API call can still trigger an unhandled exception in your own code. That does get counted as a crash. The outage itself isn't tracked. But a bad failure path in your app reacting to it can still show up in the same metrics that are tracked."
  - question: "What's the real threshold Google documents for crashes?"
    answer: "Google's Android vitals page states an overall user-perceived crash rate threshold of 1.09%, and an 8% per-phone-model threshold. It says apps that cross these may have their visibility reduced on Google Play, checked over a rolling 28-day window."
---

**Key points:**
- Android vitals' overview page states its core stability data comes from the device: "When a user allows it, their Android-powered device tracks app quality metrics such as stability, performance, battery use, and permission issues."
- The documented thresholds are specific. An overall user-perceived crash rate of 1.09%. An 8% per-phone-model ceiling. Both checked over "the last 28 days of data."
- Google's own words on the cost: "If your app or game exceeds a bad behavior threshold, Play may reduce the visibility of your title."
- Nothing in the vitals docs mentions server outages, backend downtime, or API failures as a tracked signal on their own.
- The real risk during a backend outage isn't the outage itself. It's whether your app's own code mishandles the failure and throws an unhandled exception. That's the part that does get counted.

## What Android vitals actually measures

Google's docs are clear about where this data comes from. It's on-device, reported by the Android system itself, from users who agreed to share it. The core metrics named are user-perceived crash rate and user-perceived ANR rate. Each has its own stated threshold. Crash rate sits at 1.09% overall, with an 8% ceiling on any single phone model, checked over a rolling 28-day window. Cross either one and Google states the cost plainly: "Play may reduce the visibility of your title." Sometimes that comes with a warning shown right on your store listing too.

| What's documented | What's not documented |
|---|---|
| On-device crash rate, with a stated threshold | Server or API uptime |
| On-device ANR rate, with a stated threshold | Backend response time |
| A 28-day rolling check window | Any backend-specific metric at all |

## Where the real risk actually hides

A backend outage on its own isn't a tracked number. Your server being down for an hour doesn't get reported to Android vitals as its own event. But that doesn't mean you're fully safe from a ranking hit during one. The real risk sits one layer down, in how your app's code handles a failed network call. An app that catches a timeout cleanly, and shows a plain error message, stays invisible to vitals. An app that doesn't catch it, and throws an unhandled exception instead, produces a real on-device crash. That's the exact kind of event vitals does track, and does count against your threshold.

> **Real-world scenario:** A team's backend went down for about 40 minutes during a deploy. They watched their Android vitals dashboard closely afterward, braced for a visibility hit. Their crash rate barely moved. They checked their error-handling code and found every failed request during the outage had been caught the right way. It showed a plain "can't connect right now" message instead of a raw crash. A different app on their team, hit by the same outage through a shared service, saw a real crash-rate spike. That app's network code didn't catch the same failure the same way. The unhandled exceptions were what actually got counted.

## What to actually do about this

1. **Don't assume a backend outage stays invisible to Google by default.** It only stays invisible if your app's error handling keeps it from turning into an on-device crash.
2. **Check how your app behaves when a network call fails outright.** That's the real path to a vitals hit. Not the outage itself.
3. **Watch your crash rate right after any backend incident.** A spike there tells you your error handling has a gap worth fixing, outage aside.
4. **Keep the 28-day check window in mind.** A short outage with clean error handling shouldn't move your average much. A recurring one without a fix will add up across that window.

Want to see whether an incident actually showed up in your ranking? [Check it with AppRankr](/rank).
