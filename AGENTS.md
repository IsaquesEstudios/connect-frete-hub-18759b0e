<!-- LOVABLE:BEGIN -->
- Delivery list filters live in the /entregas URL search params so shared links reopen with the same filters.
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

<!-- LOVABLE:BEGIN -->
## Technical rules

- Keep delivery input validation in the browser-safe delivery parsing module and reuse it on the server, so partial pasted data follows the same tested validation rules.
- Keep delivery status filtering, selection and per-creator edit checks (admin edits all, support staff only their own) in the browser-safe status module; enforce visibility on both list and detail server reads so inactive deliveries cannot be opened by other users.
- Share delivery content comparison and expiration cutoffs with browser-safe modules; use an external-database trigger for concurrent duplicate protection and SQL-only scheduling for persisted expiration, with authenticated reads/writes as a fallback. Why: concurrent saves and idle periods must not bypass lifecycle rules.

- All database schema changes and queries for app data must run on the external blyx database (`EXT_SUPABASE_*`, accessed via apikey + Bearer of the service key). The Lovable Cloud tools (`supabase--run_sql`, `lovable supabase query`, `lovable auth-session`) target the separate Lovable Cloud project (uvhzlqjvmpuzmgdqbrqv) and do not touch the site's data. Why: the app's client (`loose-client.ts`) and server functions authenticate against blyx, so Cloud-side changes have no effect.

- All fetches to the site database and to server functions go through the global retry wrapper installed in src/start.ts (src/lib/net/retry-fetch.ts): network failures retry for every method, 502/503/504 only for reads. Why: users must not see errors from brief connection drops, and writes must not be duplicated.
