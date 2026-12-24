# Image Generation Product Specification

## Overview

ClawAI supports AI image generation through four providers: Google Gemini Nano Banana 2.1 (`gemini-nano-banana-2.1`, the default), OpenAI `gpt-image-2.6-flare`, xAI `grok-imagine-image`, and local Stable Diffusion via ComfyUI. A chat model can also call the `generate_image` tool to make an image mid-answer ([ADR-213](../13-adr/adr-213-chat-models-make-media-through-tools.md)). Users can generate images from text prompts within chat threads, generate variations from reference images, and manage their generation history.

---

## Supported Providers

| Provider        | Model                    | Quality               | Cost | Privacy |
| --------------- | ------------------------ | --------------------- | ---- | ------- |
| OpenAI          | gpt-image-2.6-flare      | High (photorealistic) | Paid | Cloud   |
| xAI             | grok-imagine-image       | High                  | Paid | Cloud   |
| Google          | Nano Banana 2.1 (Gemini) | High (versatile)      | Paid | Cloud   |
| Local (ComfyUI) | SDXL-Turbo, FLUX, SD 3.5 | Medium                | Free | Local   |

---

## User Experience

### Text-to-Image Generation

1. User types a prompt in chat: "Generate an image of a futuristic city skyline at sunset"
2. AUTO routing detects image intent (90+ keyword patterns)
3. Routes to the default image provider (Gemini Nano Banana 2.1)
4. "Generating image..." indicator appears
5. Generated image appears in the message thread
6. Metadata shows: provider, model, dimensions, generation time

### Reference Image Generation

1. User uploads a reference image via file attachment
2. User types: "Generate a variation of this image in watercolor style"
3. System detects reference-based image generation intent
4. Reference image is sent along with the text prompt to the image provider
5. Generated variation appears in the thread

Several pictures, size and quality (2026-12-24):

- The user can attach more than one picture. Gemini takes up to 14; OpenAI and Grok edit one picture; ComfyUI cannot use a reference. A request with more pictures than the chosen provider or the admin setting `media.image.referenceMax` allows is refused with a clear message, and AUTO moves to a provider that fits.
- The chat model can ask for a `size` (square, portrait, landscape) and a `quality` (`standard` or `low` for a quick, cheaper draft). The size is limited by the admin setting `media.image.maxSide` and by what the provider draws (OpenAI three shapes, Grok at most 1024 on the longest side).
- Grok edits work for one picture and no mask; there is no 2K Grok picture because no 2K price exists.
- Prices come from the routing seed; the 20% platform margin is added by billing, once. A model with no price row is refused.
- The admin switches `media.enabled` and `media.image.enabled` turn pictures off for every path (create, edit, retry, fallback); the request is refused before any credit is held, and chat shows a translated notice. Too many pictures also shows a translated notice that names the maximum.

### Retry and Alternate

- **Retry**: Regenerate with the same prompt and provider
- **Try Alternate**: Use a different image model (e.g., switch from Gemini to OpenAI)

---

## Image Intent Detection

The routing engine uses 90+ keywords to detect image generation requests:

### Direct Creation Phrases

`generate an image`, `create a picture`, `draw me`, `make an image`, `design a logo`, `sketch`, `illustration of`, `paint me`, `photo of`, `render an image`, `visualize`, `depict`

### Reference-Based Phrases

`generate similar`, `similar to this`, `like this image`, `recreate this`, `reproduce this`, `variation of this`, `based on this image`, `inspired by this`, `generate from this`, `create similar`

### Scene/Location Prompts

`fantasy map`, `travel poster`, `floor plan`, `book cover`, `album cover`, `movie poster`, `game character`, `profile picture`, `social media post`, `app icon`

### Single-Word Strong Indicators

`render`, `photo`, `portrait`, `illustration`, `poster`, `sticker`, `logo`, `banner`, `mascot`

---

## Architecture

```mermaid
flowchart LR
    A[Chat Service] -->|message.routed| B[Routing Decision]
    B -->|IMAGE_GEMINI| C[Image Service]
    B -->|IMAGE_OPENAI| C
    B -->|IMAGE_LOCAL| C
    C --> D{Provider Adapter}
    D -->|Gemini| E[Google API]
    D -->|OpenAI| F[OpenAI API]
    D -->|Local| G[ComfyUI / SD]
    E --> H[Generated Image]
    F --> H
    G --> H
    H --> I[Store + Return to Chat]
```

### Image Service Components

- **Controller**: Receives generation requests, returns results
- **Service**: Orchestrates generation, manages history
- **Adapters** (4 plus an edit adapter): Provider-specific API adapters
  - `gemini-image.adapter.ts` - Google Gemini image generation
  - `openai-image.adapter.ts` - OpenAI gpt-image-2.6 generation
  - `xai-image.adapter.ts` - xAI grok-imagine-image generation
  - `stable-diffusion.adapter.ts` - Local ComfyUI/SD generation
- **Repository**: Image job and result persistence

### Data Model

```
ImageJob:
  id:           UUID
  userId:       UUID
  prompt:       String
  provider:     String
  model:        String
  status:       PENDING | IN_PROGRESS | COMPLETED | FAILED
  imageUrl:     String?
  dimensions:   String?
  error:        String?
  referenceId:  UUID?     (attached reference image)
  createdAt:    DateTime
  updatedAt:    DateTime
```

---

## Events

| Event             | Publisher     | Consumers     | Payload                                |
| ----------------- | ------------- | ------------- | -------------------------------------- |
| `image.generated` | image-service | audit-service | jobId, userId, provider, model, prompt |
| `image.failed`    | image-service | audit-service | jobId, userId, provider, error         |

---

## Error Handling

| Error                      | Cause                                 | User Experience                             |
| -------------------------- | ------------------------------------- | ------------------------------------------- |
| Provider timeout           | Cloud API slow/down                   | Retry offered, alternate provider suggested |
| UNSUPPORTED_IMAGE_PROVIDER | Selected provider lacks image support | Error message, suggest switching provider   |
| Content policy violation   | Provider rejects prompt               | Error message explaining content policy     |
| Local SD unavailable       | ComfyUI not running                   | Fallback to cloud provider or error message |

---

## Configuration

| Environment Variable   | Default                     | Description                              |
| ---------------------- | --------------------------- | ---------------------------------------- |
| `STABLE_DIFFUSION_URL` | --                          | URL for local Stable Diffusion / ComfyUI |
| `IMAGE_SERVICE_URL`    | `http://image-service:4012` | Internal service URL                     |
| `IMAGE_PORT`           | `4012`                      | Image service port                       |
| `COMFYUI_BASE_URL`     | --                          | ComfyUI API endpoint                     |
| `COMFYUI_PORT`         | --                          | ComfyUI port                             |
