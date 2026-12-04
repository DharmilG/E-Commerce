# sf-101 — auth split layout fix

Status: done (2026-11-30). Vercel screenshot showed the hero image stopping at ~460px with a blank white area below while the form column continued.

Cause: `.sf-auth__split` grid stretches the wrapper, but the inner `.sf-auth__panel` had no height. Added flex passthrough, a bounded `.sf-auth[data-mode="split"]` shell using a new resolver-owned --auth-page-width (1120px default, 800–1440 clamp), centered form column at --auth-form-width, and a 320px mobile panel min-height. Applies to signin/signup/forgot.

Verified: 252 files / 1696 tests, tsc clean, build green; browser at 1536px (panel 554px = split 555px, card 400px) and 390px (stacked, panel 320px).
