# Babel과 Chrome 75 호환성

> 참고 문서: 기술 선택의 규범적 기준은 [`LEGACY-BROWSER-GUIDE.md`](../LEGACY-BROWSER-GUIDE.md), `iframe-image-editor`의 실제 결정은 [`BROWSER-SUPPORT.md`](../BROWSER-SUPPORT.md)를 따른다.

Babel을 이해할 때 가장 중요한 구분은 **문법 변환과 런타임 API 제공은 서로 다른 문제**라는 점이다.

```text
최신 JavaScript 문법
        ↓
      Babel
        ↓
목표 브라우저가 해석할 수 있는 JavaScript
```

Babel은 최신 JavaScript 문법을 변환하는 데 강하지만, `Array.prototype.findLast()` 같은 API를 기본 변환만으로 만들어주지는 않는다. 특히 Chrome 75/80 같은 구형 브라우저를 지원하는 라이브러리에서는 Syntax, ECMAScript API와 Web API를 분리해 검토해야 한다.

## 1. Babel의 기본 역할

Babel은 JavaScript를 읽어 AST로 만들고 plugin을 적용한 뒤 새로운 JavaScript를 생성하는 compiler이자 code transformer다.

```text
source code
    ↓
  parser
    ↓
   AST
    ↓
Babel plugin
    ↓
generator
    ↓
output code
```

예를 들어 다음 코드는 Chrome 75가 직접 파싱하지 못한다.

```js
const getName = (user) => user?.profile?.name ?? "unknown";
```

Babel은 target과 plugin 설정에 따라 optional chaining, nullish coalescing과 arrow function을 이전 문법으로 변환할 수 있다.

```js
var getName = function (user) {
  var name =
    user == null || user.profile == null ? undefined : user.profile.name;
  return name == null ? "unknown" : name;
};
```

실제 출력 형태는 Babel version과 설정에 따라 달라질 수 있지만, 목표는 target browser가 같은 의미로 실행할 수 있는 문법을 생성하는 것이다.

## 2. `@babel/preset-env`

Babel의 변환은 plugin이 수행한다. 실무에서는 문법마다 plugin을 직접 나열하기보다 `@babel/preset-env`가 target browser를 기준으로 필요한 transform plugin을 선택하게 한다. [Babel preset-env][1]

```json
{
  "presets": [
    [
      "@babel/preset-env",
      {
        "targets": {
          "chrome": "75"
        }
      }
    ]
  ]
}
```

대표적인 변환 대상은 다음과 같다.

| 분류 | 예 |
| --- | --- |
| 함수 | arrow function, default/rest parameter, async function, generator |
| 변수와 문자열 | `let`/`const`, template literal |
| 객체와 배열 | destructuring, spread, object rest/spread |
| class | class, public/private field, static class block |
| 연산자 | optional chaining, nullish coalescing, numeric separator |

함수 parameter의 destructuring, default와 rest도 preset-env에 포함되는 transform으로 처리할 수 있다. [Parameters transform][2]

ES module 문법도 설정에 따라 CommonJS 같은 다른 module 형식으로 변환할 수 있다. [CommonJS transform][3]

```js
import foo from "./foo";
export const bar = 1;
```

```js
"use strict";

var foo = require("./foo");
exports.bar = 1;
```

이 변환이 항상 필요한 것은 아니다. bundler가 ESM을 처리한다면 Babel의 module 변환을 끄거나 bundler 계약에 맞춰야 한다.

## 3. Babel 기본 변환이 해결하지 않는 것

다음 코드는 문법상 올바르지만 Chrome 75에는 `findLast()`가 없다.

```js
const item = array.findLast((value) => value.enabled);
```

Babel이 arrow function을 변환해도 API 호출은 남는다.

```js
var item = array.findLast(function (value) {
  return value.enabled;
});
```

Chrome 75에서는 실행 시 다음 오류가 발생한다.

```text
TypeError: array.findLast is not a function
```

optional chaining은 parser가 이해하지 못하는 **Syntax 문제**이고, `findLast()`는 실행 환경에 함수가 없는 **Runtime API 문제**다.

| 기능 | Babel syntax transform | 별도 polyfill |
| --- | ---: | ---: |
| optional chaining `?.` | 가능 | 불필요 |
| nullish coalescing `??` | 가능 | 불필요 |
| arrow function | 가능 | 불필요 |
| class와 destructuring | 가능 | 불필요 |
| `Promise`, `Map`, `Set` | 불가 | 필요할 수 있음 |
| `Array.from`, `Object.assign` | 불가 | 필요할 수 있음 |
| `Array.prototype.includes/findLast` | 불가 | 필요할 수 있음 |
| `String.prototype.replaceAll` | 불가 | 필요할 수 있음 |

Babel 공식 사용 가이드도 syntax transform과 polyfill을 별도 단계로 설명한다. [Babel usage guide][4]

## 4. Babel plugin이 확장하는 범위

