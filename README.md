# 걷고 움직이는 3D 인물

브라우저에서 바로 돌려 보는 전신 3D 인물입니다. 걷고, 뛰고, 앉고, 일상 동작을 하며 시선과 고개가 포인터를 따라옵니다.

**[▶ 열어 보기](https://seung-won-yu.github.io/gnm-portrait-3d/)**

- 일상: 걷기, 뛰기, 앉기, 손 인사, 기지개, 머리 넘기기, 휴대폰 보기, 마시기, 자동
- 표정: 기본, 미소, 놀람, 찡그림, 입 내밀기, 눈 감기
- 고개: 끄덕이기, 가로젓기, 둘러보기, 말하기
- 바닥을 누르면 그리로 걸어가고, 방향키나 WASD로 걷습니다. Shift를 누르면 뜁니다.
- 끌면 돌아가고, 휠이나 두 손가락으로 확대합니다.

## 로컬 실행

빌드 과정이 없습니다. 3D 라이브러리는 jsDelivr에서 받으므로 인터넷이 필요합니다.

```bash
python3 -m http.server 8000
```

## 구성

| 파일 | 내용 |
|---|---|
| `main.js` | 조명, 재질, 동작 섞기, 표정, 조작 |
| `life.js` | 숨, 무게 옮기기, 누르면 반응 |
| `swing.js` | 움직일 때 흔들리는 옷자락 |
| `hair.js` | 머리카락 그리기, 커서에 쓸림 |
| `post.js` | 화면 마무리 효과 |
| `props.js` | 바닥, 그림자, 의자, 휴대폰, 컵 |
| `assets/face.glb.gz` | 얼굴, 표정 10개, 뼈대 54개 |
| `assets/body.glb` | 셔츠, 청바지, 신발, 손 |
| `assets/strands_a.bin.gz`, `assets/strands_b.bin.gz` | 머리카락 가닥 (뒤엣것은 PC에서만, 화면이 열린 뒤 받음) |
| `assets/motion.bin.gz` | 동작 11개 (초당 30장) |
| `assets/cloth.bin.gz` | 동작마다 계산한 셔츠·바지 주름 (화면이 열린 뒤 받음) |
| `assets/weave.webp`, `assets/crinkle.webp`, `assets/pores.webp` | 가까이서 보이는 실 결, 리넨 잔구김, 살결 |

## 출처

- 머리·몸 형태와 표정: [google/GNM](https://github.com/google/GNM) (Apache License 2.0). 형태를 맞추고 표정을 합치고 뼈대를 고쳐 썼습니다. 전문은 [LICENSES/Apache-2.0.txt](LICENSES/Apache-2.0.txt)에 있습니다.
- 렌더링: [three.js](https://threejs.org) (MIT)
- 걷기와 뛰기: 카네기멜론대 동작 자료([CMU Graphics Lab Motion Capture Database](http://mocap.cs.cmu.edu), 07_01·35_17)를 이 인물의 뼈대에 맞게 옮기고 고쳐 썼습니다. The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217.
- 옷, 신발, 소품, 나머지 동작: 직접 제작

인물 모델과 그림의 재사용은 허락하지 않습니다.
