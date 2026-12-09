#!/usr/bin/env python3
"""Make a Scottish voice clip for every Copper Hills hole with a flyover.

The flyover picture stays in the mp4. Spoken yardage is
voice-<nine>-<hole>-<tee>.m4a so the app can play the selected tee.
Blue-tee narration is muxed into flyover-<nine>-<hole>.mp4 (same as WestWynd).

Alba is the en_GB Piper voice (CC BY 4.0). Point PIPER_ALBA_MODEL at
en_GB-alba-medium.onnx.
"""

import json
import os
import subprocess
import wave
from pathlib import Path

from piper import PiperVoice
from piper.config import SynthesisConfig

ROOT = Path(__file__).resolve().parents[1]
MAP = ROOT / "apps" / "copper-hills-course"
MODEL = Path(os.environ.get("PIPER_ALBA_MODEL", "/tmp/piper/en_GB-alba-medium.onnx"))
ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split()
TENS = "twenty thirty forty fifty sixty seventy eighty ninety".split()
NINE_SPEECH = {"hill": "Hill", "marsh": "Marsh", "jungle": "Jungle"}


def words(number):
    if number < 20:
        return ONES[number]
    if number < 100:
        tens, rest = divmod(number, 10)
        return TENS[tens - 2] if rest == 0 else f"{TENS[tens - 2]}-{ONES[rest]}"
    hundreds, rest = divmod(number, 100)
    if rest == 0:
        return f"{ONES[hundreds]} hundred"
    return f"{ONES[hundreds]} hundred and {words(rest)}"


def spoken_line(nine, hole, par, tee, yards):
    yards_words = words(yards)
    yards_words = yards_words[:1].upper() + yards_words[1:]
    nine_name = NINE_SPEECH.get(nine, nine)
    return (
        f"Copper Hills {nine_name} {words(hole)}. Par {words(par)}. "
        f"{tee} tees. {yards_words} yards."
    )


def encode(wav_path, m4a_path):
    subprocess.run(
        [
            "ffmpeg", "-y", "-i", str(wav_path),
            "-af", "adelay=250|250,loudnorm=I=-16:TP=-1.5:LRA=7",
            "-c:a", "aac", "-b:a", "64k", "-movflags", "+faststart",
            str(m4a_path),
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )


def mux_blue_voice(nine, number):
    video = MAP / f"flyover-{nine}-{number}.mp4"
    voice = MAP / f"voice-{nine}-{number}-blue.m4a"
    if not video.exists() or not voice.exists():
        return
    temporary = video.with_suffix(".mux.mp4")
    subprocess.run(
        [
            "ffmpeg", "-y",
            "-i", str(video),
            "-i", str(voice),
            "-c:v", "copy",
            "-c:a", "aac",
            "-b:a", "64k",
            "-shortest",
            "-movflags", "+faststart",
            str(temporary),
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    temporary.replace(video)


def main():
    voice = PiperVoice.load(MODEL)
    config = SynthesisConfig(length_scale=0.9)
    card = json.loads((MAP / "card.json").read_text())
    tees = card["tees"]
    work = Path("/tmp/copper-hills-voice")
    work.mkdir(exist_ok=True)
    for nine, course in (card.get("courses") or {}).items():
        holes = course.get("holes") or []
        for hole in holes:
            number = hole["hole"]
            video = MAP / f"flyover-{nine}-{number}.mp4"
            if not video.exists():
                print(f"skip {nine} {number}: no flyover mp4")
                continue
            for tee in tees:
                yards = hole["yards"][tee["id"]]
                line = spoken_line(
                    nine,
                    number,
                    hole["par"],
                    tee.get("speech") or tee["name"],
                    yards,
                )
                wav_path = work / f"{nine}-{number}-{tee['id']}.wav"
                with wave.open(str(wav_path), "wb") as wav:
                    voice.synthesize_wav(line, wav, syn_config=config)
                m4a = MAP / f"voice-{nine}-{number}-{tee['id']}.m4a"
                encode(wav_path, m4a)
                print(f"{nine} {number} {tee['id']}: {line}")
            mux_blue_voice(nine, number)


if __name__ == "__main__":
    main()
