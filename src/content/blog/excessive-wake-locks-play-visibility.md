---
title: "Does Excessive Wake Lock Usage Hurt Your Play Store Visibility Too?"
description: "Crash rate and ANR rate get all the attention in Android vitals. A third core vital sits right next to them with its own published threshold, and a different shape than the other two."
theme: "App Quality & Vitals"
keyword: "excessive wake locks play store visibility"
image: "/blog/og/excessive-wake-locks-play-visibility.png"
publishDate: 2026-12-23
faqs:
  - question: "Is excessive partial wake lock usage actually a tracked Android vital?"
    answer: "Yes. Android's vitals overview lists it as a core vital under Battery. It sits alongside user-perceived crash rate and ANR rate, with its own published bad behavior threshold."
  - question: "What's the published threshold?"
    answer: "An overall average of 5% across devices. Google's own page says: \"Excessive partial wake locks has only an overall bad behavior threshold.\" Crash rate and ANR rate each carry a separate per-device-model threshold on top of the overall one. Wake locks don't."
  - question: "Does crossing it hurt visibility the same way crossing the crash rate threshold does?"
    answer: "Google's docs use the same general wording for every core vital. Crossing a bad behavior threshold \"may reduce the visibility of your title,\" sometimes with a warning shown on your store listing. It doesn't single out wake locks for a lighter or heavier cost than crash rate or ANR rate."
---

**Key points:**
- Android vitals' overview page names three core vitals most developers should watch: "user-perceived crash rate, user-perceived ANR rate, excessive partial wake locks."
- Excessive partial wake locks has its own published threshold. An overall average of 5% across devices. But it's built differently than the other two.
- Google's page says the difference directly: "Excessive partial wake locks has only an overall bad behavior threshold." Crash rate and ANR rate each add a separate per-phone-model number on top of that.
- The documented cost is the same general wording used for every core vital. Crossing a bad behavior threshold "may reduce the visibility of your title." Sometimes that comes with a warning on your store listing too.
- A wake lock that keeps a device from sleeping drains battery in the background. That's exactly the kind of behavior this vital is built to catch. It's separate from any crash or freeze your app might also have.

## Where wake locks sit among the core vitals

Google's vitals overview groups core vitals by category. Wake locks sit under battery. Crash rate and ANR rate sit under stability. All three get the same opening instruction from Google. Monitor them to improve the user experience. All three also get a published bad behavior threshold. That detail puts them in a different tier than most other quality signals Google tracks.

| Core vital | Overall threshold | Per-device-model threshold |
|---|---|---|
| User-perceived crash rate | 1.09% | 8% (phone), 4% (watch) |
| User-perceived ANR rate | 0.47% | 8% (phone), 5% (watch) |
| Excessive partial wake locks | 5% | Not published |

That missing column for wake locks isn't an oversight. Google's own page calls it out directly. Wake locks only get the overall number. Crash rate and ANR rate each get a second, narrower number too. That second number catches a problem stuck on one specific phone model, even when your overall average still looks fine.

## What actually counts as "excessive" here

A wake lock keeps a device's processor awake when it would otherwise sleep to save battery. That's a fine thing for an app to do briefly, for something like a download or a timed task. The vital tracks when that behavior runs on longer than it reasonably should. It drains battery in the background, without the user actively using the app. That's a separate failure mode from a crash or a freeze. Your app can hold a perfect crash rate and ANR rate while still tripping the wake lock threshold. Nothing about this metric depends on the app actually breaking.

> **Real-world scenario:** A team shipped a background sync feature. Their crash rate and ANR rate stayed clean for weeks afterward, so they assumed their quality metrics were fine. A later look at their full Android vitals dashboard showed something different. Their excessive partial wake lock rate had crept well past 5%. The sync job was holding a wake lock far longer than the actual sync took. They fixed the release logic. The rate dropped back under the threshold in the next vitals window. The issue had nothing to do with crashes or freezes at all. A crash-only check would have missed it completely.

## What to actually do about this

1. **Check your full Android vitals dashboard, not just crash rate and ANR rate.** Wake locks are a core vital with their own threshold. A clean crash rate tells you nothing about it.
2. **Remember it only has an overall threshold, not a per-device one.** A wake lock problem stuck on one phone model could still hide inside your overall average, since there's no per-model check to catch it.
3. **Check that background tasks release their wake lock as soon as the real work is done.** A sync, download, or timed job shouldn't hold the lock any longer than that.
4. **Treat a visibility warning as a cue to check all three core vitals, not just the obvious one.** The documented cost language doesn't say which core vital caused it.

Want to see whether a quality issue is actually showing up in your rank? [Check it with AppRankr](/rank).
