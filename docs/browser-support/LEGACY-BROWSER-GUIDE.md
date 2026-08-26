# 레거시 브라우저 기술 선택 지침

이 문서는 새 `iframe-*` 프로젝트가 낮은 버전의 브라우저를 지원할 때 사용할 기술 선택 기준과 한계를 정의한다. 특정 도구의 사용법을 설명하지 않는다. 어떤 문제를 어느 계층에서 해결할지, 선택한 해결책이 무엇을 보장하지 못하는지를 판단하는 것이 목적이다.

`iframe-image-editor`의 구체적인 Chrome 75 대응 결과와 현재 의존성 감사는 [`BROWSER-SUPPORT.md`](./BROWSER-SUPPORT.md)에 기록한다. 새 iframe도 이 문서의 절차를 따르되, 자신의 소스와 의존성을 기준으로 별도 호환성 계약을 작성해야 한다.

도구별 역할과 한계를 더 자세히 확인하려면 [`references/babel.md`](./references/babel.md), [`references/esbuild.md`](./references/esbuild.md), [`references/css.md`](./references/css.md)를 참고한다. 이 자료들은 판단 배경을 설명하며, 프로젝트의 규범적 계약은 이 문서와 각 프로젝트의 `BROWSER-SUPPORT.md`다.

## 1. 기본 원칙

iframe 프로젝트군의 기준 호환성 목표는 **Chrome 75**다. 다만 모든 iframe이 반드시 Chrome 75를 지원해야 한다는 뜻은 아니다. 기능이나 의존성 제약 때문에 필요한 경우 프로젝트별 최소 버전을 Chrome 80, Chrome 85 등으로 높일 수 있다.

최소 버전을 높이는 결정은 구현 중 우연히 생긴 결과가 아니라 제품 계약이다. 해당 프로젝트의 `BROWSER-SUPPORT.md`에 최소한 다음 내용을 기록한다.

- 최소 브라우저와 버전
- 기준 버전보다 높아진 직접적인 원인
- 낮은 버전을 지원하기 위해 검토한 대안
- 지원 대상에서 제외되는 실행 환경과 영향
- 실제 최소 버전 브라우저에서 수행할 검증

기술은 최신인지 오래됐는지가 아니라 **최종 산출물이 목표 브라우저에서 실행되는지**로 선택한다. 최신 build-time 도구가 Chrome 75용 코드를 만들 수도 있고, 과거 버전의 라이브러리가 Chrome 75에 없는 API를 호출할 수도 있다.

## 2. 하나의 설정으로 해결되지 않는다

낮은 브라우저 버전 지원은 다음 네 관점을 각각 검토해야 한다.

| 관점 | 대표 문제 | 주된 해결 수단 |
| --- | --- | --- |
| JavaScript 문법 | optional chaining처럼 브라우저가 파싱하지 못하는 문법 | esbuild 또는 Babel을 이용한 build-time 변환 |
| ECMAScript 및 Web API | `Promise.allSettled()`, `ResizeObserver`처럼 런타임에 없는 기능 | polyfill, adapter/fallback, 기능 제외 |
| CSS | `@layer`, `color-mix()`처럼 브라우저가 이해하지 못하는 CSS | 호환 가능한 CSS 선택, 제한적인 PostCSS 변환, 대체 스타일링 기술 |
| 의존성 | 앱 소스에는 없지만 dependency dist가 사용하는 최신 문법과 API | dist 감사, 선택적 polyfill, 버전 변경 또는 의존성 교체 |

build target은 중요한 출발점이지만 지원 완료를 의미하지 않는다. 일반적으로 문법 변환은 런타임 API를 만들지 않으며, prefix 추가는 지원되지 않는 CSS 기능 전체를 구현하지 않는다.

## 3. 프로젝트별 최소 버전 결정

새 iframe은 구현 전에 최소 브라우저를 먼저 선언한다. 별도 근거가 없다면 Chrome 75를 사용한다.

최소 버전을 높일 수 있는 합리적인 이유는 다음과 같다.

- 제품에 필수인 브라우저 기능에 현실적인 fallback이 없는 경우
- 핵심 의존성의 공식 지원 범위가 더 높고, 하향 대응 비용이 의존성 교체 비용보다 큰 경우
- 하향 변환이나 polyfill이 성능, 번들 크기 또는 동작 의미를 받아들일 수 없을 정도로 변경하는 경우
- 실제 운영 환경이 더 높은 최소 버전을 보장하며 그 조건이 제품 계약으로 관리되는 경우

