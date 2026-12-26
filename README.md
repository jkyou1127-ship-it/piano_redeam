# Neon Piano — 내 MIDI로 즐기는 낙하 노트 리듬게임

기기에 있는 `.mid` 파일을 불러와 감상하고, 연습하고, 리듬게임으로 플레이하는 안드로이드 앱입니다.
React + TypeScript + Vite + Capacitor 8, USB/블루투스 MIDI는 자체 네이티브 플러그인(Android `MidiManager`)으로 처리합니다.

## APK 받기

**GitHub Actions (PC 설정 불필요)** — 푸시할 때마다 자동으로 빌드됩니다.
저장소의 **Actions → Android APK → 최근 실행 → Artifacts → `NeonPiano-apk`** 를 받아 압축을 풀고 휴대폰에서 `NeonPiano.apk`를 설치하세요.
(처음 한 번 "출처를 알 수 없는 앱 설치" 허용이 필요합니다.)

버전 태그를 푸시하면 Releases에 APK가 올라갑니다.

```bash
git tag v1.0.0 && git push origin v1.0.0
```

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
- **USB 건반**은 OTG 케이블로 꽂으면 자동 연결, **블루투스 MIDI**는 첫 화면의 건반 아이콘에서 검색합니다. 스스로 소리가 나는 디지털 피아노라면 `내가 누른 건반 소리`를 끄세요.

지원 파일: 표준 MIDI Format 0/1, 템포·박자 변화, SMPTE 시간, RMID 포장. Format 2는 지원하지 않습니다.

## 구조

```
src/midi/     파서(midi-file + 노트/템포 조립), 내장 데모
src/game/     판정, 재생 세션(시간·루프·대기), 캔버스 렌더러
src/audio/    WebAudio 샘플러
src/input/    MIDI 입력 (네이티브 플러그인 / Web MIDI)
src/storage/  IndexedDB 곡 목록, 설정
android/app/src/main/java/com/neonpiano/app/NativeMidiPlugin.java
```

```bash
npm test
```

## 크레딧

피아노 음원: [Salamander Grand Piano V3](https://archive.org/details/SalamanderGrandPianoV3) © Alexander Holm, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). 모노 변환, 길이 제한, Ogg 변환을 거쳤습니다(`scripts/prepare-samples.sh`).
