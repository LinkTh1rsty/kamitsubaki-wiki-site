---
locale: "en"
translationKey: "2026-12-22-v3-6-2"
date: "2026.12.22"
type: "SITE UPDATE"
title: "V3.6.2: End-to-End Contribution & Review Overhaul — Unified Review Timeline, Consistent Submission Receipts & Aligned Moderation Studio"
summary: "Rebuilds the end-to-end contribution and sync pipeline across entries, articles, gallery, chronicle, fan projects, and fan groups; introduces a structured review timeline with readable snapshots and inline code/links; unifies post-submission receipts across all six editors; and aligns preview isolation with the admin review studio."
order: -18
pinned: false
draft: false
autoOpen: true
---
Hello, observers.

**V3.6.2 overhauls the entire contribution and review lifecycle—from editors and backend sync to the author review timeline and admin moderation studio—so every submission is reliable, transparent, and effortless to follow.**

## 01 · Rebuilt Review Timeline: Clear Progress, Readable Snapshots & Rich Discussions

[My Reviews](/en/contribute/review/) has been redesigned around a unified chronological timeline that brings every review update into one cohesive view:

- **4-Step Lifecycle & Automated Checks**: Track your submission round and progress at a glance. Entry and chronicle reviews now surface detailed automated check runs, one-click status sync, and a direct button to open live change previews.
- **Structured Snapshots for Every Contribution Type**: Expanding any round snapshot for articles, gallery sets, fan projects, chronicle events, fan groups, or wiki entries renders a clean metadata grid and formatted prose instead of raw data, with raw fields neatly tucked into a secondary disclosure.
- **Inline Code Badges & Safe Links**: Field references and citation URLs inside review notes, read-only inline diff comments, and discussion threads render as crisp inline code badges and safe external links, with automatic silent refresh when you return to the tab.

## 02 · Unified Post-Submission Experience Across All Six Editors

We resolved missing review records in My Space, fixed build and sync failures on entry submissions, and aligned post-submission receipts across every contribution flow:

- **Consistent Receipts & Revision Banners**: Submitting through the [Entry Editor](/en/contribute/editor/), [Article Submission](/en/articles/submit/), [Gallery & Design Sets](/en/gallery/manage/), [Chronicle Submission](/en/chronicle/submit/), [Fan Project Application](/en/community/activities/apply/), or [Fan Group Registration](/en/community/groups/apply/) now displays a unified receipt linking directly to both the review timeline and [My Space · Submissions & Reviews](/en/account/#creator), while reopened returned drafts highlight reviewer notes prominently at the top.
- **Improved Editor Validation & Canonical IDs**: Upgraded metadata guidance and local draft detection in the unified editor, enforced canonical permanent IDs and controlled genres, and completed the canonical migration of [tobia](/en/database/artists/solo/tobia/) with seamless redirects.
- **Atomic Sync & Rollback Safeguards**: Multi-file updates now sync in a single atomic commit with periodic reconciliation and clean review-state rollback on deletion.

## 03 · Hardened Change Previews & Aligned Admin Moderation Studio

- **Zero-Config Preview Protection**: Preview deployments automatically disable search indexing, production analytics, and unrelated sensitive controls while filtering bot deployment noise and surfacing clean preview links.
- **Front-to-Back Review Alignment**: The admin review studio and fan-group moderation drawer now mirror the exact same workflow steps, read-only inline diff comments, rich inline formatting, live preview links, and admin-only sync diagnostics—helping maintainers review and publish faster.

Explore the refreshed workflow in [Contribute](/en/contribute/) and [My Space · Submissions & Reviews](/en/account/#creator)!
