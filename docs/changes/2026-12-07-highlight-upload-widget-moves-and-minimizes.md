# Change - The floating Highlight upload can be moved and minimized

## Files

- `apps/claw-frontend/src/components/highlights/*`
- `apps/claw-frontend/src/components/highlights/__tests__/*`
- `apps/claw-frontend/src/hooks/common/use-floating-panel.ts`
- `apps/claw-frontend/src/constants/floating-panel.constants.ts`
- `apps/claw-frontend/src/types/floating-panel.types.ts`
- `apps/claw-frontend/src/types/highlight-upload.types.ts`
- `apps/claw-frontend/src/types/highlight-i18n.types.ts`
- `apps/claw-frontend/src/utilities/floating-panel.utility.ts`
- `apps/claw-frontend/src/utilities/__tests__/floating-panel.utility.test.ts`
- `apps/claw-frontend/src/lib/i18n/locales/highlights/*`
- `wiki/*`

## Before

The widget was fixed under the top bar and covered the page there. It could not be moved or made smaller.

## Change

Drag by the body or a four-arrow button (also arrow keys), and a Minimize button that turns it into a small round
percent button, itself draggable. Place and size are remembered in the browser and kept inside the screen. The layer went
from `z-40` to `z-50`, so the mobile bottom navigation no longer paints over a widget dragged down there.

## Now

The user decides where the upload sits and how much of the screen it takes.

## Why

The owner's phone screenshot: the fixed place was in the way.
