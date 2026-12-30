# Muse_2B — Hybrid 2B 온디바이스 웹앱

Parallel Hybrid LM(2.03B)을 브라우저에서 온디바이스로 실행하는 Chat/Work 웹앱입니다.

- **앱 주소**: https://expertdunggu-sketch.github.io/Muse_2B/
- iPhone Safari에서 열고 공유 → **홈 화면에 추가**하면 앱처럼 쓸 수 있습니다 (Safari 26+).
- GGUF 모델 파일(`parallel_ssd` Q8_0)은 앱에서 직접 선택합니다. 파일은 업로드되지 않습니다.
- iPhone에서는 메모리 한계 때문에 로드 시 4-bit로 변환해 실행하고, 데스크톱에서는 INT8 그대로 실행합니다.
- 추론 강도: 끔 / low / medium / high (+ budget forcing)

<!-- pages build trigger -->
