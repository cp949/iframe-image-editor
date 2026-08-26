# CSS와 Chrome 75 호환성

> 참고 문서: 기술 선택의 규범적 기준은 [`LEGACY-BROWSER-GUIDE.md`](../LEGACY-BROWSER-GUIDE.md), `iframe-image-editor`의 실제 결정은 [`BROWSER-SUPPORT.md`](../BROWSER-SUPPORT.md)를 따른다.

Chrome 75를 지원하는 CSS 전략은 JavaScript와 다르게 접근해야 한다.

> **JavaScript는 Babel이나 esbuild로 최신 syntax 상당 부분을 낮출 수 있지만, CSS는 Chrome 75가 지원하는 기능을 기준으로 설계하는 것이 기본이다.**

PostCSS 계열 도구가 일부 syntax를 변환하고 prefix를 추가할 수는 있다. 그러나 Container Query처럼 브라우저 엔진에 없는 기능까지 같은 의미로 재현하지는 못한다. Tailwind CSS v4가 Chrome 75에 맞지 않는 것도 단순한 prefix 문제가 아니라 최신 CSS 기능을 전제로 하기 때문이다.

## 1. CSS 호환성 문제의 세 종류

CSS 호환성은 다음 세 종류로 구분해야 한다.

```text
                        CSS compatibility

        syntax 변환          prefix 추가          브라우저 기능 부재
             │                   │                       │
             ▼                   ▼                       ▼
        PostCSS 일부         Autoprefixer             대체 설계
          변환 가능             적용 가능               필요
```

### Syntax를 이전 형태로 바꿀 수 있는 경우

예를 들어 CSS Nesting은 평평한 selector로 변환할 수 있다.

```css
.card {
  color: black;

  & .title {
    font-weight: bold;
  }
}
```

```css
.card {
  color: black;
}

.card .title {
  font-weight: bold;
}
```

이런 변환은 JavaScript syntax lowering과 비교적 비슷하다.

### Vendor prefix가 필요한 경우

```css
.example {
  user-select: none;
}
```

Autoprefixer는 target browser에 맞춰 필요한 prefix를 추가할 수 있다.

```css
.example {
  -webkit-user-select: none;
  user-select: none;
}
```

### 브라우저에 기능 자체가 없는 경우

```css
.card {
  container-type: inline-size;
}

@container (min-width: 500px) {
  .title {
    font-size: 2rem;
  }
}
```

Chrome 75에는 Container Query를 처리하는 layout engine 기능이 없다. 이를 viewport 기준 `@media`로 바꾸면 의미가 달라지므로 일반적인 CSS 변환만으로 같은 동작을 만들 수 없다.

## 2. CSS에는 완전한 `target: chrome75`가 없다

esbuild 같은 JavaScript build tool에는 다음과 같은 target 설정이 있다.

```js
target: "chrome75";
```

CSS tool에도 browser target 개념이 있지만 그 의미는 제한적이다.

```text
CSS target = Chrome 75
          │
          ├─ 지원되는 syntax lowering
          ├─ 필요한 vendor prefix
          └─ 가능한 범위의 minification
```

다음 의미는 아니다.

```text
어떤 최신 CSS든
Chrome 75에서 동일하게 작동하도록 완전히 변환
```

브라우저에 없는 layout, selector 또는 rendering 기능은 compiler가 CSS만으로 일반화해 재현할 수 없다. 따라서 Chrome 75 호환성의 최종 책임은 CSS 작성 규칙과 실제 browser 검증에 있다.

## 3. SCSS와 Dart Sass

SCSS는 브라우저에서 실행되는 최신 CSS 기능이 아니라, build time에 CSS로 변환되는 작성 문법이다.

```text
SCSS
  │
  ▼
Dart Sass
  │
  ▼
CSS
  │
  ▼
Chrome 75
```

Dart Sass는 SCSS nesting 같은 작성 기능을 브라우저가 이해하는 평범한 CSS로 만든다.

### Sass, SCSS와 Dart Sass의 관계

Sass는 언어와 프로젝트의 이름이며 대표적인 두 문법을 제공한다.

```text
Sass
 ├─ SCSS syntax       .scss
 └─ Indented syntax   .sass
```

