---
title: "Does Submitting a New Build While One's Already in Review Slow Things Down?"
description: "Finding a small bug right after submitting feels like it needs an immediate fix and resubmit. Whether that second submission actually helps is a separate, worth-checking question."
theme: "Fundamentals"
keyword: "new build while in review"
image: "/blog/og/submitting-new-build-while-in-review-slow-down.png"
publishDate: 2026-12-03
faqs:
  - question: "Does submitting a new build while one is already in review reset the review clock?"
    answer: "There's no single confirmed number for every case, but the common pattern reported by developers is that a new submission replaces the one in review, and the new one starts its own review from the beginning."
  - question: "Is it better to wait for the first review to finish before fixing a bug?"
    answer: "Often yes, if the bug is minor and the current build would otherwise pass. Waiting lets the current version go live, with the fix following as its own quick update, rather than restarting the whole review for something small."
  - question: "What if the bug is serious enough that the current build shouldn't ship at all?"
    answer: "That's a real exception. A genuinely broken build is worth pulling and resubmitting even if it costs review time, since shipping it would cost more."
---

**Key points:**
- There's no single confirmed number, but the common reported pattern is that a new submission replaces the one in review and starts its own review from scratch.
- For a minor bug, waiting for the current review to finish often beats resubmitting and restarting the clock.
- A genuinely serious bug is the real exception where resubmitting right away is worth the cost.
- This is a judgment call based on how serious the bug actually is, not a fixed rule either way.

Finding a small bug right after you hit submit feels urgent. Whether fixing it right away actually helps, or just costs you review time, is a separate question worth a real answer.

## What's commonly reported, even without an official number

Neither store gives an exact, guaranteed number here. The pattern developers commonly report is simple. A new build sent in while one's already in review replaces it. The new one starts its own review from the start. It doesn't pick up where the first one left off. Treat that as the real default to plan around, even with no official number behind it.

| | What usually happens |
|---|---|
| Wait for the current review to finish | Your build ships on its original timeline |
| Submit a new build mid-review | The new build starts review from zero |

## Why waiting is often the better call for a small fix

Say the bug is small, and the current build would pass review fine anyway. Let it finish and ship. Push the fix right after, as its own quick update. That usually beats restarting the whole review clock for something small. The current version reaches users on time. The fix follows close behind, as a normal update. Add it up, and that's often faster than resubmitting and waiting out a second full review.

> **Real-world scenario:** A team found a small, cosmetic bug minutes after they submitted a build. They pushed a fix and resubmitted right away, thinking faster was always better. The new submission reset their review clock to zero. That pushed their real launch back by a full review cycle, for a bug so minor almost no user would have noticed it in the meantime. Waiting for the first build to clear, then shipping the small fix right after, would have gotten the real launch out sooner.

## What to actually do about it

1. **Judge how serious the bug really is before you resubmit.** A small or cosmetic issue is often better left for the next update.
2. **Let the current review finish if the build still works fine otherwise.** Restarting the clock for something small usually costs more than it saves.
3. **Resubmit right away only for a truly serious problem.** That's the real case where restarting review is worth it.
4. **Don't assume "fix it now" is always faster.** It often isn't, once you count the time the restart costs you.

[AppRankr's Rank Tracker](/rank) watches your real release timeline, a useful way to see how a resubmission actually affected your launch.
