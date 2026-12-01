# Capability analysis

Load when: the task asks what YouTube can or cannot do — an endpoint, event type, push mechanism, write action, or a comparison of options.

## Per-capability checklist

For each capability, state:

| Field | What to give |
|---|---|
| Mechanism | Endpoint, method, or push channel (e.g. `videos.list`, WebSub feed, gRPC `streamList`) |
| Auth | API key / OAuth scope(s) / not possible with service accounts |
| Quota | Cost in units per call, plus any separate per-method bucket |
| Delivery | Push or poll; latency; ordering and duplicate guarantees |
| Payload | Short example of the relevant fields |
| Limits & pitfalls | Rate limits, availability windows (e.g. live-only), access approvals, known bugs |

Use a comparison table (capability × auth × quota × push/poll × latency) when covering more than two options.

## Exists vs. does not exist

- State plainly when YouTube has no equivalent of a Twitch feature (e.g. no first-party subscription for some event type).
- For each gap, list realistic workarounds with their quota cost and latency, and say which one you'd pick.
- Never present a polling workaround as if it were push.
