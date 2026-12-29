# Design system

Clean, modern, mobile first. Tokens live in `src/app/globals.css`, components in `src/components/ui.tsx`.
Light and dark mode both come from the tokens; never hard code colors in pages.

## Color

- **Royal purple** (`primary`, `accent`, `accent-soft`): actions, identity, selected states.
- **Old gold** (`gold`, `gold-soft`, `gold-ink`): highlights only. The crest, the rushee hero, "live now" moments,
  things that need attention. If gold is everywhere it means nothing.
- **Hero** (`hero` to `hero-2` gradient): the purple band on login, the rushee portal and the featured event card.
- Status colors are separate from brand: `success`, `warning`, `danger`, `info`, each with a `-soft` background.
- Neutrals: `background`, `surface`, `surface-2`, `border`, `border-strong`, `foreground`, `muted`, `subtle`.

## Two densities

| | Rushee screens | Member screens |
|---|---|---|
| Header | `Header` (optionally `hero`) | `MemberHeader` with bottom tab bar on phones |
| Width | `Page size="narrow"` | `Page size="wide"` or `"full"` |
| Headlines | `font-display` serif, large | Geist semibold, compact |
| Layout | Roomy `Card`s, one idea each | `List` rows split by hairlines, `Stat` tiles |
| Tone | Welcoming, plain | Fast, dense, numbers in `tabular` |

Rushees judge the chapter by their screens. Give them space, real photos and clear next steps.
Actives use theirs on phones at events with bad signal. Every tap and byte counts.

## Components

`Page`, `Section`, `Card`, `List`, `Button` / `ButtonLink` (primary, secondary, ghost, danger, gold),
`Input`, `Select`, `Textarea`, `Switch`, `Field`, `Badge` (tones, `dot`, `pulse`), `Stat`, `Meter`,
`Avatar` (photo with initials fallback), `EmptyState`, `Skeleton` / `Loading`, `Crest`, `ErrorText`, `SuccessText`.

Status labels and tones live in `src/lib/status.ts`. Use them, so "Registered" looks the same everywhere.

## Rules

- Touch targets at least 44px (`size="md"` buttons, inputs are 48px).
- Photos: `Avatar`, `PhotoTile` or a sized `img` with `loading="lazy"`. Lists load the small copy (`signSmallPhotos`). Upload paths resize on the device first.
- Copy is short and plain. No em dashes. Buttons say what they do ("Register for rush", "Save event").
- Destructive admin actions use tap twice to confirm, not browser dialogs.
- Every async section has a skeleton fallback inside `Suspense`.
