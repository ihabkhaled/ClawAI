"""A second, independent opinion on where sentences end: a local punctuation model that reads only
the words (never the audio, never the first model's punctuation).

Model: 1-800-BAD-CODE/punct_cap_seg_47_language (Apache-2.0), ONNX. Download it once into a folder
and run on CPU with onnxruntime, sentencepiece and numpy.

    python truth-punctuation.py <model dir> <words.json> [<words.json> ...]

Each `<id>.words.json` gets a `<id>.punct.json` beside it: for every word, whether this model ends a
sentence after it and which mark it puts there.
"""

import json
import re
import sys

import numpy as np
import onnxruntime as ort
import sentencepiece as spm

# config.yaml of the model: the labels after a token, in order.
POST_LABELS = ["", ".", ",", "?", "？", "，", "。", "、", "・", "।", "؟", "،", ";", "።", "፣", "፧"]
SENTENCE_MARKS = {".", "?", "？", "。", "।", "؟", "።", "፧"}
WINDOW = 126
OVERLAP = 32
STRIP = re.compile(r"[.,;:!?…\"“”()\[\]。？！，、؟،]+")


def label_words(session, tokenizer, words):
    ids, owner = [], []
    for index, word in enumerate(words):
        plain = STRIP.sub("", word).lower() or word.lower()
        pieces = tokenizer.EncodeAsIds(plain)
        ids.extend(pieces)
        owner.extend([index] * len(pieces))
    last_piece = {word: position for position, word in enumerate(owner)}
    posts, segments = [0] * len(ids), [False] * len(ids)
    step = WINDOW - OVERLAP
    start = 0
    while start < len(ids):
        window = ids[start : start + WINDOW]
        feed = np.array([[tokenizer.bos_id(), *window, tokenizer.eos_id()]], dtype=np.int64)
        outputs = dict(zip([o.name for o in session.get_outputs()], session.run(None, {"input_ids": feed})))
        # Each position takes its answer from the window where it has the most context.
        keep_from = 0 if start == 0 else OVERLAP // 2
        keep_to = len(window) if start + WINDOW >= len(ids) else len(window) - OVERLAP // 2
        for offset in range(keep_from, keep_to):
            posts[start + offset] = int(outputs["post_preds"][0][offset + 1])
            segments[start + offset] = bool(outputs["seg_preds"][0][offset + 1])
        if start + WINDOW >= len(ids):
            break
        start += step
    labels = []
    for index in range(len(words)):
        position = last_piece.get(index)
        mark = "" if position is None else POST_LABELS[posts[position]]
        ends = position is not None and (segments[position] or mark in SENTENCE_MARKS)
        labels.append({"end": ends, "mark": mark})
    return labels


def main(model_dir, paths):
    options = ort.SessionOptions()
    options.intra_op_num_threads = 4
    session = ort.InferenceSession(f"{model_dir}/punct_cap_seg_47lang.onnx", options, providers=["CPUExecutionProvider"])
    tokenizer = spm.SentencePieceProcessor(f"{model_dir}/spe_unigram_64k_lowercase_47lang.model")
    for path in paths:
        with open(path, encoding="utf-8") as handle:
            words = [word["w"] for word in json.load(handle)["words"]]
        labels = label_words(session, tokenizer, words)
        out = path.replace(".words.json", ".punct.json")
        with open(out, "w", encoding="utf-8") as handle:
            json.dump({"labels": labels}, handle, ensure_ascii=False)
        print(path, "sentences", sum(label["end"] for label in labels), "words", len(words), flush=True)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2:])
