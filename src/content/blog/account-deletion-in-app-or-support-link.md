---
title: "Does Your App Need to Offer Account Deletion In-App, or Is a Support Link Enough?"
description: "A support email that eventually deletes an account feels like it covers the same ground as an in-app delete button. One of them satisfies the actual requirement, and it isn't the email."
theme: "Fundamentals"
keyword: "account deletion in app support link"
image: "/blog/og/account-deletion-in-app-or-support-link.png"
publishDate: 2026-12-09
faqs:
  - question: "Is emailing support to request account deletion enough to meet the requirement?"
    answer: "No. The requirement is for an actual in-app way to initiate deletion, not a process that routes through contacting support and waiting for someone to act on it manually."
  - question: "Does this only apply if my app requires account creation to use at all?"
    answer: "The requirement is tied specifically to apps that support account creation. If your app genuinely never creates an account for the user, this requirement doesn't apply the same way."
  - question: "What happens if an app only offers deletion via a web page, not in the app itself?"
    answer: "That's treated differently than an in-app flow and doesn't satisfy the requirement on its own. The deletion option has to be reachable from inside the app itself."
---

**Key points:**
- An in-app account deletion flow is a real requirement, not satisfied by a support email that eventually gets around to it.
- The requirement specifically targets apps that support account creation in the first place.
- A deletion option that only lives on an external web page doesn't meet the bar on its own.
- This is worth checking directly in your own app, not assumed to already be handled by your support process.

A support inbox that eventually handles a deletion request feels like it should count. The real requirement is narrower. A lot of teams assume their support flow already covers it, when it doesn't.

## Why a support email isn't the same thing

The requirement calls for a real way to start deleting an account from inside the app itself. A process where a user emails support and waits for someone to delete the account later isn't the same thing. Even if the end result, a deleted account, is the same either way. The bar is about the path there, not just the outcome. A real in-app flow is what's actually being asked for.

| | Does it meet the bar |
|---|---|
| In-app deletion flow | Yes |
| Support email that eventually deletes the account | No, a different path |
| Deletion only via an outside web page | No, not reachable from inside the app |

## Why this only applies to apps that create accounts

This rule ties to apps that let users create an account at all. An app that genuinely never creates an account, with nothing tied to a personal profile, isn't in the same boat. The real question to ask yourself is whether your app creates an account in the first place. Not whether you have some process, anywhere, for removing user data eventually.

> **Real-world scenario:** A team pointed users to a support email for account deletion requests. They treated it as equal to an in-app option, since the end result was the same either way. A review flagged the app for having no real in-app deletion path. That held regardless of how fast their support team actually was. Adding a real in-app flow, instead of leaning on the support process they already had, fixed the issue on resubmission.

## What to actually do about it

1. **Check whether your app actually creates accounts for users.** The rule ties to that case specifically.
2. **Don't treat a support email as the same as an in-app flow.** They're different paths, even with the same end result.
3. **Make sure the deletion option sits inside the app itself.** An outside web page alone doesn't meet the bar.
4. **Check this directly, rather than assuming your support process already covers it.** It's an easy thing to assume is handled when it isn't.

[AppRankr's ASO Inspector](/aso) checks your real listing and compliance signals, a useful way to catch a gap like this before it becomes a review problem.
