# 오늘 운동, 이만큼

몸 상태(수면·피로·기분)와 희망 강도로 오늘의 근력·유산소 루틴을 만드는 모바일 우선 웹앱입니다. Next.js(App Router) + TypeScript로 만들었고 화면 1개(`app/page.tsx`)와 서버 API 1개(`POST /api/routine`)로 구성됩니다.

## 실행
```bash
npm install
cp .env.example .env.local   # ANTHROPIC_API_KEY 입력
npm run dev                  # http://localhost:3000
npm test                     # 규칙·검증 단위 테스트 (Node 22.6+)
npm run build && npm start   # 프로덕션
```

## 환경 변수 (서버 전용)
| 이름 | 필수 | 설명 |
|---|---|---|
| `ANTHROPIC_API_KEY` | ✔ | Claude API 키. 서버에서만 읽음 |
| `ANTHROPIC_MODEL` | | 기본값 `claude-opus-5-5` |
| `FIT_TODAY_MOCK_AI` | | `1`이면 AI 대신 규칙 기반 생성기 사용(키 없이 화면 시연용). 같은 검증을 거침 |

## 구조
- `lib/personal.ts`: 내 운동 기준. 부위별 개인 운동 목록(이름 보존), 확인 필요·비하인드 제외 규칙, 초기값(5세트·15~20회, 레그프레스 70kg), 자세 메모
- `lib/strength.ts`: 선택한 근력 기준 하나에서 이번 요청의 후보 종목을 만듭니다. 프롬프트·검증·시연 생성기가 같은 후보를 씁니다.
- `lib/rules.ts`: 몸 상태 판단과 강도 결정. 화면과 서버가 같은 코드를 쓰고, 서버에서 다시 계산합니다.
- `lib/prompt.ts`: 프롬프트와 JSON 출력 스키마(허용 종목 id·기구 enum)
- `lib/ai.ts`: Claude 호출. 구조화 출력, 서버 측 fallback, 검증 실패 시 오류를 알려 주고 1회 재시도
- `lib/validate.ts`: 응답의 종목·세트·반복·중량 상한, 근력 시간, 유산소 구간·반복·60분 합계, 강도 범위와 컨디션 패턴을 검증
- `lib/storage.ts`: localStorage에 현지 날짜별 루틴·체크·입력을 저장합니다. 내 운동 기준과 직접 입력한 기준은 서로 다른 키에 저장하고, 날짜와 무관하게 재사용합니다.
