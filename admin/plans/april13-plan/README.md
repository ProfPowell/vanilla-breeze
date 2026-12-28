# April 13 Plan — Notifications, /go/ Service Layer & VBStore

> **Superseded for mail (December 2026).** These notes show a component calling `/go/email` with a recipient. That made the endpoint an open relay. A page now posts a contact form to `/go/contact`, which sends to an address in the server's configuration, and `/go/email` is an internal sender that needs a server secret. The current contract is `site/src/pages/docs/extensibility/service-contracts.html`.

This directory contains the spec documents for VB's notification system, service abstraction layer, and unified storage — refactored from two monolithic documents (`go-notifications-plan.md` and the original `GOODURL.md`, now extracted to [ProfPowell/good-url](https://github.com/ProfPowell/good-url)) into focused, cross-referenced specs.

## Document Map

```
go-convention.md          ← Foundation: the /go/ URL namespace
    │
    ├── vb-store.md       ← Foundation: unified client-side storage
    │
    ├── vb-service.md     ← Foundation: service fetch abstraction
    │       │
    ├── service-contracts.md  ← /go/notify, /go/feed, /go/email, /go/newsletter schemas
    │       │
    ├── notification-wc.md    ← Component: banner + panel modes
    │       │
    └── page-watch.md         ← Feature: bookmark + watch for content changes
```

## Dependency Graph

| Document | Depends On |
|----------|-----------|
| `go-convention.md` | Nothing (foundational) |
| `vb-store.md` | Nothing (foundational) |
| `vb-service.md` | go-convention.md |
| `service-contracts.md` | go-convention.md |
| `notification-wc.md` | vb-store.md, vb-service.md, service-contracts.md |
| `page-watch.md` | vb-store.md, notification-wc.md, (optionally) vb-service.md |

## Related Documents (Outside This Directory)

| Document | Relationship |
|----------|-------------|
| [ProfPowell/good-url](https://github.com/ProfPowell/good-url) | Standalone link stewardship system (extracted from `GOODURL.md`). Shares the `/go/` namespace. Digest items flow into `notification-wc` as `stewardship` type via `/go/notify`. |
| `admin/r-n-d/server-side-service-facade.md` | Prior research on first-party proxy pattern. Influenced the /go/ convention. |
| `admin/r-n-d/virtual-scroll.md` | Unrelated. Virtual scrolling research from the same session. |

## Implementation Phases

| Phase | Spec | Deliverable | Effort |
|-------|------|-------------|--------|
| 1 | vb-store.md | VBStore class | Medium |
| 2 | vb-service.md + go-convention.md | VBService class + /go/ docs | Small-Medium |
| 3 | notification-wc.md | Banner mode | Small |
| 4 | notification-wc.md | Panel mode | Medium-Large |
| 5 | page-watch.md | Page watch | Medium |
| 6 | vb-store.md + vb-service.md | Migrate existing components | Medium |
| 7 | service-contracts.md | Endpoint contracts + reference implementations | Medium |

GoodURL phases are independent and tracked in the standalone [ProfPowell/good-url](https://github.com/ProfPowell/good-url) repository.

## Key Decisions

- **URL namespace**: `/go/` with reserved service names + shortlinks (documented, not enforced)
- **Storage**: Unified VBStore class — all components use it, single swap point
- **Service transport**: VBService wraps fetch independently of html-star
- **Service Worker**: No /go/ involvement yet — stays on static assets
- **GoodURL integration**: Digest items are a notification type, not a separate widget
