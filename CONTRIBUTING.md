# Contributing

1. Follow "Run it" in the [README](README.md), then read [ARCHITECTURE.md](docs/ARCHITECTURE.md).
2. Before a pull request, run `npm run typecheck`, `npm run test:offline` and `npm run build`. If you changed the
   interface or the API, also run `npm run test:browser` and `npm run test:api` with the server running.

House rules:

- **Every number needs a source** the reader can open, and a plain reason.
- **Do not understate or exaggerate.** If data is missing, say so on the page.
- **Write for everyone.** Days, people and years rather than percentages and jargon.
- **The main app fits one screen** and text stays still while the year plays. The browser tests check this.
- **New main-app text goes through `t()`** and needs all 12 translations in `src/i18n/`. `npm run test:i18n` lists what is missing.
- **New data needs a licence entry** in `LICENSE-DATA.md` and a credit in `src/ui/Licenses.tsx`.
