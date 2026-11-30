# YouTube API capabilities for Xelar Notify

Research date: 2026-11-30. Scope: inbound events, outbound actions, application integration (Google Cloud, quota, policy), and linking a streamer's personal account. All claims are cited to sources fetched on 2026-11-30. Anything not confirmed by an official source is marked **unverified** or **third-party**.

## Summary

- **Push from YouTube is narrow.** The only first-party push mechanism is PubSubHubbub/WebSub on the per-channel Atom feed. Google documents it as firing only on **video upload, title change and description change** [1]. Google documents no push for live start or end, premieres, comments, subscribers, members or Super Chats. We found no first-party Google Cloud Pub/Sub or webhook product for YouTube channel events [1][7].
- **Live start and end must be derived.** Use a WebSub ping as a trigger, then `videos.list` (1 unit) to read `snippet.liveBroadcastContent` (`upcoming`/`live`/`none`) and `liveStreamingDetails.{scheduledStartTime, actualStartTime, actualEndTime}` [10][2]. Follow that with targeted polling, only around known scheduled or active broadcasts. Whether WebSub fires when a live or premiere entry is created has not been verified and needs a spike.
- **Live chat events (Super Chat, Super Sticker, new member, gift memberships, milestones, Jewels gifts, bans, chat ended)** come through `liveChatMessages`. Two options are documented: `list` polling (5 units per call, server-dictated `pollingIntervalMillis`) and the newer `streamList` server-streaming RPC over gRPC/HTTP2 at `youtube.googleapis.com:443`. `streamList` accepts an API key or OAuth and is documented at 5 units per call [3][4][5][6]. `streamList` is the right fit: it is close to push, but it only exists while a broadcast is live.
- **Outbound actions are limited and expensive.** We can post live chat messages and polls (20 units), comments and replies (50), and video, playlist and thumbnail updates (50 each) [2][22][30][31]. A Community **`posts` API now exists, but only as a pilot for select launch partners**, with GA "planned for 2027" [8][7]. Channel bulletins via `activities.insert` are not documented any more; only `activities.list` exists [32].
- **Quota.** The default is 10,000 units/day for general methods. Since 2026-06-01, `search.list` and `videos.insert` have separate buckets of 100 calls/day each at 1 unit per call [2][7]. Raising quota requires a **YouTube API Compliance Audit** [15]. Policy III.D.1.c requires **exactly one API project per API client** [14]. That rules out copying the Twitch "pool of apps, least-loaded" pattern (`TwitchAppEntity.maxCost`) for YouTube.
- **Auth.** API keys are enough for public reads (feeds, `videos.list`, `streamList`). OAuth 2.0 user consent is required for anything channel-private or any write. **Service accounts are not supported**: YouTube returns `youtubeSignupRequired`, and Google's guides call this a `NoLinkedYouTubeAccount` error [18]. All YouTube scopes need the sensitive-scope app verification. Until it passes, the app is capped at **100 new users for the lifetime of the project** [19][20]. In Testing mode, refresh tokens **expire after 7 days** [12][21].
- **Policy constraints for a notification service.** Store authorized API data for at most 30 days, then refresh or delete it (tokens are exempt) [14 III.E.4]. Delete data within 7 days of the user revoking access in our app, and within 30 days if they revoke via Google [14 III.D.2.c]. We need a privacy policy, links to the YouTube ToS and Google privacy policy, a revoke link, and YouTube attribution and branding [14 III.A, III.F]. Automated comments or likes require the user's express consent [14 III.I.2].
- **Recommendation.** Build YouTube as a hybrid source:
  - Use WebSub for "new video" and as a trigger, keyless and push.
  - Use API-key `videos.list` for classifying videos and running scheduled live checks, batched by ID.
  - Optionally use OAuth-linked streamers for live detection (`liveBroadcasts.list mine=true`, 1 unit) and chat/Super Chat/member events via `streamList`.
  - For outbound, ship only live chat messages first (`youtube.force-ssl`). Defer community posts until the posts API reaches GA.
  - Start OAuth verification early, with the minimal scope set.

## Findings

### 1. Receiving notifications (inbound)

#### 1.1 PubSubHubbub / WebSub channel feed

