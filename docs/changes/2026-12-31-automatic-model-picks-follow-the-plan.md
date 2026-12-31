# 2026-12-31 - Picture and file models follow the plan, also when ClawAI picks them

- **Before:** `POST /images/:id/retry-alternate` ran any model named in the request. Automatic picture routes, image
  fallbacks and automatic file writers were not checked against the plan's models at all.
- **After:** all of them pass the check the chat send uses: hidden models, allow-lists and cost classes. A refused
  model answers `MODEL_NOT_ALLOWED_FOR_PLAN`, or the next allowed model takes its place. Administrators pass. When the
  plan or a needed price class cannot be read, the model is refused.
- **To know:** a cost-class plan can have a file written only by a `FILE_WRITER` model in one of its classes. If the admin's
  list has none, that plan gets no AI-written files until one is added.
- **Also closed:** the picture tool a chat model calls used its default models unchecked when the catalog or plan lookup
  failed; each one now has to pass the plan check, and none is used when the plan cannot be read. A plain
  `POST /images/:id/retry` checks the job's model again, not only the feature.
- **Review finding, fixed:** a plan row that switched a model off as `GEMINI` did not stop it being asked for as
  `IMAGE_GEMINI`, in image-service and at the chat gate. Now a no under any name wins.
- **Verified, no change needed:** HEIC, AVIF, TIFF and BMP uploads lose their location data when they become a JPEG.
- The price rule stays switched off. How plan credit and bought credit are counted did not change.

No migration. image-service now reads the shared `ROUTING_SERVICE_URL` (it has a default). Decision:
[ADR-350](../13-adr/adr-350-a-plan-shows-the-models-its-credit-can-afford.md).
