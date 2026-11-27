# Turborepo 환경 변수 린트 대안

Biome의 `noUndeclaredEnvVars`로 `eslint-plugin-turbo`를 교체할 수 있다. 이 저장소에서 Oxlint와 Oxfmt를 계속 쓴다면, 환경 변수 규칙 하나를 위해 두 번째 린터를 추가하는 비용까지 고려해 현재 플러그인 유지를 권장한다. [Biome 규칙](https://biomejs.dev/linter/rules/no-undeclared-env-vars/javascript/) · [Turborepo 2.7 발표](https://turborepo.dev/blog/turbo-2-7#new-biome-rule-noundeclaredenvvars)

## 대안 비교

| 대안 | 검사 범위와 적용 비용 |
| --- | --- |
| Biome `noUndeclaredEnvVars` | Biome 2.3.10부터 제공하는 내장 규칙이다. `process.env`, `import.meta.env`, `Bun.env`, `Deno.env.get()`의 정적으로 식별 가능한 접근을 `turbo.json(c)` 및 허용 목록과 대조한다. Oxlint를 유지하려면 Biome 실행 단계가 추가된다. [Biome 규칙](https://biomejs.dev/linter/rules/no-undeclared-env-vars/javascript/) |
| Oxlint 내장 규칙 | Oxlint 1.95.0의 내장 목록에서 Turborepo 설정과 대조하는 규칙을 찾지 못했다. `node/no-process-env`는 `process.env` 접근을 제한하며 `turbo.json`의 선언을 읽거나 `import.meta.env`를 검사하는 용도로는 사용할 수 없다. [Oxlint 내장 규칙 목록](https://oxc.rs/docs/guide/usage/linter/rules.html) · [node/no-process-env](https://oxc.rs/docs/guide/usage/linter/rules/node/no-process-env) |
| Oxlint 로컬 JS 플러그인 | 로컬 파일을 `jsPlugins`로 불러와 단일 lint 명령을 유지할 수 있다. 동일한 검사를 원하면 환경 변수 접근 구문, 워크스페이스별 Turbo 설정, 와일드카드와 프레임워크 추론을 직접 검증하고 유지해야 한다. JS 플러그인 API는 조사 시점 기준 alpha다. [Oxlint 플러그인 작성 문서](https://oxc.rs/docs/guide/usage/linter/writing-js-plugins) · [기존 규칙 구현](https://github.com/vercel/turborepo/blob/v2.11.13/packages/eslint-plugin-turbo/lib/rules/no-undeclared-env-vars.ts) |
| Turborepo strict 모드와 dry-run | 기본 strict 모드는 미등록 환경 변수를 태스크에 전달하지 않는다. 코드에 기본값이 있으면 누락 상태에서도 빌드가 성공할 수 있다. `turbo run build --dry=json`은 지정한 태스크의 환경 변수 입력을 보여준다. 새 변수 사용을 소스에서 찾아주는 진단은 별도로 필요하다. [환경 변수와 strict 모드](https://turborepo.dev/docs/crafting-your-repository/using-environment-variables#strict-mode) · [dry-run 출력](https://turborepo.dev/docs/reference/run#--dry----dry-run) |
| `eslint-config-turbo` | 2.11.13의 패키지 메타데이터에서 `eslint-plugin-turbo@2.11.13` 직접 의존을 확인했다. 설정 프리셋을 붙여도 플러그인 의존성은 남는다. [패키지 소스](https://github.com/vercel/turborepo/blob/v2.11.13/packages/eslint-config-turbo/package.json) |

## 이 저장소에서의 차이

- `IFRAME_PATH`는 `build.env`에 명시돼 있다. `VITE_EDITOR_IFRAME_URL`은 Vite 프레임워크 추론으로 캐시 입력에 들어간다. 이 추론은 패키지 단위로 이루어진다. Biome은 `VITE_*`를 자체 기본 허용 목록에 포함하므로 Biome 경고가 없다는 결과만으로 Turbo가 해당 값을 해시에 반영했다고 판단할 수 없다. [저장소 Turbo 설정](../turbo.json) · [Turborepo 프레임워크 추론](https://turborepo.dev/docs/crafting-your-repository/using-environment-variables#framework-inference) · [Biome 기본 허용 목록](https://biomejs.dev/linter/rules/no-undeclared-env-vars/javascript/#default-allowed-variables)
- 현재 `allowList`에는 Vite 내장 `BASE_URL`과 Playwright 변수 두 개가 있다. 교체 시 Biome의 `allowedEnvVars`에 `BASE_URL`, `PLAYWRIGHT_(EDITOR_BASE_PATH|SERVER_MODE)`를 대응시킬 수 있다. Biome의 패턴은 시작과 끝에 암묵적으로 맞춘다. [저장소 Oxlint 설정](../.oxlintrc.json) · [Biome 규칙 옵션](https://biomejs.dev/linter/rules/no-undeclared-env-vars/javascript/#options)
- 구조 분해 문법은 호환성 차이가 있다. 기존 규칙은 `const { KEY } = process.env`의 속성을 검사한다. Biome 2.6.9의 구현은 정적 속성 및 문자열 인덱스 접근에서 변수 이름을 추출하며, 구조 분해 속성 추출은 구현돼 있지 않다. [기존 규칙 구현](https://github.com/vercel/turborepo/blob/v2.11.13/packages/eslint-plugin-turbo/lib/rules/no-undeclared-env-vars.ts) · [Biome 2.6.9 규칙 구현](https://github.com/biomejs/biome/blob/@biomejs/biome@2.6.9/crates/biome_js_analyze/src/lint/suspicious/no_undeclared_env_vars.rs)
- 두 규칙 모두 미등록 `process.env`와 `import.meta.env` 접근을 검출했다. `import.meta.env.RESEARCH_UNDECLARED_VITE`는 Biome에서만 경고했다. 기존 규칙은 Vite의 `VITE_*` 패턴을 시작 위치 제약 없이 정규식으로 변환한다. 이 변환으로 이름 중간이나 끝에 `VITE`가 들어가면 허용될 수 있다. Biome은 변수 이름이 `VITE_`로 시작하는지 확인한다. [기존 규칙의 프레임워크 처리](https://github.com/vercel/turborepo/blob/v2.11.13/packages/eslint-plugin-turbo/lib/rules/no-undeclared-env-vars.ts#L270-L313) · [Biome 2.6.9 규칙 구현](https://github.com/biomejs/biome/blob/@biomejs/biome@2.6.9/crates/biome_js_analyze/src/lint/suspicious/no_undeclared_env_vars.rs)

## 검증

- 현재 `pnpm lint` 실행 1회, 실패 0건. Oxlint 1.95.0과 Turborepo 2.11.13을 확인했다.
- Turborepo `run build --dry=json`에서 editor와 host-test의 `strict` 및 프레임워크 추론 활성화, `IFRAME_PATH` 명시 등록, `VITE_EDITOR_IFRAME_URL` 프레임워크 추론을 확인했다. 실제 빌드와 캐시 적중 검증은 미실행이다.
- 임시 복제본에서 Biome 2.6.9의 해당 규칙만 실행했다. 작업공간 소스 220개 파일에서 규칙 경고 0건이었다.
- 임시 JavaScript 파일의 환경 변수 접근 7건을 비교했다. 기존 플러그인은 Oxlint 1.95.0과 ESLint 9.39.5에서 각각 경고 2건을 냈다. Biome 2.6.9의 내장 규칙은 경고 3건을 냈다. `IFRAME_PATH`, `VITE_EDITOR_IFRAME_URL`, `BASE_URL`, `PLAYWRIGHT_SERVER_MODE`는 세 실행에서 경고가 없었다.
- 별도 구조 분해 검사에서 `export const { RESEARCH_DESTRUCTURED } = process.env;`에 현재 Oxlint와 플러그인의 조합은 경고 1건, Biome은 경고 0건을 냈다.
- `pnpm check-types` 태스크 3/3 통과, 실패 0건, 캐시 재사용 0건. `pnpm format --check` 220개 파일 통과, 실패 0건. 마크다운은 저장소의 포맷 검사 제외 대상이다.
- 로컬 JS 플러그인 구현과 전체 린트 규칙 마이그레이션 검증은 미실행이다.
