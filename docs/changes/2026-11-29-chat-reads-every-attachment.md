# Chat reads every file you attach, and looks for the connection

## What was wrong

With several videos and images attached to a model that cannot see pictures, only one video moment was described
and most videos had none. The answer then said the videos were not directly related, even when they were scenes
about the same themes as the question.

## What changed

- Every attached video now gets its share of sampled moments, and videos no longer compete with images for them.
- The model is asked to look for indirect and thematic links, such as a film scene about justice and a real
  incident, and to go through each file when you share several.
- The answer is as detailed as your files deserve. Ask for a short answer or a summary and you get one.

A text-only model now pays a vision helper for up to 12 video moments per message, as well as up to 4 images.
