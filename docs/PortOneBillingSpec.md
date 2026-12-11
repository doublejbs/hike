# 결제 연동 전환: 토스페이먼츠 직접 연동 → 포트원 V2

Trail Studio Plus 구독(스펙 F14)의 카드 자동결제를 토스페이먼츠 직접 연동에서 포트원(PortOne) V2 연동으로 바꾼다.
결제사(PG)는 포트원 콘솔의 채널로 정하므로 코드는 특정 결제사에 묶이지 않는다.

## 1. 범위

**바꾸는 것**

- 웹 결제창: 토스 SDK `requestBillingAuth` → 포트원 브라우저 SDK `requestIssueBillingKey`
- 서버 결제 API 클라이언트: 토스 API → 포트원 REST V2
- 웹훅 검증: 토스 서명 → Standard Webhooks 서명, 이벤트 `BILLING_DELETED` → `BillingKey.Deleted`
- 주문번호 형식(결제사 공통 제한 40자·영숫자에 맞춤)
- 환경 변수·함수 비밀 이름, 빌드 가드, CSP, 설정 문서

**바꾸지 않는 것**

- DB 스키마와 RPC (`supabase/migrations/*`) — 열 이름(`payment_key`, `card_issuer_code` 등)은 그대로 쓴다
- 구독 판정·갱신 결정·재시도·유예 규칙 (`RenewalDecision`, `Entitlement`, `BillingPeriod` 등)
- 구독 화면, 해지·재개 흐름, 데스크탑의 "웹에서 구독" 방식
- 요금(월 4,900원·연 49,000원)
- 공개 문서 `Terms.html`·`Privacy.html`의 결제대행사 표기 (결제사가 정해진 뒤 따로 고친다)

토스 전용 코드는 남기지 않는다(두 결제 경로를 함께 두지 않는다).

## 2. 포트원 V2 사실 관계 (공식 문서·OpenAPI 스키마 기준)