일반적으로 많이 쓰는 것은 CSS와 비슷한 `.scss` 문법이다. Indented syntax는 중괄호와 세미콜론을 생략한다.

```scss
$primary: #333;

.button {
  color: $primary;

  &:hover {
    color: black;
  }
}
```

Dart Sass는 Sass 언어의 공식 compiler 구현체다. npm package 이름은 `sass`이다.

```bash
npm install -D sass
npx sass src/style.scss dist/style.css
```

Dart Sass CLI는 `.scss`, `.sass`, `.css`를 입력받아 CSS를 출력한다. [Dart Sass CLI][2]

### Node Sass와 구분한다

과거의 `node-sass`는 LibSass 기반 구현체다. 현재는 Dart Sass가 현행 구현이며 LibSass와 Ruby Sass는 종료된 구현으로 분류된다. [Sass][3]

따라서 신규 프로젝트에서 SCSS를 선택하는 것은 폐기된 compiler를 선택하는 일이 아니다. 최신 `sass` package와 Dart Sass를 사용할 수 있다.

## 4. Dart Sass가 보장하는 것과 보장하지 않는 것

Dart Sass는 Sass 문법을 CSS로 compile할 뿐, 출력 CSS가 어떤 browser에서 지원되는지는 판정하지 않는다. 예를 들어 `container-type: inline-size`를 작성하면 그대로 출력할 수 있다.

Dart Sass는 `container-type`이 Chrome 75에서 지원되는지 검사하거나 대체하지 않는다. Sass는 CSS의 의미를 가능한 그대로 통과시키며 browser compatibility를 판단하지 않는다는 원칙을 갖는다. [Sass와 브라우저 호환성][4]

따라서 `SCSS → Dart Sass → Chrome 75 compatible CSS`가 자동으로 성립하지 않는다. 정확한 관계는 다음과 같다.

```text
Chrome 75와 호환되도록 설계한 SCSS
                 │
                 ▼
              Dart Sass
                 │
                 ▼
       Chrome 75 compatible CSS
```

## 5. SCSS가 제공하는 안전한 개발 편의성

SCSS의 장점은 새로운 browser 기능을 요구하지 않고 다음 개발 편의 기능을 build time에 사용할 수 있다는 점이다.

```text
variables · mixins · functions · loops · conditions · modules · nesting
                         │
                         ▼
                    평범한 CSS
```

예를 들어 mixin은 결과 CSS에 펼쳐진다.

```scss
@mixin flex-center {
  display: flex;
  align-items: center;
  justify-content: center;
}

.dialog {
  @include flex-center;
}
```

결과 CSS에는 mixin의 declaration이 펼쳐진다. Chrome은 Sass mixin을 알 필요가 없고, 출력된 `display`, `align-items`, `justify-content`의 호환성만 중요하다.

이 방식은 native CSS Nesting처럼 최신 browser syntax를 요구하는 대신 nesting을 build time에 해소할 수 있게 한다. Chrome 75 지원 제약과 개발 언어의 편의성을 분리하는 데 유리하다.

## 6. Sass variable과 CSS Custom Property

Sass variable과 CSS Custom Property는 처리 시점과 역할이 다르다.

```scss
$primary: #1976d2;

.button {
  color: $primary;
}
```

Sass variable은 compile time에 실제 값으로 치환된다.

```css
.button {
  color: #1976d2;
}
```

CSS Custom Property는 browser runtime에 남는다.

```css
:root {
  --primary: #1976d2;
}

.button {
  color: var(--primary);
}
```

Chrome 75는 CSS Custom Properties를 지원하므로 사용할 수 있다. 다만 Sass variable로 바꿔야만 호환되는 것은 아니며, runtime 변경과 상속이 필요한지는 별도로 판단한다.

## 7. PostCSS와 Autoprefixer

PostCSS는 CSS를 plugin으로 처리하는 도구다. SCSS와 함께 쓸 때는 `SCSS → Dart Sass → CSS → PostCSS → 최종 CSS` 순서로 처리한다.

Autoprefixer는 CSS를 분석해 target browser에 필요한 vendor prefix를 추가하거나 불필요한 prefix를 정리한다. 최신 CSS 기능을 전부 이전 기능으로 대체하는 compiler는 아니다.

예를 들어 Dart Sass가 `.foo { user-select: none; }`을 출력하면 Autoprefixer가 target에 필요한 prefix를 추가할 수 있다.