| Item | Value |
|---|---|
| Hub | `https://pubsubhubbub.appspot.com/subscribe` (Google hub; supports PuSH 0.4, and 0.3 except permanent subscriptions) [1][17] |
| Topic | `https://www.youtube.com/xml/feeds/videos.xml?channel_id=<CHANNEL_ID>` [1] |
| Subscribe | Form POST: `hub.mode=subscribe`, `hub.topic`, `hub.callback`, plus optional `hub.lease_seconds` and `hub.secret` [1][16] |
| Verification of intent | Hub sends GET with `hub.mode`, `hub.topic`, `hub.challenge`, `hub.lease_seconds`. We must return 2xx echoing `hub.challenge` exactly, or 404 to refuse [16 §5.3] |
| Lease | The hub may ignore the requested lease. Subscribers MUST resubscribe before it expires, and there are no perpetual leases [16 §5.3.1][17]. Google publishes no default or maximum. Third-party reports give 432000 s (5 days) as the common granted value. Store the `hub.lease_seconds` returned in the verification GET and renew about 1 day early. |
| Authenticity | With `hub.secret` set, deliveries carry `X-Hub-Signature: <alg>=<hmac(body)>`. The spec allows sha1/sha256/sha384/sha512 [16 §7.1]. **Which algorithm Google's hub uses is unverified** (community code expects `sha1`). Use an unguessable per-subscription callback URL as a second factor [16 §5.1]. |
| Delivery | We must reply 2xx. A 410 lets the hub drop the subscription. Hubs SHOULD retry failures within their own limits [16 §7]. No ordering or exactly-once guarantees, so dedup is required. |
| Cost | No API quota. No OAuth. Works for any public channel. |
| Fires on | Video upload, title update, description update [1] |
| Not documented | Live start or end, premieres starting, scheduled-stream creation, deletions, privacy changes, Shorts-specific events, comments, subscribers, members [1] |

Payload (Atom, abbreviated) [1]:

```xml
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns="http://www.w3.org/2005/Atom">
  <link rel="hub" href="https://pubsubhubbub.appspot.com"/>
  <link rel="self" href="https://www.youtube.com/xml/feeds/videos.xml?channel_id=CHANNEL_ID"/>
  <title>YouTube video feed</title><updated>…</updated>
  <entry>
    <id>yt:video:VIDEO_ID</id><yt:videoId>VIDEO_ID</yt:videoId><yt:channelId>CHANNEL_ID</yt:channelId>
    <title>Video title</title><link rel="alternate" href="https://www.youtube.com/watch?v=VIDEO_ID"/>
    <author><name>Channel title</name><uri>https://www.youtube.com/channel/CHANNEL_ID</uri></author>
    <published>…</published><updated>…</updated>
  </entry>
</feed>
```

Pitfalls. These are third-party reports, so verify them in the spike:

- Pings can arrive for private or not-yet-published videos, and for old videos that were edited.
- Re-fetching the feed right after a ping often does not contain the entry yet [29].
- A deletion or privacy change reportedly arrives as an `at:deleted-entry` tombstone (search-result anecdote, codeberg issue) [40].

Consequences:

- Treat every ping only as "something about video X changed".
- Always confirm with `videos.list` before notifying.
- Dedupe on `(videoId, state transition)`, not on the ping itself.
- Shorts appear as ordinary video entries. The feed has no Shorts flag (docs are silent).

#### 1.2 Live streams, upcoming streams, premieres

| Mechanism | Auth | Quota | Covers | Notes |
|---|---|---|---|---|
| `videos.list?id=…&part=snippet,liveStreamingDetails` | API key (public) | 1 per call, comma-separated IDs [2][35] | `liveBroadcastContent` = `live`/`upcoming`/`none`; `scheduledStartTime`, `actualStartTime`, `actualEndTime`, `concurrentViewers`, `activeLiveChatId` [10] | Max IDs per call is not stated on the page (commonly 50, **unverified**). Cheapest state probe. |
| `liveBroadcasts.list?broadcastStatus=active\|upcoming&mine=true` | OAuth `youtube.readonly` (or `youtube`/`force-ssl`) [9] | 1 [2] | Only the authenticated channel's broadcasts | Cannot target other channels except by `id`. Needs a linked streamer. |
| `search.list?channelId=…&type=video&eventType=live\|upcoming` | API key | 1 unit, separate bucket of **100 calls/day** [2][33] | Any channel | Index lag and incomplete results [33]. Useless at scale. |
| `playlistItems.list` (uploads playlist) | API key | 1 [37] | New uploads | Polling fallback if WebSub is missed |
| `videos.batchGetStats` (new 2026-06-03) | API key for public | 1 unit, own bucket of 10k/day [7][36] | Stats only: views, likes, comments, duration | No live state, so it can't replace `videos.list` |