Babel은 AST 변환기이므로 plugin을 추가하면 기본 preset보다 넓은 작업을 수행할 수 있다.

대표적인 문법 transform plugin은 다음과 같다.

```text
@babel/plugin-transform-arrow-functions
@babel/plugin-transform-classes
@babel/plugin-transform-destructuring
@babel/plugin-transform-parameters
@babel/plugin-transform-optional-chaining
@babel/plugin-transform-nullish-coalescing-operator
```

대부분은 `@babel/preset-env`가 target에 맞춰 선택하므로 직접 추가할 필요가 없다. 직접 추가하는 plugin은 preset이 해결하지 않는 구체적인 요구가 있을 때 사용한다.

### JSX와 React

`@babel/preset-react`는 JSX를 JavaScript로 변환한다.

```jsx
const element = <div>Hello</div>;
```

classic runtime에서는 다음과 같은 호출이 된다.

```js
const element = React.createElement("div", null, "Hello");
```

automatic runtime에서는 `_jsx()` 계열 호출이 생성될 수 있다. Babel은 JavaScript 표준 문법뿐 아니라 JSX compiler 역할도 수행할 수 있다.

### TypeScript

`@babel/preset-typescript`는 TypeScript annotation을 제거해 JavaScript를 만든다.

```ts
interface User {
  name: string;
}

const getName = (user: User): string => user.name;
```

```js
const getName = (user) => user.name;
```

Babel은 이 과정에서 TypeScript type checking을 하지 않는다. 타입 검사는 `tsc --noEmit` 같은 별도 gate로 수행해야 한다.

### Runtime helper

class, spread와 async transform은 `_classCallCheck`, `_extends`, `_asyncToGenerator` 같은 helper를 생성할 수 있다. 여러 파일에 helper가 반복되면 `@babel/plugin-transform-runtime`으로 `@babel/runtime`의 공용 helper를 참조하게 만들 수 있다. [Transform runtime][5]

```js
import _extends from "@babel/runtime/helpers/extends";
```

helper 중복을 줄이는 이 방식은 여러 파일을 배포하는 라이브러리에서 특히 유용하다. Runtime helper 처리와 전역 API polyfill은 같은 문제가 아니므로 별도로 판단한다.

## 5. `core-js` 연동

ECMAScript API 호환성에는 `core-js` 같은 polyfill을 사용할 수 있다.

### Babel 7

Babel 7에서는 `@babel/preset-env`의 `useBuiltIns`와 `corejs`를 이용하는 구성이 널리 사용됐다.

```json
{
  "presets": [
    [
      "@babel/preset-env",
      {
        "targets": { "chrome": "75" },
        "useBuiltIns": "usage",
        "corejs": "3"
      }
    ]
  ]
}
```

`useBuiltIns: "usage"`는 source에서 사용한 기능을 분석해 target에 없는 `core-js` module import를 삽입한다. 예를 들어 `findLast()` 사용을 발견하면 해당 polyfill을 포함할 수 있다.

### Babel 8

2026년 현재 Babel 8에서는 `@babel/preset-env`의 `useBuiltIns`와 `corejs` 옵션이 제거됐다. Polyfill 주입은 `babel-plugin-polyfill-corejs3` 같은 별도 plugin으로 분리됐다. [Babel 8 release][6]

따라서 새 프로젝트는 Babel 7 예제를 그대로 복사하지 말고 사용하는 major version의 문서를 기준으로 syntax transform과 polyfill 설정을 각각 구성해야 한다.

### 자동 주입의 한계

- source 분석만으로는 dependency 내부의 동적 호출을 놓칠 수 있다.
- instance method는 receiver type을 정적으로 확정하기 어려워 false positive나 누락 가능성이 있다.
- global polyfill은 전역 객체와 native prototype을 변경한다.
- `core-js`는 모든 Web API를 제공하지 않는다.

애플리케이션은 실행 환경 전체를 소유하므로 의도적인 global polyfill을 선택할 수 있다. 라이브러리는 소비자의 전역 환경을 바꿀 수 있어 더 신중해야 한다. 필요하면 `transform-runtime`, ponyfill, 명시적인 peer/runtime 요구사항 또는 소비자 entry polyfill을 검토한다. [Babel usage guide][4]

## 6. 사용자 정의 Babel plugin

직접 plugin을 만들면 AST를 탐색하고 원하는 코드를 바꿀 수 있다.

예를 들어 다음 작업이 가능하다.

- production build에서 특정 `console.log()` 제거
- `__VERSION__`을 실제 version 문자열로 치환
- 특정 API 호출을 다른 함수 호출로 변경
- logging이나 측정 코드 삽입
- project-specific macro 구현

이론적으로 다음 호출을:

```js
array.findLast(fn);
```

다음과 같이 바꾸는 plugin도 만들 수 있다.

```js
findLast(array, fn);
```

