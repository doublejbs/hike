# Google Play 등록 정보 (Android)

개발자 계정 magmacorp(조직 계정, ID 5974306579541340830, rkdlqdydthstnrjs@gmail.com) · 앱 ID 4972635280298621354 · 패키지 `app.trailstudio` · 기본 언어 한국어 · 무료.

설명·개인정보처리방침 URL·연령 등급 답은 iOS와 같습니다(`docs/store/ios/Listing.md`).

## 스토어 등록정보

| 항목 | 값 |
|---|---|
| 앱 이름 (30자) | Trail Studio |
| 간단한 설명 (80자) | 산에 가기 전에 코스를 3D 지형 위에서 미리 걸어 보는 등산 계획 앱 |
| 자세한 설명 | iOS "설명"과 같음(첫 문장에 한글 이름 "트레일 스튜디오" 포함, 2026-12-13 변경) |
| 카테고리 | 지도/내비게이션 |
| 전화번호 | +82 31-490-6586 |
| 판매 국가 | 대한민국 |
| 이메일 | hello@magmacorp.kr |
| 웹사이트 | https://trail-studio.vercel.app/about/ |
| 개인정보처리방침 | https://trail-studio.vercel.app/Privacy.html |

## 그래픽

- `icon-512.png` — 앱 아이콘 512×512 (`build/Icon.svg`에서 렌더)
- `feature-graphic.png` — 그래픽 이미지 1024×500
- `01-courses.png`~`04-login.png` — 휴대전화 스크린샷 1476×2624. Play는 9:16만 받아서 iOS 스크린샷(1206×2622) 양옆에 배경색(#0E1116) 여백을 넣음

## 앱 콘텐츠 (데이터 보안)

iOS 개인정보 라벨과 같은 항목. 모두 전송 중 암호화, 사용자가 삭제 요청 가능(설정 → 계정 → 계정 삭제), 광고 없음.

| 데이터 | 목적 | 공유 |
|---|---|---|
| 이름, 이메일 주소, 사용자 ID | 앱 기능, 계정 관리 | 없음 |
| 정밀한 위치 | 앱 기능 | 없음 |
| 기타 사용자 콘텐츠(계획) | 앱 기능 | 없음 |
| 기기 ID, 앱 상호작용 | 분석 | 없음 |

- 앱 액세스: 일부 기능 로그인 필요 → 데모 계정 `appreview@magmacorp.kr`(이메일 로그인)
- 광고: 없음 · 타깃층: 만 18세 이상 · 뉴스 앱 아님 · 정부 앱 아님 · 금융 기능 없음 · 건강 앱 아님

## 서명·빌드

- Play 앱 서명 사용. 업로드 키는 `~/.trailstudio/upload-keystore.jks`, 비밀번호는 `~/.trailstudio/keystore.properties`(레포 밖, 커밋하지 않음). 잃어버리면 Play Console에서 업로드 키 재설정을 요청한다.
- `android/app/build.gradle`이 위 properties가 있으면 release에 서명한다.
- 빌드: `npm run mobile:sync` 후 `cd android && ./gradlew bundleRelease` → `android/app/build/outputs/bundle/release/app-release.aab`. 올릴 때마다 `versionCode`를 올린다.

## 진행 상황

- 2026-12-12 프로덕션 1 (1.0)과 앱 콘텐츠·스토어 등록정보 변경 10개를 검토에 제출. 관리형 게시가 꺼져 있어 승인되면 바로 대한민국에 공개된다.
- 선언: 로그인 세부정보(데모 계정), 콘텐츠 등급(IARC), 타깃층 만 18세 이상, 데이터 보안, 광고 없음, 광고 ID·정부·금융·건강 해당 없음.
- 버전을 올릴 때 업로드한 AAB가 버전에 붙었는지(검토 화면 "새 App Bundle") 확인할 것. 첫 업로드 때 임시저장에서 빠져 "라이브러리에서 추가"로 다시 붙였다.
