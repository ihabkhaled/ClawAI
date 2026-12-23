"""Teaches the digit reader of the OCR engine (ocr-digit-net.utility.ts) and writes its numbers.

  docker run --rm --gpus all -v <lines>:/lines -v <this folder>:/qa <image with torch> \
    python /qa/train.py teach <seed> /lines/<seed>.txt /lines/113.bin /lines/101.bin /lines/102.bin ...
  python train.py join ocr-digit-weights.constants.ts <seed>.txt <other seed>.txt

Two readers with different seeds: a number they do not agree on is a doubtful one. The first .bin file is
only for checking. The lines come from training-lines.mjs. CPU works too, slower.
"""
import base64
import struct
import sys
import time

import numpy as np
import torch
from torch import nn
from torch.nn import functional as F

HEIGHT, TOKENS = 32, 37
# out channels, kernel height and width, padding above and below, pooling height and width
LAYERS = [(12, 3, 3, 1, 2, 2), (24, 3, 3, 1, 2, 1), (32, 3, 3, 1, 2, 1), (48, 3, 3, 1, 2, 1),
          (64, 2, 3, 0, 1, 1), (64, 1, 5, 0, 1, 1), (TOKENS, 1, 1, 0, 1, 1)]
# After this layer every place is told what the whole line looks like: one print, one kind of digits.
CONTEXT = 4
HEAD = """/**
 * What the two digit readers have learnt, written by scripts/qa/file-studio/ocr-digits/train.py. Its own work:
 * taught with pictures of random numbers in open fonts, no font and no other model is in here.
 */
"""
device = 'cuda' if torch.cuda.is_available() else 'cpu'


def read(name):
    data, at, lines = open(name, 'rb').read(), 0, []
    while at + 3 <= len(data):
        width, count = struct.unpack_from('<HB', data, at)
        at += 3
        tokens = list(data[at:at + count])
        at += count
        pixels = np.frombuffer(data, np.uint8, HEIGHT * width, at).reshape(HEIGHT, width)
        at += HEIGHT * width
        lines.append((pixels, tokens))
    return lines


