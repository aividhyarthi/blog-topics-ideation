---
title: "Do Accessibility Nutrition Labels Actually Affect App Store Search?"
description: "Apple added Accessibility Nutrition Labels to let users see if an app fits their needs before they download. Buried in that same page is a line that makes this one of the few confirmed search inputs outside the usual metadata fields."
theme: "App Store"
keyword: "accessibility nutrition labels search relevance"
image: "/blog/og/accessibility-nutrition-labels-search-relevance.png"
publishDate: 2026-12-21
faqs:
  - question: "What are Accessibility Nutrition Labels?"
    answer: "A set of declared accessibility features, like VoiceOver support or Larger Text. They show up on your App Store product page so a user can tell if an app fits their needs before they download it. Apple's own docs call this voluntary at this stage."
  - question: "Do they affect App Store search?"
    answer: "Apple's own help page for the feature says so directly. A user can search using an accessibility feature as part of their query, like \"VoiceOver note taking apps.\" Apps that declared support for that feature get treated as more relevant to that search."
  - question: "Does Apple's main search ranking page mention accessibility labels too?"
    answer: "No. Apple's App Store search page lists title, subtitle, keywords, category, downloads, ratings, and reviews. It doesn't mention accessibility labels anywhere. The search link only shows up on the dedicated accessibility help page, not the general search page."
---

**Key points:**
- Accessibility Nutrition Labels are a declared set of accessibility features shown on your App Store product page. They let a user tell if an app fits their needs before they download it.
- Apple's own help page for the feature states that "users can include Accessibility Nutrition Label features as part of their search query" to get more relevant results.
- Apple's examples are specific. A search like "VoiceOver note taking apps" or "running apps with Larger Text" treats apps that declared those features as a better match for that query.
- This is a genuinely confirmed search input, not a guessed one. That puts it in different territory than most listing fields, which mostly affect conversion instead.
- It's still a separate, added input. It doesn't replace your title, subtitle, and keyword field, which stay the core of general search relevance.

## What the labels actually are

Apple's help docs describe Accessibility Nutrition Labels as a way to let users "learn if an app will be accessible to them before they download." That covers things like VoiceOver support and Larger Text. They show up on your product page. The labels shown can change by device type too. Providing them is voluntary right now. It isn't a rule for submission.

## Where search comes into it

This part is easy to miss if you only read the product-page framing. Apple's help page says plainly that these labels aren't just cosmetic. A user can type an accessibility need right into App Store search. An app that declared the matching feature gets treated as a better match for that query. Apple gives two clear examples. Someone searching "VoiceOver note taking apps" would see apps with that label rank higher for that search. The same goes for "running apps with Larger Text."

| What's confirmed | Where it's documented |
|---|---|
| Labels appear on the product page, by device type | Apple's accessibility help page |
| Labels can be searched directly as part of a query | The same accessibility help page |
| Labels aren't named as a ranking input | Apple's general App Store search page |

That last row matters most. Apple's broader search page names title, subtitle, keywords, category, downloads, ratings, and reviews. It never mentions accessibility labels at all. The search link only shows up on the one accessibility page. So this is a narrow, feature-specific match. It isn't a general ranking factor sitting next to your keyword field.

> **Real-world scenario:** A note-taking app had strong VoiceOver support. The team had never put that in an Accessibility Nutrition Label. They assumed it was just a display detail for the product page. After reading Apple's own page on the feature, they added the label. They didn't expect their general keyword rank to move, and it didn't. But a teammate testing search for "VoiceOver note taking apps" found the app now showed up where it hadn't before. That's exactly the kind of match Apple's page describes.

## What to actually do about this

1. **Declare the accessibility features your app really supports.** Apple's own docs tie this straight to a specific kind of search match, not just the product page.
2. **Don't expect it to move your general keyword rank.** This adds a path for accessibility-specific searches. It doesn't replace your title, subtitle, and keyword field.
3. **Think about the exact phrases someone with an accessibility need might search.** Apple's own examples suggest the feature is built to match queries like that directly.
4. **Keep the labels honest.** Since users search on them directly, a label that overstates support could surface your app for a search it doesn't actually serve well.

Want to see whether a listing change like this actually shows up in your tracked keywords? [Check it with AppRankr](/rank).