다음 이유만으로는 최소 버전을 높이지 않는다.

- 최신 문법을 쓰고 싶다.
- build가 성공했다.
- 개발자가 사용하는 최신 Chrome에서 동작했다.
- 설정 방법을 아직 조사하지 않았다.

Chrome 80이나 85를 선택해도 같은 절차를 반복한다. 목표 버전 숫자만 바뀔 뿐 문법, 런타임 API, CSS, 의존성을 분리해 판단하는 원칙은 바뀌지 않는다.

## 4. JavaScript 문법: esbuild와 Babel

### 4.1 기본 선택은 esbuild

일반적인 iframe에서는 Vite가 사용하는 esbuild와 명시적인 browser target을 기본으로 선택한다. optional chaining, nullish coalescing 등 목표 브라우저가 파싱하지 못하는 문법을 하향 변환하는 용도에 적합하고, 별도의 변환 계층을 추가하지 않아 설정과 디버깅 경로가 단순하다.

esbuild의 `target`은 JavaScript와 CSS의 지원되지 않는 **문법**을 변환한다. 변환할 수 없는 문법을 만나면 경고나 오류를 낼 수 있다. 그러나 새로운 API를 자동으로 polyfill하는 것은 esbuild의 범위 밖이다. 자세한 동작은 [esbuild target 문서](https://esbuild.github.io/api/#target)를 기준으로 확인한다.

### 4.2 Babel을 선택하는 조건

Babel은 다음 조건이 실제로 확인될 때 추가한다.

- esbuild가 목표 버전으로 변환하지 못하는 문법이 있다.
- React compiler 등 특정 Babel plugin이 필요하다.
- target별 변환을 더 세밀하게 제어해야 한다.
- 사용하는 framework나 기존 build pipeline이 Babel을 계약으로 요구한다.

“레거시 브라우저는 무조건 Babel”을 기준으로 삼지 않는다. Babel을 추가하면 plugin 조합, 변환 순서, source map, build 시간과 디버깅 경로를 함께 관리해야 한다. 해결할 문제가 명확하지 않다면 이 복잡도는 이점이 아니다.

| 선택 | 적합한 경우 | 한계 |
| --- | --- | --- |
| esbuild | 일반적인 최신 문법을 빠르고 단순하게 목표 버전에 맞출 때 | 자동 polyfill을 제공하지 않으며 일부 변환은 지원하지 않을 수 있음 |
| Babel | 특정 plugin이나 esbuild보다 세밀한 변환 정책이 필요할 때 | 설정과 유지보수 비용이 증가하며 런타임 API는 여전히 별도 문제 |

Babel도 syntax transform과 polyfill을 구분해야 한다. `@babel/preset-env`와 `core-js` 연동 방식은 Babel major version에 따라 달라질 수 있으므로 고정된 예제를 장기 규칙으로 복사하지 않는다. 현재 프로젝트의 Babel 버전에 맞는 [공식 preset-env 문서](https://babeljs.io/docs/babel-preset-env/)를 확인한다.

Babel 7에서 널리 사용된 `@babel/preset-env`의 `useBuiltIns`와 `corejs` 설정은 Babel 8에서 제거됐다. Babel 8은 `babel-plugin-polyfill-corejs3` 같은 별도 polyfill plugin을 사용한다. Babel을 선택할 때 과거 설정 예제를 그대로 복사하지 말고 [현재 major version의 migration 문서](https://babeljs.io/docs/v8-migration)를 확인한다.

esbuild와 Babel은 모두 TypeScript 문법을 JavaScript로 변환할 수 있지만 TypeScript type checking을 수행하지 않는다. TypeScript 프로젝트는 `tsc --noEmit` 같은 별도 typecheck gate를 유지한다.

### 4.3 판정 기준

1. production entry 전체에 동일한 target이 적용되는지 확인한다.
2. 앱 소스뿐 아니라 bundle에 들어오는 dependency도 변환 대상인지 확인한다.
3. production build 결과에 목표 브라우저가 파싱하지 못하는 문법이 남는지 검사한다.
4. 문법 검사 결과를 런타임 API 지원 증거로 사용하지 않는다.

### 4.4 bundle과 external 경계

esbuild가 dependency 문법까지 변환할 수 있는지는 해당 코드가 실제 build graph에 포함되는지에 달려 있다.

- bundle에 포함된 dependency: esbuild가 읽은 JavaScript 문법은 target에 맞춰 변환할 수 있다.
- external로 남긴 dependency: 해당 package의 코드는 현재 build에서 변환되지 않는다.
- 두 경우 모두 dependency가 호출하는 ECMAScript API와 Web API는 자동으로 보강되지 않는다.

따라서 `bundle: true`도 dependency 호환성 전체를 보장하지 않으며, external package는 자신의 browser 지원 계약과 배포된 dist를 별도로 확인해야 한다.

## 5. ECMAScript 표준 함수와 Web API

새로운 런타임 기능은 모두 같은 방법으로 해결할 수 없다.

### 5.1 core-js로 대응할 수 있는 것

`core-js`는 `Promise.allSettled()`, `Object.fromEntries()`, 일부 Array/String 메서드처럼 ECMAScript 표준 built-in을 보강하는 데 적합하다. 필요한 module만 production entry에서 먼저 import하는 방식을 우선한다.

전체 `core-js`를 무조건 import하면 이미 존재하는 전역과 prototype까지 넓게 변경하고 번들 크기를 증가시킬 수 있다. 반대로 앱 소스의 사용량만 보고 polyfill을 자동 주입하면 dependency가 내부에서 직접 호출하는 API를 놓칠 수 있다. production bundle에 포함되는 dependency dist까지 확인해야 한다.

### 5.2 core-js로 해결되지 않는 것

`ResizeObserver`, Canvas, Clipboard, `HTMLImageElement.decode()`, `AbortSignal.timeout()` 같은 Web API는 ECMAScript built-in과 성격이 다르다. `core-js`를 추가했다고 이 기능들이 생긴다고 가정하지 않는다.

Web API는 다음 순서로 판단한다.

1. 목표 브라우저가 실제로 지원하는지 확인한다.
2. feature detection으로 안전하게 구분할 수 있는지 확인한다.
3. 작은 adapter나 fallback으로 핵심 의미를 보존할 수 있는지 검토한다.
4. 검증된 polyfill이 있다면 크기, 전역 변경, 유지보수 상태를 평가한다.
5. 의미 있는 fallback이 없으면 기능을 제외하거나 최소 브라우저를 높인다.

`typeof SomeApi !== "undefined"` 같은 가드는 분기 중 예외를 막을 뿐, 대체 동작의 품질을 보장하지 않는다. fallback은 별도 테스트 대상이다.

### 5.3 polyfill의 한계

- 모든 브라우저 기능을 JavaScript로 재현할 수 있는 것은 아니다.
- browser engine의 layout, rendering, security 정책에 의존하는 기능은 완전한 polyfill이 어렵다.
- 전역 객체나 prototype을 변경하는 polyfill은 앱과 의존성 전체에 영향을 준다.
- polyfill이 존재해도 native 구현과 성능, timing, 오류 동작이 다를 수 있다.
- polyfill unit test는 실제 Chrome 75 실행을 대신하지 않는다.

## 6. CSS 기술 선택

CSS는 source file 확장자나 framework 이름이 아니라 브라우저에 전달되는 최종 CSS를 기준으로 판정한다.

### 6.1 CSS 문제의 세 종류

CSS 호환성 문제는 먼저 다음 세 종류로 나눈다. 종류를 구분하지 않으면 Autoprefixer나 PostCSS가 browser engine에 없는 기능까지 만들어줄 수 있다고 오해하기 쉽다.

| 종류 | 예 | 대응 |
| --- | --- | --- |
| build 시 풀어쓸 수 있는 문법 | nesting | Dart Sass 또는 검증된 PostCSS 변환 |
| 같은 기능에 prefix가 필요한 경우 | `user-select` | Browserslist를 사용하는 Autoprefixer |
| browser engine에 기능 자체가 없는 경우 | container query, `:has()` | 기존 CSS로 대체, progressive enhancement, 기능 제외 또는 최소 버전 상향 |

JavaScript 문법은 비교적 명확한 이전 문법으로 변환되는 경우가 많다. CSS layout, cascade와 selector 기능은 단순 문법이 아니라 browser engine 동작이므로 동일한 의미의 하향 변환이 불가능할 수 있다. CSS에서는 Chrome 75가 지원하는 기능으로 먼저 설계하고 build 도구는 보조적으로 사용한다.

### 6.2 Tailwind CSS v4를 사용하지 않는 이유

Tailwind CSS v4는 Chrome 75 지원 프로젝트에서 사용하지 않는다. 공식 지원 기준 자체가 Chrome 111 이상이며, 단순히 CSS build target을 낮추는 것만으로 해결할 수 없는 현대 CSS 기능을 framework 핵심 구조에서 사용한다. Tailwind 공식 문서도 더 오래된 브라우저가 필요하면 v3.4를 유지하라고 안내한다.

대표적인 원인은 다음과 같다.

| Tailwind CSS v4의 기반 기능 | Chrome 지원 시작 | Chrome 75에서의 문제 |
| --- | ---: | --- |
| 실제 cascade layer인 [`@layer`](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/%40layer) | 99 | cascade layer 자체를 해석하지 못함 |
| custom property 등록을 위한 [`@property`](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/%40property) | 85 | 등록된 type, 초기값, 상속 규칙을 적용하지 못함 |
| opacity modifier 등에 사용하는 [`color-mix()`](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Values/color_value/color-mix) | 111 | 브라우저가 색상 값을 계산하지 못함 |

Tailwind v4가 사용하는 현대 CSS는 [Tailwind v4 설계 설명](https://tailwindcss.com/blog/tailwindcss-v4-alpha)과 [공식 호환성 문서](https://tailwindcss.com/docs/compatibility)를 기준으로 확인한다. 특정 utility 하나를 피하면 해결되는 부가 기능이 아니라 framework의 기본 설계와 생성 결과에 포함되는 기능이 있다는 점이 중요하다.

Tailwind v4를 Chrome 75용으로 사용하려면 cascade layer 제거, custom property 등록, 색상 계산 등의 의미를 별도 build pipeline에서 다시 구현해야 한다. 일부 문법을 변환하더라도 selector 우선순위와 색상 의미가 동일하다는 보장이 어렵다. 이 프로젝트군에서는 그런 전용 호환 계층을 유지하는 대신 다른 스타일링 방식을 선택한다.

### 6.3 Tailwind CSS v3.4

Tailwind 사용 경험이 필요한 경우 v3.4를 후보로 검토한다. v4의 공식 upgrade guide도 오래된 브라우저 지원이 필요하면 v3.4를 유지하도록 안내한다.

그러나 “Tailwind v3.4 사용” 자체가 Chrome 75 지원 증거는 아니다. 프로젝트가 사용한 utility와 plugin이 어떤 최종 CSS를 만드는지 확인해야 한다. 예를 들어 다음 기능은 Chrome 75보다 늦게 추가됐다.

- flex layout의 `gap`: Chrome 84
- `aspect-ratio`: Chrome 88
- `:focus-visible`: Chrome 86
- container query: Chrome 105

해당 utility를 사용하지 않거나, 동등한 fallback을 제공하거나, 기능 요구를 조정해야 한다. Tailwind plugin도 production dependency로 보고 별도 감사한다.

Tailwind v3.4를 사용할 수 있다는 사실과 새 프로젝트의 기본 선택으로 적합하다는 판단은 다르다. 장기간 Chrome 75를 지원해야 하는 새 iframe을 과거 major에 고정하면 최신 문서와의 차이, plugin 생태계 변화와 향후 유지보수 부담이 생긴다. Tailwind utility가 주는 이점이 이 비용보다 분명한 경우에만 선택한다. 그렇지 않다면 현재도 유지되는 Dart Sass를 이용해 최종 CSS를 직접 통제하는 편이 더 예측 가능하다.

### 6.4 CSS Modules

CSS Modules는 component 단위의 class 이름 충돌을 줄이고 스타일 소유권을 명확히 하는 방법이다. 특별한 CSS framework의 browser baseline에 종속되지 않으므로 작은 iframe의 기본 선택으로 적합하다.

CSS Modules는 CSS 호환성 변환기가 아니다. module 안에서 `@layer`, `color-mix()`, `:has()` 등을 작성하면 class 이름은 변환돼도 해당 CSS 기능은 그대로 남을 수 있다. 작성한 CSS와 후속 PostCSS pipeline을 별도로 검증한다.

### 6.5 Dart Sass와 SCSS

Dart Sass 최신 안정 버전은 Chrome 75 프로젝트에서도 사용할 수 있다. Dart Sass는 build 환경에서 SCSS를 CSS로 컴파일하며 browser bundle에 Sass runtime을 포함하지 않기 때문이다. 최신 버전 사용 가능 여부는 Chrome 75가 아니라 프로젝트의 Node.js와 bundler 지원 범위로 판단한다.

Dart Sass는 다음과 같은 작성 기능을 build 시 처리한다.

- Sass 변수, 함수와 mixin
- partial과 module 구성
- Sass nesting
- 반복과 build-time 계산

용어와 package는 다음처럼 구분한다.

- Sass: 언어와 프로젝트
- SCSS: 중괄호와 세미콜론을 사용하는 Sass 문법
- Dart Sass: Sass의 현행 공식 compiler이며 npm package 이름은 `sass`
- Node Sass: [deprecated된 LibSass](https://sass-lang.com/blog/libsass-is-deprecated/) 기반 구현이며 새 프로젝트에서 선택하지 않음

Sass variable과 CSS custom property도 역할이 다르다. `$primary` 같은 Sass variable은 build 시 실제 값으로 치환되지만 `--primary`와 `var(--primary)`는 browser runtime의 cascade에 남는다. Chrome 75가 CSS custom property를 지원하더라도 둘을 같은 종류의 기능으로 보지 않는다.

그러나 Dart Sass는 범용적인 구형 브라우저 변환기가 아니다. 미래 CSS와의 호환성을 위해 표준 CSS at-rule을 폭넓게 받아들이며, Chrome 75가 지원하지 않는 `@layer` 같은 규칙도 결과에 남길 수 있다. SCSS compile 성공을 browser 지원 증거로 사용하지 않는다.

새 프로젝트에서는 다음 원칙을 적용한다.

- 현재 build 환경이 지원하는 최신 안정 Dart Sass를 우선한다.
- deprecated 기능을 새 코드에 도입하지 않는다.
- deprecated된 Sass `@import` 대신 `@use`와 `@forward`를 우선한다.
- Sass 이후에 생성된 최종 CSS를 target 기준으로 검사한다.

구형 Dart Sass를 사용한다고 Chrome 75 호환성이 높아지는 것은 아니다. 최신 도구가 더 새로운 CSS를 작성할 수 있게 하더라도, 배포 가능한 CSS의 범위는 여전히 프로젝트가 통제한다. Sass의 현재 module 및 `@import` 정책은 [공식 문서](https://sass-lang.com/documentation/at-rules/import/)를 따른다.

### 6.6 Autoprefixer

Autoprefixer 최신 안정 버전도 Chrome 75 프로젝트에서 사용할 수 있다. Autoprefixer는 build 시 실행되며 Browserslist와 browser support data를 이용해 필요한 vendor prefix를 추가하고 오래된 prefix를 정리한다.

프로젝트의 최소 browser target은 다른 도구와 공유할 수 있도록 Browserslist에 명시한다.

```json
{
  "browserslist": ["Chrome >= 75"]
}
```

프로젝트가 Chrome 80을 최소 버전으로 선택했다면 위 값도 `Chrome >= 80`으로 바꾼다. 날짜나 점유율에 따라 결과가 바뀌는 `defaults`, `last 2 versions` 같은 상대 조건만으로 제품 계약을 표현하지 않는다.

Autoprefixer는 주로 prefix를 관리한다. 다음 문제를 일반적으로 해결하지 않는다.

- `@layer`를 Chrome 75용 cascade 규칙으로 재설계
- `color-mix()`를 항상 정적인 이전 색상 문법으로 계산
- 지원되지 않는 selector나 layout engine 동작을 polyfill
- JavaScript runtime API 보강

따라서 Autoprefixer 적용 여부와 Chrome 75 지원 여부를 동일시하지 않는다. 설정과 지원 범위는 [Autoprefixer 공식 문서](https://github.com/postcss/autoprefixer)를 따른다.

### 6.7 PostCSS와 postcss-preset-env

일부 최신 CSS를 target browser에 맞게 변환해야 한다면 `postcss-preset-env`나 필요한 개별 PostCSS plugin을 검토할 수 있다. `postcss-preset-env`는 Browserslist target을 바탕으로 여러 CSS 변환을 구성하며 Autoprefixer도 포함한다.

일반적인 처리 흐름은 다음과 같다. Autoprefixer는 `postcss-preset-env`에 포함된 것을 사용하거나 standalone으로 한 번만 적용한다.

```text
SCSS
  → Dart Sass
  → postcss-preset-env
    또는 필요한 개별 PostCSS plugin + Autoprefixer
  → minify
  → 최종 CSS
```

`postcss-preset-env`의 내장 Autoprefixer를 사용한다면 standalone Autoprefixer를 중복 실행하지 않는다. 실제 plugin 순서는 bundler integration과 선택한 plugin의 공식 지침을 확인한다.

PostCSS 변환도 만능 해결책은 아니다.

- 모든 현대 CSS 기능을 같은 의미로 변환할 수 있는 것은 아니다.
- 일부 기능은 별도 client-side polyfill이 필요하다.
- cascade, selector matching, layout처럼 browser engine 동작에 의존하는 기능은 완전한 변환이 어렵다.
- 많은 변환을 한꺼번에 활성화하면 산출물 크기와 디버깅 복잡도가 증가한다.
- 변환 결과의 시각적 동일성은 실제 Chrome 75에서 확인해야 한다.

처음부터 최신 CSS를 제한 없이 작성한 뒤 PostCSS가 모두 해결할 것이라고 가정하지 않는다. Chrome 75가 직접 지원하는 CSS를 우선 사용하고, 특정 최신 기능의 이점이 분명할 때만 검증 가능한 변환을 추가한다. 기능별 설정은 [postcss-preset-env 공식 저장소](https://github.com/csstools/postcss-plugins/tree/main/plugin-packs/postcss-preset-env)를 기준으로 한다.

### 6.8 progressive enhancement

핵심 기능과 기본 표현이 Chrome 75에서 동작한다면 최신 CSS를 선택적인 향상으로 추가할 수 있다.

```css
.card {
  background: #336699;
}

@supports (color: color-mix(in srgb, red, blue)) {
  .card {
    background: color-mix(in srgb, #336699 80%, white);
  }
}
```

Chrome 75에는 기본 스타일을 제공하고 지원하는 browser에서만 향상된 표현을 적용하는 방식이다. 다음 조건을 모두 만족할 때 사용한다.

- 지원되지 않는 선언을 제거해도 핵심 기능과 정보가 유지된다.
- `@supports` 조건이 실제로 사용할 기능을 정확히 검사한다.
- 기본 스타일과 향상된 스타일을 각각 테스트한다.
- 최신 기능이 필수 동작이라면 progressive enhancement로 숨기지 않고 fallback 또는 최소 버전 상향을 선택한다.

### 6.9 CSS 선택 요약

| 선택 | 최신 버전 사용 | Chrome 75에서의 역할 | 해결하지 못하는 것 |
| --- | --- | --- | --- |
| Tailwind CSS v4 | 사용하지 않음 | 공식 최소 기준이 Chrome 111 | 핵심 현대 CSS 의존성을 단순 target 설정으로 제거하기 어려움 |
| Tailwind CSS v3.4 | 3.4 계열을 신중하게 검토 | Tailwind가 반드시 필요할 때 v4 대신 선택 | 최종 CSS 호환성과 과거 major 고정에 따른 장기 유지보수 |
| CSS Modules | 가능 | class scope와 component 소유권 관리 | CSS 문법과 기능의 하향 변환 |
| Dart Sass | 가능 | SCSS를 build 시 CSS로 컴파일 | 최신 표준 CSS 전체의 하향 변환 |
| Autoprefixer | 가능 | target에 필요한 vendor prefix 관리 | 미지원 CSS 기능의 일반적인 polyfill |
| postcss-preset-env | 가능 | 선택한 최신 CSS 기능의 제한적 변환 | 모든 기능과 동작 의미의 보존 |
| 일반 CSS | 가능 | 의존성과 변환 계층 최소화 | 개발자가 호환 가능한 CSS를 직접 선택해야 함 |

장기간 Chrome 75를 지원하는 새 iframe에서는 **SCSS + Dart Sass + Autoprefixer** 또는 CSS Modules 기반의 단순한 조합을 우선 검토한다. Tailwind가 제품 개발에 실질적인 이점을 줄 때만 v3.4를 선택하고, 사용하는 utility 범위를 실제 target에서 검증한다.

## 7. 의존성 선택과 감사

앱 소스가 Chrome 75에 맞아도 production bundle에 포함된 의존성이 최신 문법이나 API를 사용하면 실행에 실패할 수 있다. package의 README나 `engines`는 Node.js 조건일 수 있으며 browser 지원을 뜻하지 않는다.

새 의존성을 추가하거나 version을 올릴 때 다음을 확인한다.

1. 공식 browser support 정책이 있는가.
2. 실제로 bundle되는 entry와 dist가 무엇인가.
3. dist 문법이 앱의 build target으로 변환되는가.
4. dist가 목표 브라우저에 없는 ECMAScript API나 Web API를 직접 호출하는가.
5. 해당 호출이 실제 앱 경로에서 실행되는가.
6. 필요한 polyfill이나 fallback이 dependency 실행보다 먼저 준비되는가.
7. 대응 비용이 크다면 이전 version 유지나 다른 dependency가 더 단순한가.

### 7.1 dependency 대응 선택 순서

의존성에서 호환성 문제가 발견되면 다음 순서로 판단한다.

1. 앱 전체에 의미가 맞는 선택적 polyfill 또는 작은 adapter
2. dependency의 공식 설정이나 legacy build 사용
3. 호환되는 version 유지 또는 하향
4. 더 작은 dependency로 교체하거나 직접 필요한 기능만 구현
5. 해당 기능 제외
6. 근거를 기록하고 프로젝트 최소 browser 상향

`node_modules`를 직접 수정하는 patch는 마지막 수단이다. upgrade 때마다 patch 적용 여부와 upstream 변경을 다시 검증해야 하기 때문이다.

### 7.2 정적 검색의 한계

dependency dist에서 금지 API 이름을 검색하는 것은 유용하지만 완전한 증명이 아니다.

- 동적 property 접근은 문자열 검색에서 누락될 수 있다.
- minify 결과는 API 이름이나 호출 형태를 알아보기 어렵게 만들 수 있다.
- 코드가 존재해도 실제 실행 경로에 들어오지 않을 수 있다.
- API 이름이 없다는 사실은 다른 browser bug가 없다는 뜻이 아니다.

정적 감사 결과와 실제 최소 browser smoke를 함께 유지한다.

## 8. 권장 기술 조합

### 8.1 기본 조합

특별한 요구가 없는 작은 iframe에는 다음 조합을 우선한다.

- Vite와 esbuild target
- CSS Modules 또는 일반 CSS
- 필요한 경우 최신 Dart Sass
- 명시적인 Browserslist와 Autoprefixer
- 확인된 ECMAScript API만 선택적으로 `core-js` 보강
- Web API별 작은 adapter/fallback

이 조합은 호환성을 자동 보장해서가 아니라 책임 경계와 최종 산출물을 추적하기 쉽기 때문에 우선한다.

### 8.2 Tailwind가 필요한 조합

- Tailwind CSS v3.4
- 명시적인 Browserslist
- Autoprefixer
- 실제 사용 utility와 plugin의 최종 CSS 감사
- 최소 browser 실제 화면 smoke

Tailwind CSS v4를 build plugin으로 강제 변환해 사용하는 방식은 기본 대안에 포함하지 않는다.

### 8.3 Babel이 필요한 조합

- esbuild로 해결되지 않는 요구를 먼저 기록
- Babel target을 프로젝트 최소 browser와 일치
- polyfill 정책은 syntax transform과 별도로 정의
- 이중 변환의 순서와 dependency 포함 범위를 확인

Babel을 추가한 뒤 esbuild target을 제거하거나 서로 다른 target을 사용하면 개발 build와 production build의 결과가 달라질 수 있다. 하나의 browser 계약을 공유하도록 설정한다.

## 9. 검증과 증명 범위

### 9.1 자동 검증

프로젝트 위험에 맞게 다음 검사를 구성한다.

- production target build
- source와 dependency dist의 금지 API 감사
- polyfill이 없는 환경을 만든 unit test
- feature detection과 fallback 분기 unit test
- production bundle에 대한 문법 검사
- CSS 산출물에서 금지 기능 또는 예상되지 않은 현대 CSS 검색
- bundle 크기 비교

자동 검사는 회귀를 빠르게 찾지만 실제 browser engine의 동작을 완전히 재현하지 못한다.

### 9.2 실제 최소 버전 smoke

지원 판정에는 실제 최소 버전 Chrome에서 production build를 실행하는 smoke가 필요하다. iframe의 주요 route와 host 통신뿐 아니라 해당 프로젝트의 핵심 사용자 흐름을 포함한다.

최신 Playwright Chromium, typecheck, lint와 build 성공은 Chrome 75 smoke의 대체 증거가 아니다. 실제 Chrome 75 gate가 없다면 “지원 완료”가 아니라 “정적 감사와 build까지 확인, 실제 runtime은 미검증”으로 기록한다.

### 9.3 시각적 검증

CSS 변환은 build 성공만으로 결과의 동일성을 판단할 수 없다. 최소 browser에서 다음을 사람이 확인할 수 있는 기준을 둔다.

- layout과 크기
- stacking과 cascade 우선순위
- focus, hover, disabled 상태
- responsive breakpoint
- animation과 transition의 필수 상태
- iframe 크기 변경과 scroll 동작

자동 screenshot 비교를 추가할 수 있지만 font rendering과 engine 차이를 고려해 허용 오차와 Human gate를 별도로 둔다.

## 10. 기술 선택의 한계

이 문서의 절차를 따라도 다음을 보장하지 않는다.

- 브라우저 자체의 알려지지 않은 rendering bug 제거
- 모든 third-party dependency 경로의 실행 증명
- 최신 browser와 완전히 동일한 성능과 시각 결과
- browser 보안 정책, codec, GPU와 OS 차이의 제거
- 실제 최소 browser 실행 없이 얻는 완전한 지원 판정

호환성에는 비용이 있다. polyfill과 변환을 계속 추가하는 것이 항상 올바른 선택은 아니다. 핵심 기능의 의미, bundle 크기, 초기 실행 시간, 유지보수 복잡도와 실제 운영 환경을 함께 비교하고 필요하면 최소 버전을 명시적으로 높인다.

## 11. 새 iframe 체크리스트

### 계약

- [ ] 실제 배포되는 production entry를 식별했다.
- [ ] 최소 Chrome 버전을 선언했다.
- [ ] Chrome 75보다 높다면 원인, 대안과 영향을 기록했다.

### JavaScript

- [ ] build target이 최소 버전과 일치한다.
- [ ] esbuild만으로 충분한지 확인했다.
- [ ] Babel을 추가했다면 해결하는 구체적 요구를 기록했다.
- [ ] TypeScript 변환과 type checking을 별도 gate로 구성했다.
- [ ] bundle에 포함되는 dependency와 external dependency의 변환 경계를 확인했다.
- [ ] 문법 변환과 runtime polyfill을 구분했다.

### Runtime API

- [ ] 앱 소스의 ECMAScript built-in과 Web API를 감사했다.
- [ ] 필요한 `core-js` module만 선택했다.
- [ ] Web API fallback의 동작을 테스트했다.
- [ ] polyfill이 모든 production entry와 dependency보다 먼저 실행된다.

### CSS

- [ ] source 기술이 아니라 최종 CSS를 기준으로 판단했다.
- [ ] Browserslist에 정확한 최소 Chrome 버전을 선언했다.
- [ ] Autoprefixer를 browser 기능 polyfill로 오해하지 않았다.
- [ ] SCSS compile 성공을 browser 지원 증거로 사용하지 않았다.
- [ ] SCSS를 사용한다면 현행 Dart Sass인 `sass`를 선택하고 Node Sass를 사용하지 않았다.
- [ ] Tailwind v3를 사용한다면 실제 utility와 plugin 출력을 감사했다.
- [ ] Tailwind v4를 Chrome 75 대응 대상으로 선택하지 않았다.
- [ ] progressive enhancement를 사용한다면 기본 표현만으로 핵심 기능이 유지된다.

### 의존성과 검증

- [ ] production bundle에 포함되는 dependency dist를 감사했다.
- [ ] dependency upgrade 뒤 감사를 다시 수행했다.
- [ ] production build와 bundle 검사를 수행했다.
- [ ] 실제 최소 버전 Chrome smoke를 수행했거나 미보유 상태를 명시했다.
- [ ] 실제 browser에서 핵심 흐름과 시각 결과를 확인했다.

## 12. 프로젝트별 기록 양식

새 iframe의 `BROWSER-SUPPORT.md`는 최소한 다음 형식을 포함한다.

```md
# 브라우저 지원 계약

## 지원 대상

- 최소 버전: Chrome 75
- 적용 entry: `<production entry 목록>`
- 제외 대상: 개발용 host, CI 도구 등

## 기술 선택

- JavaScript 변환: esbuild / Babel, 선택 이유
- ECMAScript polyfill: 대상 API와 module
- Web API fallback: 대상 API와 대체 동작
- CSS: CSS Modules / SCSS / Tailwind v3 등, 선택 이유

## 의존성 감사

| 의존성 | 실제 bundle entry | 발견한 호환성 문제 | 대응 |
| --- | --- | --- | --- |

## 검증

- source/dist 정적 감사: 완료 / 미완료
- production build: 완료 / 미완료
- 실제 최소 Chrome smoke: 완료 / deferred

## 알려진 한계

- `<미검증 항목과 사용자 영향>`
```

이 기록은 한 번 작성하고 끝나는 문서가 아니다. 최소 browser 변경, 새 API 도입, CSS framework 변경, 주요 dependency 추가 또는 upgrade 때마다 다시 계산한다.