```css
.foo {
  -webkit-user-select: none;
  user-select: none;
}
```

## 8. Browserslist의 역할

Browserslist는 여러 frontend tool이 공유할 browser 범위를 선언한다.

```json
{
  "browserslist": ["Chrome >= 75"]
}
```

Autoprefixer는 이 설정을 사용해 Chrome 75에 필요한 prefix를 계산할 수 있다.

그러나 `Chrome >= 75` 선언이 모든 CSS를 Chrome 75 호환 형태로 만든다는 뜻은 아니다. Browserslist는 target 정보를 제공하고 Autoprefixer는 prefix를 관리할 뿐, 브라우저에 없는 기능을 구현하지 않는다.

## 9. `postcss-preset-env`의 범위

`postcss-preset-env`는 일부 최신 또는 제안 단계 CSS syntax를 이전 CSS 형태로 변환한다.

이 때문에 Babel의 `preset-env`와 비슷해 보이지만 모든 최신 CSS를 안전하게 낮추지는 못한다.

예를 들어 CSS Nesting, `:is()`, `:where()`, `:has()`, Container Queries, Subgrid, `color-mix()`, `oklch()`, `@property`, new viewport units와 cascade layers는 변환 가능성이 서로 다르다.

일부는 변환할 수 있고, 일부는 제한적으로만 변환할 수 있으며, 일부는 의미를 보존하는 구형 CSS가 존재하지 않는다.

```css
.parent:has(.child) {
  border-color: red;
}
```

`:has()`는 자식 상태에 따라 부모를 선택한다. 이 동작은 일반적인 selector 재작성만으로 완벽히 대체하기 어렵다.

Container Query도 마찬가지다. Container 너비와 viewport 너비는 다른 값이므로 이를 `@media`로 단순 변환하면 원래 의미가 달라진다.

따라서 `postcss-preset-env`는 검증된 일부 syntax transform에만 제한적으로 사용해야 한다.

## 10. Tailwind CSS v4가 맞지 않는 이유

Tailwind CSS v4의 공식 browser target은 Chrome 111+, Safari 16.4+, Firefox 128+다. Core framework가 `@property`, `color-mix()` 같은 modern CSS 기능에 의존한다. [Tailwind CSS 호환성][1]

문제는 단순히 생성 CSS에 prefix 몇 개가 부족한 것이 아니다. Chrome 75에 없는 CSS 기능이 framework 동작의 전제가 되므로 다음 pipeline으로 해결된다고 기대하면 안 된다.

```text
Tailwind v4 → PostCSS → Autoprefixer → Chrome 75
```

Autoprefixer는 `@property`나 `color-mix()`의 runtime 의미를 Chrome 75에 추가하지 않는다. Tailwind 공식 문서도 오래된 browser 지원이 필요하면 v3.4를 유지하라고 안내한다. [Tailwind CSS 업그레이드 가이드][5]

## 11. Tailwind CSS v3.4의 위치

Chrome 75가 필수라면 Tailwind CSS v3.4는 가능한 선택이다.

```text
Tailwind v4      Chrome 75와 맞지 않음
Tailwind v3.4    가능한 legacy 선택
```

다만 기술적으로 사용할 수 있다는 사실과 신규 프로젝트의 장기 기본값으로 적합하다는 판단은 다르다. 과거 major version에 고정되면 다음 비용을 검토해야 한다.

- 새 기능과 개선을 받지 못하는 문제
- plugin 및 주변 ecosystem의 version 차이
- 최신 공식 문서와 실제 프로젝트 설정의 차이
- 장기 유지보수와 보안 대응 부담

Chrome 75 지원이 단기간의 임시 조건이 아니라 장기 계약이라면 Tailwind v3.4에 새 프로젝트를 묶는 것보다 SCSS와 Dart Sass로 출력 CSS를 직접 통제하는 편이 더 예측 가능할 수 있다.

## 12. 라이브러리와 iframe에서의 선택

Application은 Tailwind 설정, content scanning과 markup을 한 프로젝트에서 통제할 수 있다. 반면 library는 생성된 `dist/library.css`를 consumer application에 전달한다.

이때 consumer에게 다음 항목을 요구하면 integration 계약이 복잡해진다.

