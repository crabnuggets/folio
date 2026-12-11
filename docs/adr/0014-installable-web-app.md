# ADR 0014: Make the web app installable until the Android client exists

Status: Accepted by the user, 2026-12-11.

## Context

[ADR 0001](0001-platform-and-delivery.md) calls for a native Kotlin Android client and notes that a PWA alone does not meet that target. The client does not exist yet, so the owner uses Folio on a phone in a browser tab. Go serves the app's page as well as its API ([ADR 0004](0004-first-hosted-version.md)), so while the free host is asleep a phone gets nothing from Folio for up to a minute.

## Decision

- The web app is installable: a manifest, home-screen icons made from the Dot leaves mark, and a standalone window. It stands in for the Android client and does not replace it.
- A service worker keeps the app shell only: the page, its scripts, styles and fonts. It never answers or stores a request to `/api`, `/auth/config`, `/mcp` or the other paths Go reserves. No amount, token or key is ever in a cache, so Folio stays online-first (ADR 0001) and cannot show stale financial data.
- With the shell cached, Folio paints at once. While the server is asleep or the phone is offline it says so and keeps trying; it shows no amounts until the server answers.
- A newer app shell waits until the owner chooses Reload in a notice, or until every Folio window has closed. Folio never reloads by itself, because unsaved edits and retry commands live in the page. Go serves the worker and the manifest with `no-cache`.
- An installed Folio keeps its Supabase session in `localStorage`, so it opens signed in. A browser tab keeps the session in `sessionStorage` as before and forgets it when the tab closes.
- Android Chrome is the tested target. iOS gets the icon and the manifest and is not tested.

## Consequences

The installed app holds a refresh token in browser storage on the phone, which the browser tab never does. A script running on Folio's origin could read it, so the `script-src 'self'` policy and the bundled dependencies are what guard it; so is the phone's screen lock. The owner accepted this because an app that asks for Google on every launch is not a usable stand-in, and the Android client would keep a refresh token on the device too. Signing out removes it.

An owner who dismisses the notice keeps the older shell until they reload or close Folio. A change to the API that an older shell cannot use must wait for that or stay compatible.

Google sign-in still uses a popup. It has not been tried inside an installed app on a phone; if the popup cannot reach the window that opened it there, the installed app needs a full-page redirect instead.

Sharing a statement from another Android app into the import ([ADR 0012](0012-import-with-the-owners-claude-key.md)) is planned next. The worker would hold the shared files on the phone until the import dialog takes them, which that change must reconcile with "Folio keeps neither the files nor the note".
