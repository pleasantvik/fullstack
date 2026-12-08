**Increment:** 1.8 — CI
**Date drafted:** 2026-12-08
**Status:** draft

---

## LinkedIn

My type-check had been passing for three months. It had never run.

This month I added CI to my task manager: every pull request now runs lint,
type-check and tests on a fresh machine, and builds the Docker images. Before
wiring any of it into GitHub Actions, I ran each check by hand to see what it
actually did.

The type-check script at the root of the repo runs the same command in every
app that has one. The API didn't have one. So the command skipped it, printed
nothing, and reported success - every time, since September. A green result
from a check that checked nothing.

The linter was the opposite surprise. Its first run found 16 problems, and one
was a real bug: a cookie value in an unexpected shape reached code that assumed
a string, and the request failed with a 500. The compiler accepted it because
the library typed that value as `any`. The type-aware lint rules didn't. Fixed,
with a test that reproduces it.

Then the part that makes CI mean something: GitHub now refuses to merge into
`main` unless all three checks pass. I proved that with a pull request
containing one deliberately broken test - the merge button went grey.

And on every merge, a second workflow builds the images and publishes them,
each tagged with the exact commit it came from. What gets deployed is an image,
not a `git pull` on a server - and rolling back means naming an older commit.

Numbers:
- Docker builds in CI with a layer cache: 2 min 48 s → 19 s (API), 1 min 44 s
  → 15 s (web)
- Lint problems: 16 → 0
- Tests: 0 → 10

The lesson I'm keeping: before you trust a green check, watch it go red once.

Next: the first deploy to a real server - by hand, every command written down.

#DevOps #GitHubActions #CICD #BuildInPublic #TypeScript

---

## X / Twitter

**1/**
My type-check had been passing for three months.

It had never run. 🧵

**2/**
The root script runs type-check in every app that has one.

The API didn't have one. So it was skipped - silently - and the result was green. Every time since September.

**3/**
The linter's first run: 16 problems.

One was a real bug - a cookie in an unexpected shape caused a 500. The compiler allowed it because the value was typed `any`. Type-aware lint rules didn't.

**4/**
Now every PR runs lint, type-check, tests and Docker builds on a fresh machine.

And `main` refuses the merge unless all three pass. Proved it with a deliberately broken test: merge button grey.

**5/**
Every merge publishes the images, tagged with the exact commit.

Deploy = pull an image. Rollback = name an older commit. No `git pull` on a server.

**6/**
Numbers:
- Docker builds with layer cache: 2m48s → 19s
- Lint problems: 16 → 0
- Tests: 0 → 10

**7/**
Before you trust a green check, watch it go red once.

Next: first deploy to a real server, by hand.