Premieres are not mentioned anywhere in the `videos` resource docs [10]. A premiere is believed to expose `liveBroadcastContent=upcoming/live` like a live stream (**unverified, needs spike**).

Recommended detection pipeline:

1. A WebSub ping triggers `videos.list`.
2. If the result is `upcoming`, schedule checks around `scheduledStartTime` (for example T-5m, then every 60s until `actualStartTime` appears, with a cap).
3. While the video is `live`, check `actualEndTime` at a low frequency (for example every 2–5 min), or treat `chatEndedEvent` from `streamList` as the end [5].

For linked streamers, a periodic `liveBroadcasts.list mine=true` (1 unit) also catches streams created without a WebSub ping.

Quota illustration (default 10,000 units/day):

- Polling one channel every 60 s costs 1,440 units/day. Doing that blindly for N channels does not scale.
- Batched `videos.list` over the IDs being watched costs about 1,440 units/day in total, regardless of N, if all IDs fit in one call.
- Targeted polling only around scheduled times reduces this to a few dozen units per stream.

#### 1.3 Live chat, Super Chat, members, gifts

`liveChatMessage.snippet.type` values [5]:

| Type | Notes |
|---|---|
| `textMessageEvent` | — |
| `superChatEvent` | `amountMicros`, `currency`, `amountDisplayString`, `userComment`, `tier` |
| `superStickerEvent` | Sticker image URL is not available via the API |
| `newSponsorEvent` | New member: `memberLevelName`, `isUpgrade` |
| `memberMilestoneChatEvent` | — |
| `membershipGiftingEvent` | — |
| `giftMembershipReceivedEvent` | — |
| `giftEvent` | Jewels; the same `id` may be re-sent with an updated `comboCount` |
| `pollDetails` | — |
| `userBannedEvent` | — |
| `sponsorOnlyModeStartedEvent` / `sponsorOnlyModeEndedEvent` | — |
| `chatEndedEvent` | Not sent for a channel's default broadcast |
| `tombstone` | Deleted message |

`messageDeletedEvent` and `messageRetractedEvent` were removed from the docs on 2026-06-23 [7].

| Option | Transport | Auth | Quota | Notes |
|---|---|---|---|---|
| `liveChatMessages.list` | HTTPS polling | Auth not stated on the page [4] | 5 per call [2][4] | Must wait `pollingIntervalMillis`. Sending too fast returns `rateLimitExceeded`. The first call returns only recent messages, with no history [4]. |
| `liveChatMessages.streamList` | Server-streaming (gRPC `V3DataLiveChatMessageService.StreamList` at `youtube.googleapis.com:443`, or web) | API key (`x-goog-api-key`) **or** OAuth bearer [6] | "5 units" per call [3] | Resume with `pageToken`=last `nextPageToken`. `RESOURCE_EXHAUSTED` means calls are too frequent. `FAILED_PRECONDITION` covers both chat ended and chat disabled. HTTP/2 caps concurrent streams per connection, so use a channel pool at scale [3][6]. Whether 5 units are charged per stream open or per pushed response is **unverified**. Not mentioned in revision history (introduction date unknown). |
| `superChatEvents.list` | HTTPS | OAuth (`youtube.readonly` minimum) [26] | 1 [2] | Last 30 days of Super Chats. A good reconciliation/backfill path, but not real time. |

`activeLiveChatId` is available from `videos.list` (`liveStreamingDetails`) while the video is live [10][6], so `streamList` works for any public live stream with only an API key. A poll's vote tally requires channel-owner OAuth [5].

#### 1.4 Comments, subscribers, members