- 특정 Tailwind version
- Tailwind configuration 병합
- library source를 포함한 content scanning
- plugin과 preset 설치

SCSS를 build하여 완성된 CSS를 제공하면 이 결합을 피할 수 있다.

```text
SCSS → Dart Sass → PostCSS → Autoprefixer → dist/style.css
```

Iframe처럼 style 실행 환경이 분리된 프로젝트도 자체 pipeline과 browser target을 명확히 소유할 수 있다. 다만 dependency에서 가져온 CSS도 최종 pipeline과 Chrome 75 호환성 감사 범위에 포함해야 한다.

## 13. Chrome 75에서 사용할 CSS의 기준

Chrome 75를 지원한다고 모든 modern CSS를 금지할 필요는 없다. Chrome 75에서 지원되는 기능은 사용할 수 있다.

대표적으로 다음 기능을 검토할 수 있다.

```text
Flexbox
Grid
CSS Custom Properties
calc()
transitions
animations
media queries
object-fit
position: sticky
```

핵심 원칙은 “최신 CSS를 사용하지 않는다”가 아니다.

> **Chrome 75 지원이 확인된 CSS만 baseline으로 사용한다.**

지원 여부는 추측하지 않고 browser compatibility 자료와 실제 Chrome 75 runtime으로 확인한다. 지원 범위가 부분적이거나 제약이 있는 기능은 프로젝트가 사용하는 구체적인 동작까지 검증한다.

## 14. Progressive enhancement

최신 browser에서만 필요한 시각적 개선은 baseline을 유지한 채 progressive enhancement로 추가할 수 있다.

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

이 방식에는 두 조건이 필요하다.

1. Chrome 75에서 baseline만으로 핵심 기능과 정보 전달이 완전해야 한다.
2. 지원되지 않는 syntax나 declaration 때문에 fallback까지 무효화되지 않는지 확인해야 한다.

Progressive enhancement는 필수 동작을 최신 기능에 맡기는 방법이 아니라, 지원되는 환경에서 비필수 경험을 향상하는 방법이다.

## 15. 권장 작성 규칙

Chrome 75 프로젝트에는 다음 원칙을 둔다.

1. CSS 기능을 도입하기 전에 Chrome 75 지원 여부를 확인한다.
2. 지원되지 않는 기능을 CSS transpiler가 자동 해결한다고 가정하지 않는다.
3. 동일한 표현을 기존 CSS로 구현할 수 있으면 호환되는 방법을 사용한다.
4. 개발 생산성은 SCSS의 build-time 기능으로 확보한다.
5. Vendor prefix는 Browserslist와 Autoprefixer에 맡긴다.
6. PostCSS syntax transform은 필요성과 출력 의미를 검증한 것만 추가한다.
7. Source CSS뿐 아니라 dependency CSS와 최종 output도 감사한다.
8. 핵심 화면과 상태를 실제 Chrome 75에서 검증한다.

## 16. 권장 pipeline

Chrome 75를 지원하는 library 또는 iframe의 기본안은 다음과 같다.

```text
                       *.scss
                          │
                          ▼
                     Dart Sass
                          │
                          ▼
                         CSS
                          │
                          ▼
                       PostCSS
                          │
                 ┌────────┴────────┐
                 ▼                 ▼
           Autoprefixer        필요한 최소
                              PostCSS plugin
                 │                 │
                 └────────┬────────┘
                          ▼
                     CSS minifier
                          │
                          ▼
                    dist/style.css
                          │
                          ▼
                      Chrome 75
```

시작점은 `sass`, `postcss`, `autoprefixer` 정도로 제한할 수 있다.

Browserslist에 target을 선언하고, 다른 PostCSS plugin은 실제 변환 요구가 생겼을 때만 추가한다.

## 17. 과도한 CSS transpilation을 피한다

최신 CSS를 제한 없이 작성한 뒤 많은 PostCSS plugin으로 변환하여 Chrome 75용이라고 간주하는 pipeline은 장기적으로 관리하기 어렵다.

Plugin이 많아질수록 다음 질문에 답하기 어려워진다.

- 어떤 기능이 Chrome 75의 native 기능인가?
- 어떤 기능이 plugin으로 변환되는가?
- 변환 결과가 원래 의미와 동일한가?
- Dependency CSS에도 같은 변환이 적용되는가?
- Plugin update로 output semantics가 달라지는가?

