# Sources and verification

Load when: you are about to search or fetch documentation, or must decide whether a claim is good enough to state.

## Source priority

1. Official Google docs:
   - developers.google.com/youtube (Data API v3, Live Streaming API, push notifications guide)
   - developers.google.com/identity (OAuth 2.0, scopes, verification)
   - Google Cloud console / API quota docs
   - YouTube API Services Terms of Service and Developer Policies
2. Specs: W3C WebSub, PubSubHubbub 0.4.
3. Third-party (blog posts, Stack Overflow, GitHub issues, issue trackers) — only to fill gaps or describe observed real-world behaviour. Always label as third-party in the text.

## Verification rules

- Verify, don't recall. APIs, quotas and policies change; training memory is not a source.
- Every non-trivial claim (endpoint, scope, quota cost, limit, policy rule) must cite a page fetched in this session.
- If unconfirmed, mark it explicitly: `unverified`, `docs are silent`, or `third-party only`.
- When official pages contradict each other, report both values with both sources; do not pick one silently.
- Record the access date for every source.
