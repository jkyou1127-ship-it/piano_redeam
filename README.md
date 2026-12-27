# Neon Piano — 내 MIDI와 악보로 즐기는 낙하 노트 리듬게임

기기에 있는 `.mid` 파일이나 악보 PDF를 불러와 감상하고, 연습하고, 리듬게임으로 플레이하는 안드로이드 앱입니다.
React + TypeScript + Vite + Capacitor 8, USB/블루투스 MIDI는 자체 네이티브 플러그인(Android `MidiManager`)으로 처리합니다.

## APK 받기

**GitHub Actions (PC 설정 불필요)** — 푸시할 때마다 자동으로 빌드됩니다.
저장소의 **Actions → Android APK → 최근 실행 → Artifacts → `NeonPiano-apk`** 를 받아 압축을 풀고 휴대폰에서 `NeonPiano.apk`를 설치하세요.
(처음 한 번 "출처를 알 수 없는 앱 설치" 허용이 필요합니다.)

기본 브랜치에 푸시하면 에뮬레이터 검사까지 통과한 APK가 **Releases에 `build-번호`로 자동 등록**됩니다. 압축 없이 바로 받을 수 있습니다.

### 자동 업데이트

앱을 켜면 위 Releases에서 새 빌드를 찾아 미리 내려받고, 첫 화면에 `설치` 버튼을 띄웁니다. 받은 파일은 SHA-256으로 검증하고, 서명이 다르면 안드로이드가 설치를 거부합니다. 안드로이드 정책상 설치 확인은 매번 한 번 눌러야 하고, 처음에는 "이 출처 허용"도 켜야 합니다. 설정에서 끌 수 있습니다. 저장소를 비공개로 바꾸면 동작하지 않습니다.

**직접 빌드** — Node 22+, JDK 21, Android SDK 36(Android Studio)이 필요합니다.

```bash
npm ci
npm run apk
```

결과물: `android/app/build/outputs/apk/debug/app-debug.apk`

개발 중에는 `npm run dev`로 PC 브라우저에서도 실행됩니다(크롬은 USB MIDI 건반도 인식).

### 서명

- 디버그 APK는 저장소에 든 공용 키(`android/app/debug.keystore`)로 서명됩니다. 어디서 빌드해도 기존 앱 위에 덮어 설치되어 곡 목록이 유지됩니다. 공개된 키이므로 **스토어 배포에는 쓰지 마세요.**
- 정식 배포용은 저장소 Secrets에 `KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD`를 등록하면 `NeonPiano-release-apk`가 추가로 만들어집니다.

## 사용법

처음 실행하면 안드로이드가 "전체 화면 보기" 안내를 한 번 띄웁니다. 확인을 누르면 다시 나오지 않습니다.

| 모드 | 동작 |
|---|---|
| 감상 | 자동 연주. 함께 건반을 눌러도 됩니다 |
| 연습 | 맞는 건반(화음이면 전부)을 누를 때까지 노트와 반주가 멈춥니다 |
| 리듬게임 | PERFECT ±45ms / GREAT ±90ms / GOOD ±140ms / 그 밖은 MISS |