| Event | Mechanism | Auth | Quota | Push? |
|---|---|---|---|---|
| New comments | `commentThreads.list?allThreadsRelatedToChannelId=…&order=time` [25] | API key for public. OAuth needed for `moderationStatus=heldForReview/likelySpam` | 1 | Poll only |
| New subscribers | `subscriptions.list?myRecentSubscribers=true` [24] | OAuth (channel owner) | 1 | Poll only. Results "might be limited" (cap not stated). Only public subscriptions, presumably (**unverified**) |
| New members | `members.list?mode=updates` [23] | OAuth `youtube.channel-memberships.creator` | Quota table says 1 [2], method page says 2 [23] (doc conflict) | Delta-stream polling. **Access must be requested from a Google/YouTube representative**, and the channel needs memberships enabled [23] |
| New members, live only | `newSponsorEvent` via `streamList` | API key/OAuth | see 1.3 | Only while a broadcast with chat is live |

#### 1.5 First-party alternatives

We found no YouTube event source on Google Cloud Pub/Sub, Eventarc or a webhook product in the YouTube docs. The revision history mentions push only for the 2015 PubSubHubbub launch [1][7]. The Google hub is the only official push endpoint [7 (2015-04-16)].

### 2. Sending (outbound actions)

| Action | Endpoint | Min scope | Quota | Restrictions |
|---|---|---|---|---|
| Post live chat message or poll | `liveChatMessages.insert` (`textMessageEvent`, `pollEvent`) | `youtube.force-ssl` (or `youtube`) [22] | 20 [2][22] | Chat must be active. Disabled chat → `liveChatDisabled`; ended chat → `liveChatEnded`. One active poll. Rate-limited. Max length not stated [22]. |
| Delete chat message | `liveChatMessages.delete` | owner or moderator | — | [5] |
| Reply to comment | `comments.insert` | `youtube.force-ssl` [30] | 50 (+2 with snippet) [30] | `canReply` must be true. No replies to private parents. |
| Top-level comment | `commentThreads.insert` | `youtube.force-ssl` | 50 [2] | — |
| Update video metadata | `videos.update` | `youtube` / `youtube.force-ssl` / `youtubepartner` [31] | 50 | **Full-part overwrite**: omitted fields are cleared [31] |
| Playlists / items | `playlists.*`, `playlistItems.*` | `youtube` | 50 each [2] | — |
| Thumbnail | `thumbnails.set` | `youtube` | 50 [2] | Supports Shorts since 2026-11-03 [7] |
| Live broadcast control | `liveBroadcasts.insert/update/transition` | `youtube` | 1 each [2] | — |
| Community post | `posts.insert/update/delete/imageUpload` | not documented | not documented | **Pilot, select launch partners only. GA planned for 2027** [8][7] |
| Channel bulletin | `activities.insert` | — | — | Not documented any more; only `activities.list` exists [32]. Channel discussions were removed on 2024-04-30 [7]. |

Policy: automating comments or other actions requires the user's specific, express consent [14 III.I.2]. Each live chat message spends 20 of the 10,000 daily units, so about 500 messages/day per project at default quota.

### 3. Application integration

**Credential types [13][18]:**

- **API key.** Public reads: feeds, `videos.list`, `commentThreads.list` (public), `streamList` [6]. No user consent.
- **OAuth 2.0 web client.** Required to "insert, update, or delete resources" and for any private user data, such as `mine=true` [13].
- **Service account.** Not usable. "YouTube does not support Service Accounts" (`youtubeSignupRequired` / `NoLinkedYouTubeAccount`), because a service account cannot be linked to a YouTube channel [18]. The partner service-account flow is only for CMS content owners.

**Quota model [2][7][15]:**

- 10,000 units/day for general methods.
- `search.list` and `videos.insert` have separate buckets of 100 calls/day each at 1 unit per call (granular buckets since 2026-06-01).
- `videos.batchGetStats` has its own 10k bucket.
- Invalid requests cost at least 1 unit.
- Quota resets at midnight Pacific time.

**Extending quota [15]:**

- Submit the "YouTube API Services – Audit and Quota Extension Form". The audit checks ToS and Developer Policies compliance.
- Projects already audited in the last 12 months re-submit the same form. There are appeal, periodic-audit and change-of-control forms.
- No SLA ("as soon as possible").
- Extra quota may be used only for the approved use case [14 III.D.3].

