# Security policy

## Reporting a vulnerability

Please **do not** open a public issue, pull request or discussion for a security problem.

Report it privately through GitHub: open the repository's **Security** tab and choose **Report a vulnerability**. The report is visible only to the maintainers.

A useful report includes:

- the affected service (`api`, `webhook-receiver`, `notification-worker`, `discord-bot`) and endpoint, command or queue;
- what an attacker needs (anonymous, registered user, guild admin, network access) and what they gain;
- steps to reproduce against a **local** setup, and the commit you tested.

## What to expect

This is a small project maintained on a best-effort basis. We will acknowledge the report, keep you updated while we work on a fix, and tell you when it is deployed. Please keep the details private until then. We are happy to credit you in the fix notes if you want.

## Scope

In scope: the code in this repository and the services built from it.

Please do not:

- test against the production deployment, its Discord bot, or other people's accounts, servers or data;
- run denial-of-service, spam or social-engineering attempts;
- access, change or keep data that is not yours beyond what is needed to demonstrate the issue.

Third-party platforms (Twitch, Discord, Cloudflare, GitHub) have their own disclosure programmes; report issues in them there.

## Supported versions

Only the latest deployed version is supported. Fixes are not backported.
