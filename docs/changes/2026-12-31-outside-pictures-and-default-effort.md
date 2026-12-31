# 2026-12-31 - Outside pictures are not loaded, and the effort menu ticks a level the model has

- **Before:** a picture address in a model's answer became an image element with a Download link to that address. The
  content security policy blocked most loads, which left a tiny empty box whose hidden link still led outside. A share
  page drew an empty dashed box for a picture with no description. On a model without Instant, the untouched effort
  menu showed Instant as ticked, greyed and unavailable.
- **After:** only our own files are drawn and offered for download. Any other picture is a note with its description or
  host, with no request and no link. A share page leaves an undescribed picture out. The untouched menu ticks the lowest
  level the model takes; still nothing is sent until the user picks.
- **Why:** an answer can be steered by a page it read, and an outside address can carry private words.
- **Switch:** none. Web only. One new text, `chat.externalImageNotShown`, in 13 languages.
