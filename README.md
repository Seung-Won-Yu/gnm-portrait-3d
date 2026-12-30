# 움직이는 3D 인물

브라우저에서 바로 돌려 보는 3D 상반신입니다. 눈을 깜빡이고 숨을 쉬며, 시선과 고개가 포인터를 따라옵니다.

**[▶ 열어 보기](https://seung-won-yu.github.io/gnm-portrait-3d/)**

- 표정: 기본, 미소, 놀람, 찡그림, 입 내밀기, 눈 감기
- 움직임: 끄덕이기, 가로젓기, 둘러보기, 말하기, 자동
- 끌면 돌아가고, 휠이나 두 손가락으로 확대합니다.

## 로컬 실행

빌드 과정이 없습니다. 3D 라이브러리는 jsDelivr에서 받으므로 인터넷이 필요합니다.

```bash
python3 -m http.server 8000
```

## 구성

| 파일 | 내용 |
|---|---|
| `main.js` | 조명, 재질, 표정과 움직임 |
| `assets/face.glb.gz` | 얼굴과 표정 10개 |
| `assets/body.glb` | 셔츠와 기본 머리카락 |
| `assets/hair_more.glb` | PC에서만 더 받는 머리카락 |

## 출처

- 머리 형태와 표정: [google/GNM](https://github.com/google/GNM) (Apache License 2.0). 형태를 맞추고 표정을 합치고 뼈대를 더해 고쳐 썼습니다. 전문은 [LICENSES/Apache-2.0.txt](LICENSES/Apache-2.0.txt)에 있습니다.
- 렌더링: [three.js](https://threejs.org) (MIT)

인물 모델과 그림의 재사용은 허락하지 않습니다.