**Single project rule [14 III.D.1.c].** Create exactly one API project per API client, and don't use one project for several clients. Splitting load across several projects is quota circumvention. Xelar should use **one** Google Cloud project for YouTube and size quota via the audit.

**OAuth consent and verification [19][20][21]:**

- **Testing mode.** Up to 100 listed test users. Their authorizations and refresh tokens expire 7 days after consent.
- **In production, unverified.** An "unverified app" warning is shown, with a **lifetime cap of 100 new users** for the project when it requests sensitive scopes.
- **Verification for sensitive scopes.** Requires all of:
  - a homepage on a verified domain (Search Console);
  - a privacy policy linked from the homepage and the consent screen;
  - Google sign-in branding;
  - a use-case justification with the narrowest scopes;
  - a demo video of the OAuth flow.
- **Restricted scopes** additionally need an annual third-party security assessment.
- Google's scopes reference does not show sensitivity labels for the YouTube scopes [27]. In practice every `youtube*` scope is flagged sensitive in the console (**unverified from docs; confirm in the console**). None is believed to be restricted.

**Developer Policies relevant to Xelar [14]:**

- **Data storage (III.E.4)**
  - Tokens may be stored as long as needed for the consented purpose.
  - Other authorized and unauthorized API data must be refreshed or deleted within 30 days. This covers cached titles, thumbnails, channel names and stored notification payloads containing YouTube data.
  - Stored data must be kept reasonably current.
- **Revocation (III.D.2.c)**
  - Provide an in-app revoke that calls `https://oauth2.googleapis.com/revoke` immediately [11], then delete authorized data within 7 days.
  - If the user revokes via Google security settings, delete within 30 days, and check token validity periodically.
  - Link to Google's security settings page.
- **Privacy policy and terms (III.A)**
  - Link to the YouTube ToS and bind users to it.
  - Disclose use of YouTube API Services, link the Google Privacy Policy, and describe collection, use and sharing.
  - Provide a privacy contact.
- **Branding (III.F.2)**
  - Attribute YouTube as the source of YouTube content in Discord, Telegram and webhook messages.
  - Don't make non-YouTube content look like YouTube's.
- **Data use (III.E.2, III.E.4.h)**
  - Don't aggregate across content owners.
  - Don't present derived metrics as YouTube data.
- **Audits (III.H, ToS §6)**
  - YouTube may audit, and we must supply test accounts on request [14][34].
  - On termination, delete all API data [34 §24.3].

### 4. Personal account linking (streamer OAuth)

**Flow** (web server, authorization code) [11]:

- Authorization: `https://accounts.google.com/o/oauth2/v2/auth` with `access_type=offline`, `include_granted_scopes=true` for incremental scopes, and `prompt=consent` when a new refresh token is needed.
- Token exchange: `https://oauth2.googleapis.com/token`.
- Revocation: `https://oauth2.googleapis.com/revoke`.
- Access tokens are short-lived (`expires_in`).
- The refresh token is returned only on the first consent unless `prompt=consent` is sent.

**Refresh token invalidation [12]:**

- the user revokes access;
- 6 months unused;
- Testing-mode 7-day expiry;
- time-based access expires;
- the **100 refresh tokens per Google account per OAuth client** limit is exceeded (the oldest is silently invalidated);
- password change (Gmail scopes only, so not relevant here).

Handle `invalid_grant` by marking the link "needs re-auth" and notifying the user.

**Channel selection and brand accounts:**

- An OAuth grant is tied to the channel the user picks on the consent screen. For brand accounts, users pick the Google account and then the brand channel. This comes from third-party reports and YouTube Help [39]. The official API docs are silent [38].
- `channels.list?mine=true` returns the single channel the token represents [28][38].
- To link several channels owned by one Google account, run the flow once per channel and store one token per channel ID. Multi-channel access with one token exists only for CMS content owners (`onBehalfOfContentOwner`/`managedByMe`) [28].
- Accounts with no channel fail with `youtubeSignupRequired` [18].

**Minimal scopes per capability [9][13][22][23][26][27]:**

| Capability | Scope |
|---|---|
| Identify channel, list own broadcasts, Super Chat history, recent subscribers | `youtube.readonly` |
| Post live chat messages, comments/replies, delete chat messages | `youtube.force-ssl` (superset of readonly for these resources) |
| Members list | `youtube.channel-memberships.creator`, plus YouTube access approval |
| Video/playlist/thumbnail edits | `youtube` (or `force-ssl` for videos.update) |

