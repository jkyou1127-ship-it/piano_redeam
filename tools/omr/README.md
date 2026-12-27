# 악보 인식 모델 학습 도구

`public/omr/model.onnx`를 만든 스크립트입니다. 앱 빌드에는 필요 없습니다.

- 입력: 오선 간격 12px로 맞춘 잉크 농도 `[1,1,H,W]` (H·W는 16의 배수)
- 출력: 2px 격자 로짓 — 기호 38종(`src/omr/classes.json`) + 보·기둥·이음줄 영역
- 학습 자료: `gen.py`가 무작위로 만든 악보와 music21 수록곡을 Verovio로 그린 435쪽. 음악 글꼴은 `@vexflow-fonts/*`(SIL OFL)

```bash
pip install torch onnx onnxruntime onnxscript music21 fonttools pillow && npm i verovio @resvg/resvg-js   # + @vexflow-fonts/*
python fonts.py && python corpus.py && node render.mjs   # 인자는 각 파일 참고
python train.py 2400 && python export.py
```
