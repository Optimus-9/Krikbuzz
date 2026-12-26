# DESIGN.md — Visual & UI Direction

## Aesthetic Direction
**Modern cricket broadcast**: crisp, high-contrast, information-first telemetry UI modeled after live television scorebugs rather than SaaS marketing pages.

## Color Tokens
| Token | Hex | Usage |
| --- | --- | --- |
| Stadium Green | `#123B29` | Top broadcast bar, section labels, primary action button |
| Electric Lime | `#A3E635` | Broadcast bar bottom rule, live mark, ready status badge, focus rings |
| Canvas | `#F3F5F1` | Page background |
| Ink | `#16231B` | Primary body copy and high-contrast text |

## Layout & Component Rules
- **Mobile-first**: Single-column `max-w-2xl` container with compact horizontal padding (`px-4`).
- **Flat surfaces**: Crisp `1px` borders (`#D4DDD6`) on white panels (`#FFFFFF`).
- **Tabular telemetry**: Use `font-mono` and `tabular-nums` for HTTP codes, timestamps, and endpoint paths.
- **Explicitly disallowed**:
  - Gradients (`linear-gradient`, `radial-gradient`, Tailwind gradient utilities)
  - Marketing hero sections or promotional copy
  - Excessive or decorative card grids
  - Fabricated match scores, team names, or simulated live feeds
