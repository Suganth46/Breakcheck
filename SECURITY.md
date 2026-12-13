# Reporting a security vulnerability

Email the address listed on [the maintainer’s GitHub profile](https://github.com/Suganth46)
with the subject **BreakCheck security report**. Keep the details private.
Do not post them in a public issue, pull request or workflow log.

Include what you can safely share.

- The affected commit or version, deployment method and component.
- The permissions needed, what happened and what data or users could be affected.
- Minimal steps to reproduce with test accounts and a synthetic OpenAPI document.
- A way to contact you privately for follow-up.

Use only systems you own or have permission to test. Remove passwords, JWTs,
API keys, cookies, webhook secrets and personal information from any example.
Avoid sending raw HAR files, database dumps or private API specifications.
If a credential has already been exposed, revoke or rotate it immediately.

Please coordinate public disclosure with the maintainer so affected users
have time to apply a fix.
