# 판들

완성한 보드게임 판을 찍으면 움직이는 3D 자연 풍경으로 바꿔 주는 무료 웹앱입니다. 보드게임 하모니즈(Harmonies)의 판에 맞춰 만들었습니다.

팬이 만든 비공식 앱이며 Libellud, Asmodee, 코리아보드게임즈와 관계가 없고 승인이나 후원을 받지 않았습니다.

**여기서 써 보기: https://neohood.github.io/pandeul/**

찍은 사진은 어디로도 전송되지 않습니다. 판독과 그리기는 모두 쓰는 사람의 기기 안에서 합니다.

## 실행

빌드 과정이 없습니다. 이 폴더에서 `python3 -m http.server`를 실행하고 `http://localhost:8000`을 엽니다.

## 새 버전 내기

1. 작업 브랜치에서 고치고 시험합니다.
2. `js/brand.js`의 `version`과 `index.html`의 `?v=` 값을 새 번호로 바꿉니다. 번호가 바뀌어야 사용자의 브라우저가 새 파일을 받습니다.
3. `CHANGELOG.md`에 바뀐 점을 적습니다.
4. main에 합치고 같은 번호의 릴리스를 만듭니다.

## 글꼴

로고는 Black Han Sans(SIL Open Font License 1.1) 글자를 바탕으로 만들었습니다.