스키마 사본: 작업 중 임시 폴더의 `v2.yml`(https://developers.portone.io/schema/v2.openapi.yml). 아래에 없는 세부는 이 스키마에서 확인한다.

### 2.1 브라우저 SDK

- 스크립트: `https://cdn.portone.io/v2/browser-sdk.js` → 전역 `window.PortOne`
- 호출: `PortOne.requestIssueBillingKey({ storeId, channelKey, billingKeyMethod: 'CARD', issueId, issueName, customer: { customerId, email?, fullName? }, redirectUrl, forceRedirect: true })`
- `forceRedirect: true`면 결과를 항상 `redirectUrl`의 쿼리로 받는다. **확인됨(SDK v1.36.1 스크립트)**: 빌링키 발급 결과의 쿼리는 `billingKey`(성공·실패 모두 붙는다), 실패면 `code`·`message`, 있으면 `pgCode`·`pgMessage`·`billingIssueToken`·`paymentId`. 성공에도 `billingKey`가 붙으므로 파서는 `code`를 먼저 보고, 있으면 실패로 본다.
- 이동 없이 약속이 resolve 되는 환경도 처리한다: 응답에 `code`가 있으면 실패, `billingKey`가 있으면 성공으로 보고 같은 복귀 주소로 직접 이동한다.
- 결제사별 필수 값이 다르다(KG이니시스·웰컴: `email`·`phoneNumber`·`fullName` 필수 등). 지금은 `customerId`·`email`·`fullName`만 넘기고, 결제사가 정해진 뒤 부족한 값은 따로 보완한다.

### 2.2 REST API

- 기준 주소 `https://api.portone.io`, 헤더 `Authorization: PortOne <V2 API Secret>`, `Content-Type: application/json`
- 오류 본문: `{ type: 'UPPER_SNAKE', message, ... }`. `PG_PROVIDER`는 `pgCode`·`pgMessage`를 더 담는다.

| 용도 | 호출 | 성공 응답 | 오류 type |
| --- | --- | --- | --- |
| 빌링키 조회 | `GET /billing-keys/{billingKey}?storeId=` | `{ status: 'ISSUED'｜'DELETED', billingKey, storeId, customer: { id?, email? }, methods?: [{ type: 'BillingKeyPaymentMethodCard', card?: { issuer?, number?, brand?, name? } }], issueId?, issuedAt }` | `BILLING_KEY_NOT_FOUND`(404), `INVALID_REQUEST`, `UNAUTHORIZED`, `FORBIDDEN` |
| 빌링키 결제 | `POST /payments/{paymentId}/billing-key` 본문 `{ storeId, billingKey, orderName, amount: { total }, currency: 'KRW', customer?: { id?, email? } }` | `{ payment: { pgTxId, paidAt } }` | `ALREADY_PAID`(409), `BILLING_KEY_NOT_FOUND`, `BILLING_KEY_ALREADY_DELETED`, `PG_PROVIDER`(502), `INVALID_REQUEST`, `UNAUTHORIZED`, `FORBIDDEN`, `CHANNEL_NOT_FOUND`, `MAX_TRANSACTION_COUNT_REACHED`, `SUM_OF_PARTS_EXCEEDS_TOTAL_AMOUNT` 등 |
| 결제 조회 | `GET /payments/{paymentId}?storeId=` | `{ status: 'READY'｜'PAY_PENDING'｜'VIRTUAL_ACCOUNT_ISSUED'｜'PAID'｜'FAILED'｜'PARTIAL_CANCELLED'｜'CANCELLED', id, transactionId, amount: { total, ... }, paidAt?, receiptUrl?, method?: { type, card?: { issuer?, number? } }, billingKey? }` | `PAYMENT_NOT_FOUND`(404), `INVALID_REQUEST`, `UNAUTHORIZED`, `FORBIDDEN` |
| 빌링키 삭제 | `DELETE /billing-keys/{billingKey}?storeId=&reason=` | `{ deletedAt }` | `BILLING_KEY_NOT_FOUND`·`BILLING_KEY_NOT_ISSUED`(404), `BILLING_KEY_ALREADY_DELETED`(409), `PG_PROVIDER`(502) 등 |

- **확인됨(스키마)**: 결제 응답 `Payment`의 상태 구분값은 `PAY_PENDING`(`PayPendingPayment`)이고, 목록 필터 enum `PaymentStatus`에만 `PENDING`이 있다. 코드는 둘 다 "아직 결과 없음"으로 받는다.
- **확인됨(스키마)**: 결제수단 type 이름은 결제 조회 `PaymentMethodCard`, 빌링키 조회 `BillingKeyPaymentMethodCard`다. `Card.issuer`는 enum이 없는 문자열이다.
- **확인 필요**: 스키마에 `paymentId` 길이·문자 제약이 없다. 3.5의 40자·영숫자 제한은 결제사 공통 제한을 가정한 설계 값이라, 고른 결제사에서 36자 주문번호가 받아들여지는지 테스트 채널에서 확인한다.
- 멱등키 헤더는 문서에 없다. 같은 `paymentId`는 한 번만 성공할 수 있고, 이미 결제된 `paymentId`로 다시 청구하면 `ALREADY_PAID`다.

### 2.3 웹훅

- Standard Webhooks 규격. 헤더 `webhook-id`, `webhook-timestamp`(초 단위 epoch), `webhook-signature`(`v1,<base64>` 를 공백으로 여러 개).
- 서명: `HMAC-SHA256(key, "<webhook-id>.<webhook-timestamp>.<원문 본문>")`의 base64. key는 웹훅 시크릿 `whsec_<base64>`(접두사 없는 `<base64>`도 받는다)에서 접두사가 있으면 떼고 base64 디코드한 바이트.
- 본문(버전 2024-04-25): `{ type, timestamp, data: { storeId, billingKey? , paymentId?, transactionId? } }`
- 쓰는 이벤트: `BillingKey.Deleted`. 나머지(`Transaction.*`, `BillingKey.Issued` 등)와 모르는 type은 200으로 무시한다.
- 재시도: 200이 아니면 최대 5번(지수 백오프). 제한 시간 30초.

## 3. 설계

### 3.1 설정 이름

| 위치 | 이전 | 이후 |
| --- | --- | --- |
| 함수 비밀 | `TOSS_SECRET_KEY` | `PORTONE_API_SECRET` |
| 함수 비밀 | `TOSS_WEBHOOK_SECURITY_KEY` | `PORTONE_WEBHOOK_SECRET` |
| 함수 비밀 | (없음) | `PORTONE_STORE_ID` |
| 함수 비밀 | (없음) | `PORTONE_ALLOW_TEST_CHANNEL` (테스트 단계에서만 `true`) |
| 클라이언트 | `VITE_TOSS_CLIENT_KEY` | `VITE_PORTONE_STORE_ID`, `VITE_PORTONE_CHANNEL_KEY` |

- `BILLING_CRON_SECRET`, `ALLOWED_ORIGINS`는 그대로.
- 형식: Store ID `store-<uuid>`, 채널 키 `channel-key-<uuid>`. 클라이언트 값이 이 형식이 아니면 구독 화면은 "결제가 아직 준비되지 않았습니다"(기존 NOT_CONFIGURED 동작).
- 빌드 가드: `VITE_PORTONE_*` 값이 위 형식이 아닌데 비어 있지도 않으면(예: API Secret을 잘못 넣음) build·dev를 시작하지 않는다. 메시지에 값은 넣지 않는다. 기존 `VITE_TOSS_CLIENT_KEY` 가드는 없앤다.
- 테스트 채널: 서버는 기본적으로 빌링키 조회의 `channels[].type`이 모두 `LIVE`일 때만, 결제 조회의 `channel.type`이 `LIVE`일 때만 받는다(`SelectedChannelType` `LIVE`|`TEST`, type이 없거나 모르는 값이면 LIVE가 아님). 함수 비밀 `PORTONE_ALLOW_TEST_CHANNEL`이 정확히 `true`일 때만 테스트 채널을 받는다 — 테스트 단계 전용이며 실결제 전에 반드시 지운다(테스트 채널 키는 옛 웹 번들에 공개돼 있어, 켜 두면 실제 청구 없는 빌링키로 Plus를 쓸 수 있다).
- 서버: `PORTONE_API_SECRET` 또는 `PORTONE_STORE_ID`가 비면 prepare·confirm은 503 `NOT_CONFIGURED`, renew는 아무것도 하지 않고 503. `PORTONE_WEBHOOK_SECRET`이 비면 웹훅은 항상 401. (기존 규칙과 같은 모양)

### 3.2 구독 시작 흐름

1. `billing-prepare` — 변경 없음(계정의 customerKey를 돌려준다).
2. 웹 어댑터가 `requestIssueBillingKey`를 부른다.
   - `issueId`: `crypto.randomUUID()` 기반의 새 값(하이픈 제거 32자).
   - `issueName`: 요금제 이름(`Trail Studio Plus 월 구독`·`연 구독` — `BillingPricing`의 주문 이름).
   - `customer.customerId`: customerKey.
   - `redirectUrl`: `<origin><pathname>?billing=return&interval=<주기>&customerKey=<customerKey>`. 토스는 customerKey를 스스로 붙였지만 포트원은 붙이지 않으므로 우리가 넣는다.
   - `forceRedirect: true`.
3. 돌아온 주소 해석(`BillingCallback`):
   - `billing=return` + `billingKey` + 유효한 `customerKey`·`interval` → SUCCESS `{ billingKey, customerKey, interval }`
   - `billing=return` + `code` → FAIL `{ code, message }`
   - `billing=return`인데 둘 다 없거나 형식이 틀리면 FAIL `INVALID_CALLBACK`
   - 돌아온 뒤 주소에서 `billing`·`interval`·`billingKey`·`customerKey`·`code`·`message`·`pgCode`·`pgMessage`를 지운다(빌링키가 기록·리퍼러에 남지 않게).
   - 기존 `billing=success|fail`·`authKey` 처리는 없앤다.
4. `billing-confirm` 요청 본문: `{ billingKey, customerKey, interval }`(이전 `authKey` 자리).
5. 서버 confirm:
   - 빌링키 조회로 검증한다: `status === 'ISSUED'`, 응답의 `storeId`가 설정값과 같음, `customer.id === customerKey`, 응답 `billingKey`가 요청 값과 같음, 채널이 모두 `LIVE`(테스트 채널 허용이 꺼져 있을 때 — 3.1). 하나라도 어긋나면 `CUSTOMER_KEY_MISMATCH`(조회 404도 같다 — 남의 빌링키·없는 빌링키를 구분해 알려 주지 않는다).
   - 카드 정보는 `methods`의 카드 항목에서 `issuer`·`number`를 읽는다(없으면 null).
   - 이후 순서(첫 결제 선점 → 청구 → 구독 쓰기)는 기존과 같다.
   - 기존 코드가 "발급 호출의 멱등키"로 하던 일(같은 authKey로 두 번 확정)은, 빌링키 조회가 읽기 전용이므로 필요 없다. 두 탭 동시 확정은 기존 advisory 잠금·선점 RPC가 막는다.
   - 확정이 실패해 구독을 만들지 못하면 방금 검증한 빌링키를 포트원에서 삭제하는 기존 정리 동작이 있으면 그대로 유지한다(없으면 추가하지 않는다).

### 3.3 청구 (`chargeBilling`)

1. `POST /payments/{orderId}/billing-key`.
2. 응답별 처리:
   - 200 → `GET /payments/{orderId}`로 상세를 읽는다.
   - `ALREADY_PAID` → `GET /payments/{orderId}`로 상세를 읽는다(이전 시도가 성공한 것).
   - `PG_PROVIDER` → `GET /payments/{orderId}`로 확인한다. `FAILED`면 확정 실패(카드 거절 — `CARD_REJECTED`), `PAID`면 성공, 그 밖·조회 실패면 결과 불명.
   - `BILLING_KEY_NOT_FOUND`·`BILLING_KEY_ALREADY_DELETED` → 확정 실패(결제 수단 없음 — 기존 코드에서 빌링키가 사라졌을 때 쓰는 분류에 맞춘다).
   - `UNAUTHORIZED`·`FORBIDDEN`·`CHANNEL_NOT_FOUND` → 운영자 설정 오류. confirm은 `NOT_CONFIGURED`, 갱신은 고객 실패로 세지 않고 결제 행만 `FAILED`로 닫은 뒤 다음 청구 시각을 6시간 미룬다(재시도 횟수·상태·빌링키 유지).
   - 오류 type을 알아볼 수 없는 4xx(JSON이 아님·type 없음)·408 → 결과 불명(`UNRECOGNIZED_ERROR`).
   - 그 밖의 4xx → 확정 실패(`PAYMENT_FAILED`).
   - 응답 없음(타임아웃·네트워크), 5xx(502 `PG_PROVIDER` 제외 — 위 규칙), 2xx인데 본문 해석 불가, 상세 조회 실패 → **결과 불명**(기존 `isOutcomeUnknown`과 같은 뜻: 결제 행을 PENDING으로 두고 다음 실행이 조회로 정리).
3. 상세가 `PAID`일 때만 성공이다(200·`ALREADY_PAID`·`PG_PROVIDER` 뒤 조회 모두). 다음은 성공으로 보지 않고 승인된 결제를 담아 운영자 확인(`NEEDS_REVIEW`)으로 넘긴다 — 새 주문번호로 다시 청구하지도 않는다(빌링키 삭제).
   - 결제 `channel.type`이 `LIVE`가 아님(테스트 채널 허용이 꺼져 있을 때) → `TEST_CHANNEL`.
   - 응답에 `billingKey`가 있는데 청구한 빌링키와 다름 → `PAYMENT_BILLING_KEY_MISMATCH`(미리 결제된 paymentId로 `ALREADY_PAID`를 유도하는 경우 등).
   - `amount.total`이 요청 금액과 다름 → `AMOUNT_MISMATCH`.
4. 결제 필드 대응: `paymentKey` ← `transactionId`, `status` ← 정규화한 상태, `approvedAt` ← `paidAt`, `totalAmount` ← `amount.total`, `receiptUrl`, 카드 `issuer`·`number`.
5. 호출 제한 시간은 기존 값(60초)을 유지한다.

### 3.4 결제 조회 (`findPaymentByOrderId`)

- `GET /payments/{orderId}`. 404 `PAYMENT_NOT_FOUND` → 결제 없음(null). 그 밖의 실패는 실패 결과.
- 상태 해석(기존 PENDING 정리 로직이 쓰는 뜻에 맞춘다): `PAID` → 승인됨. `FAILED`·`CANCELLED` → 승인 안 됨. `READY`·`PAY_PENDING`(·`PENDING`)·`VIRTUAL_ACCOUNT_ISSUED` → 아직 결과 없음 — 결제 행을 `PENDING`으로 두고 다시 청구하지 않는다(가장 보수적인 쪽). `PARTIAL_CANCELLED` → 승인됐던 결제(운영자 확인 필요 쪽 — `NEEDS_REVIEW`, 사유 `AMOUNT_MISMATCH`). PENDING 정리에서도 `PAID`·`PARTIAL_CANCELLED`인데 채널이 허용되지 않으면 `NEEDS_REVIEW`(`TEST_CHANNEL`)로 닫는다. 위 목록에 없는 상태 값은 응답 해석 실패(결과 불명)로 본다.

### 3.5 주문번호

- 결제사 공통 제한(40자, 영숫자)에 맞춘다: `rl` + `<사용자 UUID를 base36으로 바꿔 25자로 0 채움>` + `<주기 시작 yyyymmdd(KST)>` + `<시도 번호 1자리>` = 36자, 소문자·숫자만.
- DB 제약(`^[A-Za-z0-9_=-]{6,64}$`)과 선점 RPC의 "앞부분으로 같은 날 주문 수 세기"는 그대로 맞는다. **확인됨**: 선점 RPC(`ridgeline_billing_claim_first_payment`·`ridgeline_billing_claim_renewal_payment`)는 `pg_catalog.starts_with(order_id, p_order_prefix)`로 그날 주문 수를 세고 그 수를 시도 번호로 붙일 뿐, 구분자(`_`)에 기대지 않는다. 앞 35자(`rl` + 25자 + 8자)는 늘 같은 길이라 다른 사용자·다른 날짜의 접두사와 섞이지 않는다. 그래서 이 절을 그대로 적용했다(마이그레이션은 바꾸지 않음).
- 서버·클라이언트에 같은 규칙이 있으면 둘 다 고친다.

### 3.6 웹훅 (`billing-webhook`)

- Standard Webhooks 검증(2.3). 전송 시각이 지금과 5분 넘게 차이 나면 거부. 서명 비교는 상수 시간 비교(`SecretCompare`).
- 시크릿이 비어 있거나 (`whsec_` 접두사를 뗀 뒤) base64 해석이 안 되면 설정 오류로 보고 401.
- 검증 실패 401(기존 동작 유지). 본문이 JSON이 아니거나 `type`이 없으면 200으로 무시.
- `type === 'BillingKey.Deleted'`이고 `data.billingKey`가 문자열이면 기존 "빌링키 삭제" 처리(유효 기간 안이면 CANCELED, 지났으면 EXPIRED, 저장된 빌링키 삭제, PENDING·처리 중이면 500으로 재전송 유도)를 그대로 탄다.
- 우리가 직접 `DELETE /billing-keys`를 부른 경우에도 웹훅이 올 수 있다. 기존 처리가 "모르는 빌링키는 200으로 무시"이므로 문제없다.

### 3.7 카드 표시

- `card_issuer_code` 열에 포트원 `card.issuer` 문자열을 넣는다(길이 제약 200자 안).
- 클라이언트의 카드사 이름 표시는 토스 2자리 코드 표 대신 포트원 발급사 값을 쓴다. **확인됨(스키마)**: `Card.issuer`에는 enum이 없어, 같은 스키마의 카드사 enum `PgPromotionCardCompany`(예: `SHINHAN_CARD` → 신한카드)를 한글 이름 표(`PortOneCardIssuer`)로 쓴다. 표에 없는 값(이전 결제사의 숫자 코드 포함)은 "카드"로 보인다. 실제 응답의 `issuer` 값이 이 enum 이름과 같은지는 테스트 채널에서 확인한다(**확인 필요**) — 다르면 "카드"로 보일 뿐 동작에는 영향이 없다.

### 3.8 CSP

- `script-src`에 `https://cdn.portone.io`를 더하고 토스 SDK 주소를 뺀다.
- SDK가 쓰는 그 밖의 주소(`connect-src`·`frame-src`·`form-action`)는 SDK 스크립트 내용에서 확인해 필요한 것만 더한다.
- **확인됨(SDK v1.36.1 스크립트)**: SDK는 `https://checkout-service.prod.iamport.co`에 준비·상태 요청(fetch)을 보내고 PC iframe 결제창의 src로도 쓴다 → `connect-src`·`frame-src`에 더했다. 결제사 드라이버 스크립트는 `https://cdn.portone.io/drivers`에서 받는다(`script-src`에 이미 포함). 오류 수집(Sentry) 전송 주소는 더하지 않았다. 스크립트 안에 폼 `submit`은 없어 `form-action 'none'`을 유지했다.
- **정정**: `forceRedirect`는 결과를 리다이렉트로 받게 할 뿐이고, 결제창 형태(iframe·팝업·페이지 이동)는 결제사·환경에 따라 SDK가 정한다("결제창은 최상위 이동이다"는 틀린 서술). 결제사 드라이버가 결제사 도메인의 스크립트·iframe을 쓸 수 있으므로, 결제사를 정한 뒤 테스트 채널에서 CSP 위반을 보고 필요한 도메인만 더한다(**확인 필요**).

### 3.9 오류 문구

- `BillingErrorCode` 값과 화면 문구는 그대로 쓴다. 포트원·결제사 원문 메시지는 화면·로그에 쓰지 않는다(기존 원칙).
- 사용자 취소: 포트원은 결제사마다 취소 코드가 다르다. 실패 `code`가 알려진 취소 표지가 아니면 `PAYMENT_FAILED`로 안내한다. 알려진 값이 문서·스키마에 있으면 `USER_CANCELED`로 잇는다.
- **확인 필요(미해결)**: 문서·스키마·SDK 어디에도 취소 전용 코드가 없다. SDK는 창을 닫으면 포트원 서버의 발급 실패 처리에 "사용자가 빌링키 발급을 취소하였습니다" 메시지를 보내고, 돌아오는 `code`는 서버가 정한다. 그래서 `USER_CANCEL_CODES`는 비워 두었고 지금은 취소도 결제 실패로 안내한다. 테스트 채널에서 창을 닫아 복귀 주소의 `code`를 확인한 뒤 `src/shared/billing/BillingCallback.ts`의 `USER_CANCEL_CODES`에 더한다.

## 4. 문서

- `docs/ServerSetup.md` 9절을 포트원 기준으로 다시 쓴다: 콘솔에서 Store ID·채널 키·V2 API Secret·웹훅 시크릿을 찾는 곳, 함수 비밀 설정 명령, 웹훅 주소 등록(`https://<프로젝트 ref>.supabase.co/functions/v1/billing-webhook`, V2 테스트/실연동 탭), 테스트 채널로 확인하는 순서, 실연동 전환 순서. 토스 내용은 지운다.
  - 콘솔 위치: 결제 연동 → 연동 정보 → 식별코드・API Keys → V2 API 탭(Store ID, API Secret — 한 번만 표시), 채널 관리(채널 키), 결제알림(Webhook) 관리(웹훅 주소·시크릿).
- `docs/Spec.md`의 F14 관련 서술 중 토스 고유 내용(SDK, authKey, 웹훅 이름)을 포트원 기준으로 고친다.
- `.env.example`의 변수 이름을 바꾼다. `.env`·`.env.local` 등 실제 환경 파일은 읽거나 고치지 않는다.
- 이 문서(`docs/PortOneBillingSpec.md`)의 **확인 필요** 항목은 구현 중 확인되면 고친다.

## 5. 테스트

- 토스 API 클라이언트 테스트를 포트원 클라이언트 테스트로 바꾼다: 요청 주소·헤더·본문, 3.3의 응답별 분류 전부, 금액 불일치, 결과 불명 판정, 조회의 상태 해석, 삭제.
- 웹훅 서명: 올바른 서명, 틀린 서명, 여러 서명 중 하나 일치, 오래된 시각, 잘못된 시크릿 형식, `BillingKey.Deleted` 처리, 다른 type 무시.
- 콜백 해석: 성공·실패·형식 오류, 주소 정리.
- 웹 어댑터: SDK 인자(`forceRedirect`, `redirectUrl`, `customer.customerId`), 설정 없음, SDK 불러오기 실패, resolve 된 응답(성공·실패) 처리.
- 빌드 가드, CSP, 주문번호 형식.
- 기존 핸들러·갱신·정합성 테스트(`BillingServerHandlers`, `BillingRenewal`, `BillingParity` 등)는 가짜 결제 클라이언트 이름만 바뀌고 뜻은 그대로 통과해야 한다.

## 6. 구현 메모 (설계와 다르거나 설계에 없던 결정)

- 빌링키 조회·결제 조회·빌링키 삭제의 제한 시간은 15초, 결제 호출만 60초다(설계 3.3의 60초는 결제 호출에 적용). confirm 최악 15 + 60 + 15 = 90초로 Edge Function 한도 150초 안, 갱신 한 건 최대 75초.
- 결제 호출이 200이어도 결제 조회가 `PARTIAL_CANCELLED`면 금액 불일치(승인 결제를 담음)로, `FAILED`·`CANCELLED`면 실패 확정으로, 아직 결과 없음이거나 조회 실패면 결과 불명으로 본다.
- 결제 조회의 `null`(결제 없음)은 오류 type이 `PAYMENT_NOT_FOUND`일 때만이다. 다른 404는 실패 결과다.
- 빌링키 삭제가 `BILLING_KEY_ALREADY_DELETED`면 성공으로 본다(이미 지워진 상태가 목표와 같다).
- confirm에서 결제창이 저장된 이전 빌링키와 같은 값을 돌려주면, 실패·예외 정리에서도 그 빌링키를 지우지 않는다.
- confirm의 빌링키 조회가 실패하면(조회 오류·형식 불일치) 결제 행을 실패로 닫고 빌링키는 지우지 않는다(남의 빌링키일 수 있으므로). 결과 불명이면 `UNKNOWN`.
- 웹훅 본문이 JSON이 아니면 400 대신 200으로 무시한다(설계 3.6 — 재전송을 부르지 않게).
- 구독 화면의 카드 표시에 카드사 이름을 더했다("결제 신한카드 끝자리 123*", 모르면 "카드").

## 7. 운영 전환 (코드 밖, 사용자가 진행)

1. 포트원 가입, 테스트 채널 추가, Store ID·채널 키·API Secret·웹훅 시크릿 확보.
2. **함수 배포보다 먼저** 운영 DB의 토스 시절 구독 행 삭제·빌링키 비우기(토스 빌링키는 포트원에서 쓸 수 없어 남기면 갱신 실패가 쌓여 만료된다 — ServerSetup 9.8).
3. 함수 비밀 교체(테스트 단계는 `PORTONE_ALLOW_TEST_CHANNEL=true` 포함), 함수 재배포, 클라이언트 값 설정 후 웹 배포.
4. 테스트 채널로 구독·해지·재개·빌링키 삭제 웹훅 확인.
5. 결제사 계약·심사 뒤 실연동 채널 키와 실연동 웹훅으로 교체하고, **`PORTONE_ALLOW_TEST_CHANNEL`을 지운다**.