class Reader(nn.Module):
    def __init__(self):
        super().__init__()
        self.convs, self.norms, size = nn.ModuleList(), nn.ModuleList(), 1
        for out, high, wide, pad, _, _ in LAYERS:
            self.convs.append(nn.Conv2d(size, out, (high, wide), padding=(pad, wide // 2)))
            self.norms.append(nn.BatchNorm2d(out) if out != TOKENS else nn.Identity())
            size = out
        self.context = nn.Linear(LAYERS[CONTEXT][0], LAYERS[CONTEXT][0])

    def forward(self, x, widths):
        for index, (conv, norm) in enumerate(zip(self.convs, self.norms)):
            x = norm(conv(x))
            if index < len(LAYERS) - 1:
                x = F.relu(x)
                _, _, _, _, high, wide = LAYERS[index]
                if high * wide > 1:
                    x = F.max_pool2d(x, (high, wide))
                x = F.dropout2d(x, 0.05, self.training)
            if index == CONTEXT:
                inside = torch.arange(x.shape[3], device=x.device) < widths.to(x.device).view(-1, 1, 1, 1)
                mean = (x * inside).sum((2, 3)) / widths.to(x.device).view(-1, 1)
                x = x + self.context(mean).view(*x.shape[:2], 1, 1)
        return x.squeeze(2).permute(2, 0, 1)


def batches(lines, size, shuffle):
    order = sorted(range(len(lines)), key=lambda i: lines[i][0].shape[1] + (np.random.rand() * 12 if shuffle else 0))
    groups = [order[at:at + size] for at in range(0, len(order), size)]
    if shuffle:
        np.random.shuffle(groups)
    for group in groups:
        wide = max(lines[i][0].shape[1] for i in group)
        wide += wide % 2
        images = np.full((len(group), 1, HEIGHT, wide), 255, np.uint8)
        for row, i in enumerate(group):
            images[row, 0, :, :lines[i][0].shape[1]] = lines[i][0]
        widths = torch.tensor([lines[i][0].shape[1] // 2 for i in group])
        yield torch.from_numpy(images).to(device), widths, [lines[i][1] for i in group]


def shaken(images):
    """Moved, stretched, turned a little, fainter or darker, with specks."""
    count = images.shape[0]
    ink = 1 - images.float() / 255
    rand = lambda low, high: torch.empty(count, device=device).uniform_(low, high)
    aspect = images.shape[3] / HEIGHT
    turn = rand(-0.02, 0.02)
    grid = torch.stack([
        torch.stack([rand(0.92, 1.08), turn / aspect, rand(-2, 2) / images.shape[3]], 1),
        torch.stack([turn * aspect, rand(0.88, 1.14), rand(-0.12, 0.12)], 1)], 1)
    ink = F.grid_sample(ink, F.affine_grid(grid, ink.shape, align_corners=False), align_corners=False)
    ink = ink * rand(0.55, 1.25).view(-1, 1, 1, 1)
    ink = ink + torch.randn_like(ink) * rand(0, 0.07).view(-1, 1, 1, 1)
    return ink.clamp(0, 1)


# Which answers mean the same: a 4 is a 4 in Arabic, Persian and Western digits, and what a mark
# between digits means is decided from the digits around it. A space means nothing.
SAME = np.array([0, *range(1, 11), 5, 6, 7, *range(1, 11), 24, 24, 24, 24, *range(28, TOKENS - 2), 0, TOKENS - 1])


def decoded(logits, widths):
    likely, same = logits.softmax(2), torch.from_numpy(SAME).to(logits.device)
    best = torch.zeros_like(likely).index_add_(2, same, likely).argmax(2).cpu().numpy()
    texts = []
    for row, wide in enumerate(widths.tolist()):
        path = best[:wide, row]
        texts.append([int(t) for i, t in enumerate(path) if t != 0 and (i == 0 or path[i - 1] != t)])
    return texts


def check(model, lines):
    model.eval()
    right = 0
    with torch.no_grad():
        for images, widths, truth in batches(lines, 256, False):
            got = decoded(model(1 - images.float() / 255, widths), widths)
            right += sum(a == [int(SAME[t]) for t in b if SAME[t]] for a, b in zip(got, truth))
    model.train()
    return right / max(1, len(lines))


def exported(model):
    """Every layer: a scale for each output, a bias for each, the weights in steps of that scale."""
    parts = []
    layers = list(zip(model.convs, model.norms))
    layers.insert(CONTEXT + 1, (model.context, None))
    for conv, norm in layers:
        weight, bias = conv.weight.detach().cpu(), conv.bias.detach().cpu()
        if isinstance(norm, nn.BatchNorm2d):
            scale = norm.weight.detach().cpu() / torch.sqrt(norm.running_var.cpu() + norm.eps)
            weight = weight * scale.view(-1, 1, 1, 1)
            bias = (bias - norm.running_mean.cpu()) * scale + norm.bias.detach().cpu()
        step = weight.abs().flatten(1).amax(1).clamp_min(1e-8) / 127
        steps = torch.round(weight / step.view(-1, *[1] * (weight.dim() - 1))).to(torch.int8)
        parts += [step.numpy().astype('<f4').tobytes(), bias.numpy().astype('<f4').tobytes(), steps.numpy().tobytes()]
    return base64.b64encode(b''.join(parts)).decode()


def join(out, *names):
    readers = []
    for name in names:
        text = open(name).read()
        rows = ''.join(f"    '{text[at:at + 92]}',\n" for at in range(0, len(text), 92))
        readers.append(f"  [\n{rows}  ].join(''),\n")
    with open(out, 'w', newline='\n') as file:
        file.write(HEAD + f'export const DIGIT_WEIGHTS = [\n{"".join(readers)}];\n')


def teach(seed, out, held, *names):
    torch.manual_seed(int(seed))
    np.random.seed(int(seed))
    checks, lines = read(held), [line for name in names for line in read(name)]
    # A line too narrow for its tokens cannot be learnt.
    lines = [(p, t) for p, t in lines if p.shape[1] // 2 >= len(t) + sum(a == b for a, b in zip(t, t[1:]))]
    epochs, size = 40, 96
    model = Reader().to(device)
    steps = epochs * (len(lines) // size + 1)
    optimiser = torch.optim.AdamW(model.parameters(), 3e-3, weight_decay=1e-3)
    schedule = torch.optim.lr_scheduler.OneCycleLR(optimiser, 6e-3, total_steps=steps)
    print(f'{len(lines)} lines, {sum(p.numel() for p in model.parameters())} numbers, {device}', flush=True)
    for epoch in range(epochs):
        started, total = time.time(), 0.0
        for images, widths, truth in batches(lines, size, True):
            logits = model(shaken(images), widths).log_softmax(2)
            lengths = torch.tensor([len(t) for t in truth])
            loss = F.ctc_loss(logits, torch.tensor([t for one in truth for t in one], device=device), widths, lengths, zero_infinity=True)
            optimiser.zero_grad()
            loss.backward()
            nn.utils.clip_grad_norm_(model.parameters(), 5)
            optimiser.step()
            schedule.step()
            total += loss.item()
        print(f'{epoch + 1}: loss {total / (len(lines) // size + 1):.4f}, right {check(model, checks):.4%}, {time.time() - started:.0f} s', flush=True)
        with open(out, 'w') as file:
            file.write(exported(model.eval()))
        torch.save(model.state_dict(), out + '.pt')
        model.train()


if __name__ == '__main__':
    {'teach': teach, 'join': join}[sys.argv[1]](*sys.argv[2:])
