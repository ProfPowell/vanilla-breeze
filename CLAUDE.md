# Claude Instructions

This file tells Claude how to operate within this project or workspace.

## Task Tracking

This project uses **beads** (`bd`) for issue tracking. Issues live in `.beads/issues.jsonl`.

See `AGENTS.md` (mirrored in `.claude/AGENTS.md`) and `admin/reference/pickup.md` for the full workflow.

---

## Project Context

- **Tech stack**: HTML-first CSS framework with Light DOM Web Components (zero runtime dependencies). Docs site built with **Cook SSG** (`site/`).
- **Local dev**: Caddy at https://vb.test. `npm run build` from root builds CDN bundles (`dist/cdn/`) and the docs site (`site/dist/pages`).
- **JS entry points**: `src/main.js` (full), `src/main-core.js` (core), and `src/main-autoload.js` (used on built docs pages via `cdn/components/manifest.json` + `src/lib/lazy-guards*.js`). Components registered in `src/web-components/index.js`.
- **CSS cascade contract** (`src/main.css`): `@layer tokens, reset, native-elements, custom-elements, web-components, utils, bundle-theme, bundle-effects, bundle-components;`
- **Repository boundary**:
  - `src/` — Core UI library (npm + CDN, zero runtime dependencies)
  - `site/`, `demos/` — Cook SSG documentation site and interactive demos
  - `functions/`, `db/` — Site/platform Cloudflare Pages Functions + D1 (analytics ingest, `/go/` relays)
  - Companion packages (`vb-design-system`, `vb-project-planning`) live in separate repos under `https://github.com/ProfPowell`
- **Key conventions**:
  - Prefer semantic HTML elements (`<header>`, `<nav>`, `<main>`, `<section>`, `<article>`, `<footer>`) and VB custom elements; use a neutral `<div data-layout="...">` or `<span>` when no HTML landmark applies — **never** misuse landmarks (e.g., `<aside>` for an avatar) just to avoid `<div>`.
  - Classless by default with optional short element-scoped modifier classes on native elements (`button.secondary`, `p.lead`, `nav.pills`); zero utility classes in core.
  - `<browser-window>` + `<code-block>` for doc page demos
  - Ship doc pages alongside new components — never defer
  - Demo files link to `/src/main.css` and `/src/main.js`
- **Quality**: `npm test`, `npm run conformance`, `npm run check:nav`, `npm run test:components`, `npm run lint:js` (`--max-warnings 0`), `npm run typecheck`. CI quality-gate blocks deploy.
- **Doc layouts**: `.html` templates in `site/src/layouts/` (data in `site/data/`)

---

## Working Style

- Prefer platform-native solutions over packages
- Ask before expanding scope
- Small focused commits — use conventional commit format
- Always use non-interactive shell flags (`rm -rf`, `cp -f`, `mv -f`)
- If something is ambiguous, make your best call and note the decision

---

## System Map

| System | Location | Owns |
|--------|----------|------|
| **CLAUDE.md** | Repo root | Project facts, conventions, constraints |
| **AGENTS.md** | Repo root & `.claude/AGENTS.md` | Session protocol, beads workflow, completion checklist |
| **Pickup** | `admin/reference/pickup.md` | Live session status, branch flow, non-obvious repo mechanics |
| **Memory** | `~/.claude/projects/.../memory/` | Learned gotchas, user corrections, session notes |
| **Skills** | `.claude/skills/` | Domain expertise per file type / task |
| **Commands** | `.claude/commands/` | Slash commands for common operations |
| **Hooks** | `.claude/settings.json` | Auto-run validators on file edits |
| **Beads** | `.beads/` | Issue tracking (synced with git) |
| **Reference docs** | `admin/reference/syntax.md`, `admin/INDEX.md` | Element/attribute catalog and the topic map of plans/research/shipped docs |
| **Stable contracts** | `admin/specs/` | Versioned specs (layout vocabulary, component state, form submission, meta-tag contract v1, canonical-document v1) |
| **External handoffs** | `admin/handoffs/` | Onboarding docs for downstream consumers (e.g. vanilla-press) |

Each system has one owner. Do not duplicate across systems.

### Memory ownership (overrides bd guidance below)

The auto-memory directory at `~/.claude/projects/.../memory/` is the canonical persistent-knowledge store for this project. The Beads block below (auto-managed by `bd`) suggests `bd remember` instead — **ignore that line**. Do not write `MEMORY.md` content into beads, and do not call `bd remember` for project knowledge. The `claude-mem` plugin is intentionally uninstalled to avoid a third memory system.

<!-- BEGIN BEADS INTEGRATION v:1 profile:minimal hash:ca08a54f -->
## Beads Issue Tracker

This project uses **bd (beads)** for issue tracking. Run `bd prime` to see full workflow context and commands.

### Quick Reference

```bash
bd ready              # Find available work
bd show <id>          # View issue details
bd update <id> --claim  # Claim work
bd close <id>         # Complete work
```

### Rules

- Use `bd` for ALL task tracking — do NOT use TodoWrite, TaskCreate, or markdown TODO lists
- Run `bd prime` for detailed command reference and session close protocol
- Use `bd remember` for persistent knowledge — do NOT use MEMORY.md files

## Session Completion

**When ending a work session**, you MUST complete ALL steps below. Work is NOT complete until `git push` succeeds.

**MANDATORY WORKFLOW:**

1. **File issues for remaining work** - Create issues for anything that needs follow-up
2. **Run quality gates** (if code changed) - Tests, linters, builds
3. **Update issue status** - Close finished work, update in-progress items
4. **PUSH TO REMOTE** - This is MANDATORY:
   ```bash
   git pull --rebase
   bd dolt push
   git push
   git status  # MUST show "up to date with origin"
   ```
5. **Clean up** - Clear stashes, prune remote branches
6. **Verify** - All changes committed AND pushed
7. **Hand off** - Provide context for next session

**CRITICAL RULES:**
- Work is NOT complete until `git push` succeeds
- NEVER stop before pushing - that leaves work stranded locally
- NEVER say "ready to push when you are" - YOU must push
- If push fails, resolve and retry until it succeeds
<!-- END BEADS INTEGRATION -->
