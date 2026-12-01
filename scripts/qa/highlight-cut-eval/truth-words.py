"""Word times and punctuation from a local, free speech model: the evaluator's ground truth.

The product never uses these. Run it in the speaches CPU image (faster-whisper is in it), with the
audio and this folder mounted read-only; see evaluate.mjs and fixtures/manifest.json.

    python truth-words.py <model> <out dir> <cpu threads> <wav> [<wav> ...]
"""

import json
import os
import sys

from faster_whisper import WhisperModel

PUNCTUATED_PROMPT = "Hello, and welcome. What do you think? Well, I think so. Okay, let's start."


def main(model_name, out_dir, threads, paths):
    model = WhisperModel(
        model_name,
        device="cpu",
        compute_type="int8",
        cpu_threads=threads,
        download_root=os.environ.get("MODEL_DIR", "/models"),
    )
    for path in paths:
        video = os.path.splitext(os.path.basename(path))[0]
        out = os.path.join(out_dir, f"{video}.{model_name}.json")
        if os.path.exists(out):
            continue
        # Both settings matter. Without the text before, the model stops punctuating free speech
        # (17 sentence marks in 3,281 words on one video); without the voice filter it stretches
        # words back into the silence before them.
        segments, _info = model.transcribe(
            path,
            language="en",
            word_timestamps=True,
            beam_size=5,
            condition_on_previous_text=True,
            initial_prompt=PUNCTUATED_PROMPT,
            vad_filter=True,
            vad_parameters={"min_silence_duration_ms": 300},
        )
        words = [
            {"w": word.word.strip(), "s": round(word.start, 3), "e": round(word.end, 3)}
            for segment in segments
            for word in segment.words
        ]
        with open(out, "w", encoding="utf-8") as handle:
            json.dump({"model": model_name, "words": words}, handle, ensure_ascii=False)
        print(video, "done", len(words), flush=True)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], int(sys.argv[3]), sys.argv[4:])
