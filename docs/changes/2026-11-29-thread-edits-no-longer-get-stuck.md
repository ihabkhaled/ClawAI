# Threads: editing a draft no longer gets stuck "generating"

## What was wrong

After you submitted an edit for review, the result was only saved while your page kept asking for it. If the page
was reloaded, or a phone put the tab to sleep, the finished review was never saved. The draft then looked like it
was still generating, nothing appeared, and every new submit said "Cancel the generation first".

## What changed

- The result is saved by the service whenever you open the Thread, submit an edit or press Publish. Threads that
  are stuck today unstick themselves the next time they are opened.
- After a reload the page shows that your edit is still being reviewed, and follows it to the end.
- If you submit while a review is still running, the message now says exactly that.

## How it was checked

The stuck state was found on production, reproduced in tests and on a local stack, and checked again after the fix.