Start with `youtube.readonly` only. Add `force-ssl` incrementally when a user enables "post to chat".

**Comparison with the Twitch model in this repo:**

| Aspect | Twitch (current) | YouTube |
|---|---|---|
| App credential | Pool of `TwitchAppEntity` (client_id/secret, app access token via `client_credentials`, `maxCost` 9500, least-loaded selection) | One Google Cloud project. A pool of projects is prohibited [14 III.D.1.c]. No app-level token: API key for public data. |
| Event subscription | EventSub webhooks per event type, app token, HMAC with `webhook_secret` | WebSub per channel feed (uploads only) plus derived polling and `streamList`. Optional `hub.secret` HMAC. |
| Cost unit | EventSub subscription cost | Daily request quota (10k units), reset at midnight PT |
| Streamer consent | Needed only for privileged topics (subs, cheers) | Needed for anything private or any write; not needed for upload/live detection of public streams |
| Token lifetime | Twitch refresh tokens | Refresh token plus Google-specific invalidation rules and the 7-day Testing expiry |
| Review gate | none comparable | OAuth sensitive-scope verification, plus a quota audit to grow beyond 10k |

## Fit with Xelar Notify

**`webhook-receiver`:**

- Add `GET /youtube/websub/:subscriptionId`, which echoes `hub.challenge` after checking that the `hub.topic` and `hub.mode` match a pending row.
- Add `POST /youtube/websub/:subscriptionId`:
  1. verify `X-Hub-Signature` against the per-subscription secret;
  2. parse the Atom payload, including `at:deleted-entry`;
  3. dedupe in Redis on `yt:{videoId}:{sha(updated)}`;
  4. publish to a new `youtube.feed` queue.
- The callback must be public, like the Twitch one.

**`api`, or a new `youtube-watcher` worker:**

- A cron job renews WebSub leases about 24 h before expiry, mirroring `TwitchSubscriptionsCronService`.
- Consume `youtube.feed`, call `videos.list` with the API key, and classify the item: new upload, upcoming, live, or ended.
- Schedule live checks with delayed messages or a cron over `youtube_video_watch`.
- Emit normalized `stream.online` / `stream.offline` / `video.published` events into the existing pipeline.
- Hold `streamList` connections for live broadcasts whose streamer enabled chat-derived events. Long-lived gRPC streams don't fit `webhook-receiver`, so a separate stateful worker with a channel pool is advisable.
- Hold a central quota ledger (Redis counter keyed by PT date) and enforce a budget per feature.

**`notification-worker` / `discord-bot`:** No change beyond new event types and templates, plus YouTube attribution in messages (III.F.2).

**Outbound:** a `youtube-dispatcher` consumer for `liveChatMessages.insert`, using the streamer's token, guarded by the quota ledger and explicit per-user opt-in.

**Data model:**

- `youtube_channel`: `channel_id`, handle, title, `user_id`, `thumbnail_url` + `refreshed_at` (refresh at least every 30 days).
- `youtube_websub_subscription`: `channel_id`, `callback_id`, `secret` (encrypted), `lease_expires_at`, `status`, `last_verified_at`.
- `youtube_oauth_link`: `channel_id`, `google_sub`, encrypted refresh token, granted scopes, `status` (active / needs_reauth / revoked), `revoked_at`. On revoke, purge dependent data within 7 days.
- `youtube_video_watch`: `video_id`, `channel_id`, `state`, `scheduled_start`, `actual_start`, `actual_end`, `live_chat_id`, `next_check_at`.

**Risks:**

- No push for live start: the latency is bounded by our polling cadence.
- WebSub reliability quirks [29].
- `streamList` quota semantics are unclear.
- The verification and audit lead time is unknown.
- The 100-user lifetime cap if verification is delayed.
- `members.list` gated by YouTube access approval.
- The 30-day data refresh obligation affects stored templates and logs: `notification_log` rows containing YouTube titles must be pruned or redacted after 30 days.

## Open questions

