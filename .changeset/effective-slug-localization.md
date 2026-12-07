---
"@klnap/payload-slug": patch
---

Treat a slug as localized whenever it or an ancestor group or named tab is localized. Slugs nested in a localized group or tab now use locale-aware slugify rules (for example German `Übung` becomes `uebung`) and locale-scoped draft placeholders when saved, matching schema validation. The publish guard that blocks publishing while another locale still holds a draft placeholder now also works at any nesting depth under a localized ancestor, and still recognizes placeholders written by earlier versions without a locale suffix. The Admin Auto preview follows the same rule, resolves its schema path correctly, and reads nested source values, so previews match persisted slugs.
