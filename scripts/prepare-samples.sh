#!/usr/bin/env bash
# Salamander Grand Piano V3 (CC BY 3.0, Alexander Holm) 샘플을 앱용으로 가공한다.
# - 앞쪽 무음 제거(터치 지연 최소화), 모노 다운믹스 + 길이 제한(메모리 절약), Ogg Vorbis 변환
# 사용법: scripts/prepare-samples.sh <mp3 폴더> <접미사(v8 등)> <출력 접두사(m|f)>
set -euo pipefail
src=$1; suffix=$2; layer=$3; out="$(dirname "$0")/../public/samples"
midi=21
names=(A0 C1 'D#1' 'F#1' A1 C2 'D#2' 'F#2' A2 C3 'D#3' 'F#3' A3 C4 'D#4' 'F#4' A4 C5 'D#5' 'F#5' A5 C6 'D#6' 'F#6' A6 C7 'D#7' 'F#7' A7 C8)
for name in "${names[@]}"; do
  # 저음일수록 길게: A0 10초 → C8 3초
  len=$(awk "BEGIN{printf \"%.2f\", 10-($midi-21)*7/87}")
  fade=$(awk "BEGIN{printf \"%.2f\", $len*0.35}")
  st=$(awk "BEGIN{printf \"%.2f\", $len-$len*0.35}")
  ffmpeg -nostdin -loglevel error -y -i "$src/$name$suffix.mp3" \
    -af "silenceremove=start_periods=1:start_threshold=-46dB:start_silence=0.001,aformat=channel_layouts=mono,atrim=0:$len,afade=t=out:st=$st:d=$fade" \
    -map_metadata -1 -ar 44100 -c:a libvorbis -q:a 3 "$out/$layer$midi.ogg"
  midi=$((midi+3))
done