1. **Spike:** do WebSub pings fire when a live stream or premiere is scheduled, goes live, or ends, and for Shorts? Also measure ping latency vs. publish time, and record the granted `hub.lease_seconds` and signature algorithm.
2. **Spike:** `streamList` quota accounting. Find out whether the 5 units are charged per RPC open or per response, and how long a single stream stays open. Verify it works with an API key on third-party live streams at our scale.
3. Maximum number of IDs per `videos.list` call, and whether live checks can be batched across all watched videos (1 unit per batch).
4. **Decision:** do we require OAuth linking for YouTube streamers, which gives better live detection, or support "public channel follow" with only an API key, which gives cheaper onboarding and needs no verification?
5. **Decision:** which outbound features ship in v1. Proposal: chat message only, and request `force-ssl` only then.
6. Confirm the console sensitivity classification of each YouTube scope, and the timeline and evidence for OAuth verification plus the YouTube quota audit.
7. The `members.list` access request process and the cost discrepancy (1 vs. 2 units).
8. Retention policy for `notification_log` YouTube content (30-day rule).
9. Monitor the `posts` API GA (2027) for community-post notifications.

## Sources

All official sources were accessed 2026-11-30. Third-party sources are labelled.

1. https://developers.google.com/youtube/v3/guides/push_notifications
2. https://developers.google.com/youtube/v3/determine_quota_cost
3. https://developers.google.com/youtube/v3/live/docs/liveChatMessages/streamList
4. https://developers.google.com/youtube/v3/live/docs/liveChatMessages/list
5. https://developers.google.com/youtube/v3/live/docs/liveChatMessages
6. https://developers.google.com/youtube/v3/live/streaming-live-chat
7. https://developers.google.com/youtube/v3/revision_history
8. https://developers.google.com/youtube/v3/docs/posts
9. https://developers.google.com/youtube/v3/live/docs/liveBroadcasts/list
10. https://developers.google.com/youtube/v3/docs/videos
11. https://developers.google.com/youtube/v3/guides/auth/server-side-web-apps
12. https://developers.google.com/identity/protocols/oauth2
13. https://developers.google.com/youtube/v3/guides/authentication
14. https://developers.google.com/youtube/terms/developer-policies
15. https://developers.google.com/youtube/v3/guides/quota_and_compliance_audits
16. https://www.w3.org/TR/websub/
17. https://pubsubhubbub.appspot.com/
18. https://developers.google.com/youtube/v3/docs/errors
19. https://support.google.com/cloud/answer/13464321
20. https://support.google.com/cloud/answer/7454865
21. https://support.google.com/cloud/answer/15549945
22. https://developers.google.com/youtube/v3/live/docs/liveChatMessages/insert
23. https://developers.google.com/youtube/v3/docs/members/list
24. https://developers.google.com/youtube/v3/docs/subscriptions/list
25. https://developers.google.com/youtube/v3/docs/commentThreads/list
26. https://developers.google.com/youtube/v3/live/docs/superChatEvents/list
27. https://developers.google.com/identity/protocols/oauth2/scopes
28. https://developers.google.com/youtube/v3/docs/channels/list
29. (third-party) https://kevincox.ca/2021/12/16/youtube-websub/
30. https://developers.google.com/youtube/v3/docs/comments/insert
31. https://developers.google.com/youtube/v3/docs/videos/update
32. https://developers.google.com/youtube/v3/docs/activities
33. https://developers.google.com/youtube/v3/docs/search/list
34. https://developers.google.com/youtube/terms/api-services-terms-of-service
35. https://developers.google.com/youtube/v3/docs/videos/list
36. https://developers.google.com/youtube/v3/docs/videos/batchGetStats
37. https://developers.google.com/youtube/v3/docs/playlistItems/list
38. https://developers.google.com/youtube/v3/guides/implementation/channels
39. (official help page plus third-party reports, seen via search results only, not fetched) https://support.google.com/youtube/answer/3046478 ; https://gist.github.com/veuncent/e0b831ab41d598961d2656c7fc5cc0f9 ; https://community.make.com/t/youtube-2nd-channel-oauth-issue/37742
40. (third-party, search-result snippet only) https://codeberg.org/Benjamin_Loison/youtube_push_notifications/issues/24 ; lease 432000 s: https://git.linux.ucla.edu/lug/invidious/commit/7425700009b2e127775ba33b9b9cf661867ecc2e