즉 Babel 기본 기능이 `findLast()`를 변환하지 않는 것이지 plugin system으로 코드 재작성 자체가 불가능한 것은 아니다. 다만 사용자 정의 transform은 평가 순서, `this`, side effect와 표준 동작을 정확히 보존해야 하므로 검증된 polyfill보다 유지보수 비용이 클 수 있다.

## 7. Babel이 담당하는 전체 범위

```text
                               Babel
                                  │
          ┌───────────────────────┼──────────────────────┐
          ▼                       ▼                      ▼
   Syntax transform       Language transform      Custom transform
          │                       │                      │
   optional chaining             JSX               AST plugin
   nullish coalescing            TS                macro
   arrow/class/async             Flow              instrumentation
          │
          ▼
   target용 JavaScript

별도 Runtime compatibility
Promise / Map / Set / findLast / replaceAll
          ↓
core-js, ponyfill 또는 직접 구현
```

Babel은 compiler와 code transformer다. Bundling, dependency resolution, tree shaking과 minification까지 모두 Babel의 기본 책임으로 간주하면 안 된다. 그런 작업은 esbuild, Rollup, Webpack 같은 build tool과 조합할 수 있다.

## 8. Chrome 75 지원 라이브러리의 판단 구조

Chrome 75 호환성은 다음 세 문제로 나눠 검토한다.

| 구분 | 예 | 주된 대응 |
| --- | --- | --- |
| Syntax | optional chaining, nullish coalescing, class, async/await | Babel과 `@babel/preset-env` |
| ECMAScript API | `findLast`, `replaceAll`, `Promise`, `Array.from` | `core-js`, ponyfill 또는 직접 구현 |
| Web API | `crypto.randomUUID()`, `ResizeObserver`, `IntersectionObserver`, `fetch`, WebSocket | feature detection, 전용 polyfill, fallback 또는 기능 제외 |

특히 Web API는 `core-js`로 해결되지 않는 경우가 많다. `crypto.randomUUID()`는 JavaScript 문법이나 ECMAScript built-in이 아니라 Web Crypto API다.

```text
                    Chrome 75 compatibility

        ┌────────────────┼────────────────┐
        ▼                ▼                ▼
      Syntax        ECMAScript API       Web API
        │                │                │
        ▼                ▼                ▼
 Babel/preset-env    core-js/ponyfill   별도 fallback
```

호환성 검증 절차는 다음과 같다.

1. target browser와 실제 배포 entry를 고정한다.
2. Babel target으로 source와 포함된 dependency 문법을 변환한다.
3. production output에 target이 파싱하지 못하는 문법이 남는지 확인한다.
4. source와 dependency가 호출하는 ECMAScript API를 감사한다.
5. Web API를 별도로 감사하고 feature detection과 fallback을 검증한다.
6. 라이브러리가 global polyfill을 주입할지 소비자에게 요구할지 명시한다.
7. 실제 Chrome 75 runtime에서 핵심 경로를 실행한다.

`Babel을 실행했다`는 사실만으로 Chrome 75 지원이 완료되지 않는다. Babel은 주로 Syntax를 책임지고, ECMAScript Runtime API와 Web API는 별도 계층에서 찾아내고 검증한다.

## 핵심 요약

- Babel의 기본 역할은 최신 JavaScript를 target이 해석할 수 있는 JavaScript로 변환하는 것이다.
- `@babel/preset-env`는 target을 기준으로 필요한 syntax transform을 선택한다.
- JSX와 TypeScript 제거도 가능하지만 TypeScript type checking은 하지 않는다.
- `@babel/plugin-transform-runtime`은 helper 중복을 줄일 수 있지만 Web API를 보강하지 않는다.
- ECMAScript API는 `core-js` 같은 polyfill이 필요할 수 있다.
- Babel 7과 Babel 8의 polyfill 연동 방식은 다르다.
- 사용자 정의 plugin은 임의의 AST 변환이 가능하지만 표준 의미 보존 책임이 생긴다.
- Chrome 75 지원은 Syntax, ECMAScript API와 Web API를 분리해 검증해야 한다.
- 라이브러리의 global polyfill은 소비자 환경을 변경하므로 애플리케이션보다 신중하게 결정한다.
- 최종 지원 판정에는 실제 Chrome 75 runtime 검증이 필요하다.

[1]: https://babeljs.io/docs/babel-preset-env/ "@babel/preset-env · Babel"
[2]: https://babeljs.io/docs/babel-plugin-transform-parameters/ "@babel/plugin-transform-parameters · Babel"
[3]: https://babeljs.io/docs/babel-plugin-transform-modules-commonjs/ "@babel/plugin-transform-modules-commonjs · Babel"
[4]: https://babeljs.io/docs/usage/ "Usage Guide · Babel"
[5]: https://babeljs.io/docs/babel-plugin-transform-runtime/ "@babel/plugin-transform-runtime · Babel"
[6]: https://babeljs.io/blog/2026/06/16/8.0.0/ "Releasing Babel 8 today: ESM-only, drop ES5 default, and a smooth migration path · Babel"