명확한 legacy target에는 Chrome 75-compatible CSS를 직접 설계하고, SCSS로 build-time 편의성을 확보하며, Autoprefixer로 반복적인 prefix를 관리하는 전략이 더 단순하다.

## 18. JavaScript 전략과의 차이

JavaScript와 CSS pipeline은 같은 방식으로 이해하면 안 된다.

```text
Modern JavaScript → Babel / esbuild → Chrome 75 syntax

Chrome 75-compatible CSS 설계
              → SCSS / Dart Sass
              → Autoprefixer / 최소한의 PostCSS
              → Chrome 75 CSS
```

JavaScript에서는 최신 syntax를 작성한 뒤 낮추는 전략이 상당 부분 작동한다. CSS에서는 지원 가능한 browser 기능으로 먼저 설계하고 build tool은 보조적으로 사용하는 편이 안전하다.

## 19. 기술 선택 요약

Chrome 75가 고정 요구사항인 프로젝트의 기본 선택은 다음과 같다.

| 영역 | 권장 선택 | 이유와 한계 |
| --- | --- | --- |
| CSS 작성 | SCSS | Build-time 편의성을 제공하고 출력 CSS를 직접 통제할 수 있음 |
| Sass 구현체 | Dart Sass (`sass`) | 현행 공식 구현체 |
| Prefix | Autoprefixer | Browserslist target에 필요한 prefix 관리 |
| Browser target | Browserslist | 여러 CSS tool이 공유할 지원 범위 선언 |
| CSS 후처리 | PostCSS | 필요한 plugin만 제한적으로 사용 |
| 최신 CSS transform | 신중하게 선택 | 의미 보존 여부와 최종 output 검증 필요 |
| Tailwind CSS v4 | 사용하지 않음 | 공식 browser baseline과 modern CSS 의존성이 Chrome 75와 맞지 않음 |
| Tailwind CSS v3.4 | 조건부 가능 | Legacy browser 선택지지만 과거 major 고정 비용이 있음 |
| Node Sass | 사용하지 않음 | LibSass 기반의 종료된 구현 |
| 최종 검증 | 실제 Chrome 75 | Build 성공과 prefix 생성만으로 runtime 호환성을 증명할 수 없음 |

## 핵심 요약

- CSS 호환성은 syntax 변환, vendor prefix와 browser 기능 부재로 구분한다.
- CSS tool의 browser target은 모든 최신 기능을 legacy browser에 재현한다는 뜻이 아니다.
- SCSS는 browser 기능이 아니라 Dart Sass가 build time에 CSS로 변환하는 작성 문법이다.
- 최신 `sass` package와 Dart Sass를 사용할 수 있으며 Node Sass를 선택할 이유는 없다.
- Dart Sass는 browser compatibility를 판단하거나 최신 CSS 기능을 대체하지 않는다.
- PostCSS는 처리 기반이고 Autoprefixer는 prefix 관리 도구다.
- Browserslist는 target 정보를 제공하지만 호환성을 자동 보장하지 않는다.
- Tailwind CSS v4는 modern CSS 의존성과 공식 browser baseline 때문에 Chrome 75에 맞지 않는다.
- Tailwind CSS v3.4는 가능하지만 신규 프로젝트를 과거 major에 고정하는 비용을 검토해야 한다.
- 장기 Chrome 75 지원에는 SCSS, Dart Sass, Autoprefixer와 최소한의 PostCSS 조합이 예측 가능하다.
- 최신 CSS 기능은 baseline을 침해하지 않는 progressive enhancement로 제한할 수 있다.
- 최종 판정은 dependency CSS를 포함한 output 감사와 실제 Chrome 75 runtime test로 한다.

[1]: https://tailwindcss.com/docs/compatibility "Compatibility - Tailwind CSS"
[2]: https://sass-lang.com/documentation/cli/dart-sass/ "Dart Sass Command-Line Interface"
[3]: https://sass-lang.com/ "Sass"
[4]: https://sass-lang.com/blog/sass-and-browser-compatibility/ "Sass and Browser Compatibility"
[5]: https://tailwindcss.com/docs/upgrade-guide "Upgrade Guide - Tailwind CSS"