- **점수**: 만점 1,000,000 = 정확도 90만 + 최대 콤보 10만. 가중치는 PERFECT 100%, GREAT 80%, GOOD 50%. 누르는 순간만 판정하고 길게 누르는 시간은 판정하지 않습니다.
- **트랙**: 트랙마다 `연주`(내가 침) / `반주`(자동) / `끔`을 고릅니다. 왼손을 `반주`로 두면 오른손만 칠 수 있습니다. 한 트랙짜리 피아노곡은 C4 기준으로 양손을 나눌 수 있습니다.
- **구간 반복**: 시작할 곳에서 `A-B`, 끝낼 곳에서 `B 지정`, 다시 누르면 해제.
- **오디오 싱크**: 소리가 노트보다 늦게 들리면 +, 빨리 들리면 −.
- **건반 범위**: 휴대폰 터치로는 `내 파트`(기본)나 `자동 추적`이 넓어서 치기 편합니다.
- **USB 건반**은 OTG 케이블로 꽂으면 자동 연결, **블루투스 MIDI**는 첫 화면의 건반 아이콘에서 검색합니다. 
- **기기 피아노 소리**: 피아노가 연결되면 자동으로 꺼지고(반주 포함), 뽑으면 다시 켜집니다. 감상 모드에서는 계속 납니다. 연주 화면의 스피커 버튼으로 바로 바꿀 수 있고, 설정에서 `항상 켬`/`항상 끔`으로 고정할 수 있습니다. 메트로놈은 별개입니다.
- **테마·모션**: 설정에서 불꽃(기본)·네온·은하수·벚꽃·골드·심해를 고릅니다. 색과 배경 무늬, 입자 모양이 함께 바뀌고 녹화에도 그대로 담깁니다. 모션 효과(불꽃 줄기, 타오르는 배경, 음에 맞춰 가시가 솟는 원, 타점 섬광)는 `끔`/`보통`/`화려하게`로 조절하며, 기기가 느리면 양이 자동으로 줄어듭니다.
- **녹화**: 연주 화면의 녹화 버튼(◎)이나 곡 설정의 `녹화하며 시작`으로 노트 화면과 피아노 소리를 영상으로 만들어 갤러리의 `Movies/NeonPiano`에 저장합니다. 일시정지 중에는 녹화도 멈추고, 곡이 끝나면 결과를 3초 보여 준 뒤 저장합니다. 소리는 앱의 피아노 음색으로 담기며(기기 소리를 꺼도 담김) 마이크는 쓰지 않습니다. WebView가 오래되면 MP4 대신 WebM으로 저장됩니다.

### 악보 PDF → 채보

`악보 PDF 불러오기`에서 파일을 고르면 기기 안에서(인터넷 없이) 음표를 읽어 채보로 만듭니다. 그림(JPG/PNG)도 됩니다.

- 잘 읽는 것: 컴퓨터로 조판한 피아노 악보, 깨끗한 스캔본. 정확도: 개발에 쓰지 않은 피아노·합창 악보에서 음높이와 박자가 모두 맞은 비율(F1)이 곡에 따라 85~99%
- 읽는 것: 음표·쉼표·점·보·꼬리, 음자리표와 조·박자 변경, 임시표, 셋잇단·여섯잇단, 붙임줄, 여러 성부, 도돌이표(선택)
- **읽지 못하는 것**: 손글씨 악보, 비스듬한 사진, 타브 악보, 옥타브(8va) 표시, 1번·2번 괄호, 꾸밈음, 빠르기 글자, 셈여림·페달
- 박자가 맞지 않는 마디는 번호로 알려 줍니다. 완벽하지 않으므로 어려운 곡은 MIDI 파일이 더 정확합니다.

지원 파일: 표준 MIDI Format 0/1, 템포·박자 변화, SMPTE 시간, RMID 포장. Format 2는 지원하지 않습니다.

## 구조

```
src/midi/     파서(midi-file + 노트/템포 조립), 내장 데모
src/omr/      악보 인식 (기호 검출 모델 → 오선·박자 해석 → MIDI)
src/game/     판정, 재생 세션(시간·루프·대기), 캔버스 렌더러
src/audio/    WebAudio 샘플러
src/input/    MIDI 입력 (네이티브 플러그인 / Web MIDI)
src/storage/  IndexedDB 곡 목록, 설정
android/app/src/main/java/com/neonpiano/app/NativeMidiPlugin.java, UpdaterPlugin.java
tools/omr/    인식 모델 학습 스크립트
```

```bash
npm test
```

## 크레딧

피아노 음원: [Salamander Grand Piano V3](https://archive.org/details/SalamanderGrandPianoV3) © Alexander Holm, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). 모노 변환, 길이 제한, Ogg 변환을 거쳤습니다(`scripts/prepare-samples.sh`).

악보 인식: [PDF.js](https://github.com/mozilla/pdf.js)(Apache 2.0), [ONNX Runtime Web](https://github.com/microsoft/onnxruntime)(MIT). 모델은 직접 학습했습니다(`tools/omr/`). 학습 자료 생성에 [Verovio](https://www.verovio.org)(LGPL), [music21](https://github.com/cuthbertLab/music21)(BSD), SMuFL 글꼴(SIL OFL)을 썼습니다.
