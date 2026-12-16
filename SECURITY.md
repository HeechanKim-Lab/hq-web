# Security

HQ handles GitHub tokens, so please report problems privately: open a
[security advisory](../../security/advisories/new) on this repository instead of a public issue.

## How HQ treats your data

- **No database.** Tasks are issues and a GitHub Project in your own account; settings are `hq.config.json` in
  your own repository.
- **Your sign-in stays in your browser.** The GitHub token from sign-in is sealed (AES-256-GCM, key from
  `SESSION_SECRET`) into an http-only, secure cookie. The server never writes it anywhere.
- **Scopes.** GitHub OAuth apps can't be limited to one private repository, so sign-in asks for `repo` and
  `project`. HQ only calls the API for your data repository (`<login>/hq` by default) and its project. If that
  is too broad for you, run HQ yourself (local mode needs no OAuth app at all) or read the code: it's small.
- **Who may sign in** is set by `ALLOWED_LOGIN`. `*` lets anyone with a GitHub account use your server with
  their own repository; they then trust whoever runs the server with their token.
- **Local mode** listens on 127.0.0.1 only and refuses requests addressed to any other host name, so web
  pages can't reach it through DNS rebinding.
- **Calendar links** are fetched by the server, so only Apple (iCloud), Google Calendar and Outlook hosts are
  allowed, redirects are checked against the same list, and responses are capped at 5 MB.
- **Calendar feeds** are read with the server owner's `CALENDAR_TOKEN` and protected by `CALENDAR_KEY` in the
  URL. Anyone with a feed URL can read that area's tasks; change `CALENDAR_KEY` to revoke every link at once.
