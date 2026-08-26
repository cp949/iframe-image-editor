# esbuild와 Chrome 75 호환성

> 참고 문서: 기술 선택의 규범적 기준은 [`LEGACY-BROWSER-GUIDE.md`](../LEGACY-BROWSER-GUIDE.md), `iframe-image-editor`의 실제 결정은 [`BROWSER-SUPPORT.md`](../BROWSER-SUPPORT.md)를 따른다.

esbuild를 Babel과 비교하면 역할이 명확해진다.

> **Babel은 코드를 어떻게 변환할지에 강하고, esbuild는 프로젝트를 매우 빠르게 빌드하는 데 강하다.**

esbuild도 최신 JavaScript 문법을 target browser에 맞게 변환하지만 Babel의 완전한 대체재는 아니다. 특히 Chrome 75 같은 구형 브라우저를 지원할 때는 syntax lowering과 runtime compatibility를 구분해야 한다.

## 1. esbuild의 핵심 역할

esbuild는 JavaScript와 TypeScript를 위한 build tool이다.

```text
TypeScript / JavaScript / JSX
              ↓
           esbuild
              ↓
    ┌─────────┼─────────┐
    ▼         ▼         ▼
transpile   bundle    minify
    │         │         │
    └─────────┼─────────┘
              ▼
      배포용 JavaScript
```

하나의 도구에서 다음 작업을 처리할 수 있다.

- TypeScript type annotation 제거
- JSX 변환
- 최신 JavaScript syntax lowering
- dependency resolution과 bundling
- tree shaking
- minification
- source map 생성
- ESM/CommonJS 출력
- CSS와 asset loader 처리

가장 큰 특징은 이 작업들을 빠르게 수행하도록 처음부터 설계됐다는 점이다. esbuild는 Go로 작성됐으며 parsing, linking과 code generation을 병렬화하고 불필요한 중간 단계를 줄인다. [esbuild 공식 사이트][1]

## 2. TypeScript와 JSX

### TypeScript

esbuild는 TypeScript를 읽고 type annotation을 제거해 JavaScript를 생성한다.

```ts
interface User {
  name: string;
}

const getName = (user: User): string => user.name;
```

```js
const getName = (user) => user.name;
```

하지만 TypeScript type checking은 하지 않는다.

```text
TypeScript
    ↓
 esbuild
    ↓
type annotation 제거
    ↓
JavaScript
```

따라서 TypeScript 프로젝트는 `tsc --noEmit` 같은 별도 typecheck gate를 유지한다.

### JSX

esbuild는 `.jsx`와 `.tsx`를 JavaScript로 변환하며 React automatic JSX runtime도 지원한다.

```jsx
const element = <div>Hello</div>;
```

설정에 따라 classic `React.createElement()` 또는 automatic runtime의 `_jsx()` 계열 호출을 생성할 수 있다. Babel의 `@babel/preset-react`와 `@babel/preset-typescript`가 맡던 일반적인 변환 상당 부분을 esbuild 하나로 처리할 수 있다. [esbuild content types][2]

## 3. JavaScript syntax lowering

다음 코드는 Chrome 75가 직접 파싱하지 못한다.

```js
const name = user?.profile?.name ?? "unknown";
```

`target: "chrome75"`를 설정하면 esbuild는 지원 범위 안에서 Chrome 75가 해석할 수 있는 이전 문법으로 바꾼다.

```js
var _a;
const name =
  (_a = user == null || user.profile == null ? void 0 : user.profile.name) !=
  null
    ? _a
    : "unknown";
```

실제 출력 형태는 esbuild version과 minify 설정에 따라 달라질 수 있다.

대표적인 lowering 대상은 다음과 같다.

| 문법 | esbuild 처리 |
| --- | --- |
| optional chaining `?.` | target에 따라 변환 |
| nullish coalescing `??` | target에 따라 변환 |
| class field와 private field | 변환 가능 |
| object rest/spread | 변환 가능 |
| optional catch binding | 변환 가능 |
| numeric separator | 변환 가능 |
| logical assignment | 변환 가능 |
| exponentiation `**` | 변환 가능 |
| arrow function과 template literal | target에 따라 변환 |
| async function | target과 기능에 따라 변환 제약이 있을 수 있음 |

esbuild는 모든 최신 JavaScript를 임의의 오래된 JavaScript까지 변환하는 것을 목표로 하지 않는다. 현재 target으로 낮출 수 없는 syntax는 warning이나 error가 될 수 있다. 정확한 범위는 [JavaScript content type 문서][2]와 [target API][3]를 확인한다.

## 4. `target`의 의미와 한계

```js
await build({
  target: "chrome75",
});
```

이 설정은 다음 의미에 가깝다.

> 결과물의 JavaScript와 CSS 문법을 Chrome 75가 이해하도록, esbuild가 지원하는 범위에서 낮춘다.

여러 target도 지정할 수 있다.

```js
target: ["chrome75", "firefox68", "safari12"];
```

ECMAScript 연도를 사용할 수도 있다.

```js
target: "es2017";
```

하지만 다음 등식은 성립하지 않는다.

```text
target: "chrome75"
        ≠
Chrome 75 호환성 전체 보장
```

`target`은 주로 syntax compatibility를 다룬다. Runtime API와 Web API를 자동으로 추가하지 않는다.

## 5. Syntax, ECMAScript API와 Web API

다음 한 줄에는 서로 다른 두 문제가 있다.

```js
const result = users?.findLast((user) => user.active);
```

- `?.`: Chrome 75가 파싱하지 못하는 Syntax. esbuild가 변환할 수 있다.
- `findLast()`: Chrome 75에 없는 ECMAScript API. esbuild가 만들지 않는다.

빌드 결과에는 다음과 같이 API 호출이 남는다.

```js
const result =
  users == null ? void 0 : users.findLast((user) => user.active);
```

Chrome 75에서는 실행 시 오류가 발생한다.

```text
TypeError: users.findLast is not a function
```

`Promise`, `Map`, `Set`, `Array.from`, `replaceAll()`도 같은 범주다.

| 기능 | esbuild |
| --- | ---: |
| optional chaining과 nullish coalescing | syntax transform 가능 |
| arrow function과 JSX | transform 가능 |
| TypeScript | type annotation 제거 가능 |
| `Promise`, `Map`, `Set` | polyfill하지 않음 |
| `Array.from`, `findLast()` | polyfill하지 않음 |
| `String.prototype.replaceAll()` | polyfill하지 않음 |

`crypto.randomUUID()`도 그대로 남는다.

```js
const id = crypto.randomUUID();
```

이것은 ECMAScript built-in이 아니라 Web Crypto API이므로 syntax lowering 대상이 아니다.

```text
                    Chrome 75 compatibility

        ┌────────────────┼────────────────┐
        ▼                ▼                ▼
      Syntax        ECMAScript API       Web API
        │                │                │
        ▼                ▼                ▼
  esbuild target    core-js/ponyfill   별도 polyfill/
                                       adapter/fallback
```

`target`을 설정한 build 성공만으로 Chrome 75 지원을 선언하면 안 된다.

## 6. Bundling과 dependency graph

Babel은 기본적으로 코드를 읽어 다른 코드로 변환하는 compiler에 가깝다. esbuild는 module graph를 따라 dependency를 resolve하고 실제 배포물을 만드는 bundler 역할까지 수행한다.

```text
src/index.ts
    ├── src/foo.ts
    ├── src/bar.ts
    └── node_modules/...
              ↓
           esbuild
              ↓
         dist/index.js
```

`bundle: true`이면 entry에서 도달 가능한 module을 읽어 output에 연결한다.

```js
await build({
  bundle: true,
  entryPoints: ["src/index.ts"],
  outfile: "dist/index.js",
  target: "chrome75",
});
```

이때 bundle에 포함된 dependency의 syntax도 esbuild가 볼 수 있어 target에 맞게 낮출 수 있다. 그러나 dependency의 Runtime API와 Web API는 여전히 별도 문제다.

```text
Dependency의 최신 Syntax
        ↓
esbuild가 읽으면 변환 가능

Dependency의 최신 Runtime API
        ↓
esbuild가 자동으로 해결하지 않음
```

## 7. Tree shaking

ES module의 정적 import/export를 분석해 사용되지 않는 export를 제거할 수 있다.

```js
// math.js
export const add = (a, b) => a + b;
export const multiply = (a, b) => a * b;
```

```js
import { add } from "./math";
console.log(add(1, 2));
```

`multiply()`가 사용되지 않고 side effect 조건이 허용한다면 bundle에서 제거할 수 있다.

```text
ES Module
    ↓
dependency graph 분석
    ↓
사용되지 않는 코드 제거
```

Tree shaking은 package의 module 형식과 `sideEffects` 정보, 동적 접근 여부에 영향을 받는다. 함수가 사용되지 않았다는 사실만으로 모든 관련 code와 side effect가 제거된다고 가정하지 않는다.

## 8. Minification

esbuild는 minifier이기도 하다.

```js
function calculateTotalPrice(price, quantity) {
  const totalPrice = price * quantity;
  return totalPrice;
}
```

```js
function a(b, c) {
  return b * c;
}
```

`minify: true`는 whitespace 제거, syntax 압축과 identifier 축약을 수행한다. 전통적으로 Babel, Webpack/Rollup과 Terser를 조합하던 작업 중 상당 부분을 esbuild 하나로 처리할 수 있다.

Minification 성공 역시 Runtime API 호환성이나 실제 browser 동작을 증명하지 않는다.

## 9. ESM과 CommonJS

esbuild는 같은 source를 여러 module format으로 출력할 수 있다.

```js
export function hello() {
  console.log("hello");
}
```

```js
format: "esm";
```

또는:

```js
format: "cjs";
```

라이브러리는 다음처럼 ESM과 CommonJS output을 만들 수 있다.

```text
src/
  ↓
esbuild
  ↓
dist/
  ├── index.js
  └── index.cjs
```

Module format 변환과 browser syntax target은 다른 설정이다. CommonJS로 출력했다고 Chrome 75 호환 syntax가 자동 보장되는 것은 아니다.

## 10. Platform

코드가 실행될 환경을 지정할 수 있다.

```js
platform: "browser";
platform: "node";
platform: "neutral";
```

platform은 package resolution, 기본 format과 Node built-in 처리 등에 영향을 준다.

- `browser`: browser field와 browser 환경을 기준으로 resolution
- `node`: Node.js built-in과 Node package 동작을 기준으로 resolution
- `neutral`: 특정 platform 가정을 줄인 library output에 유용

`platform: "browser"`도 Chrome 75 Web API를 추가하는 설정은 아니다.

## 11. External dependency

라이브러리 bundle에 React 같은 dependency를 포함하지 않을 수 있다.

```js
external: ["react"];
```

```text
내 source ─────────────┐
dependency A ─────────┼→ bundle
React ───── external ─┘
```

external package는 현재 esbuild build가 읽거나 변환하지 않는다.

```text
bundle에 포함
  → dependency syntax도 esbuild가 변환 가능

external
  → dependency dist를 그대로 소비자가 실행
```

따라서 Chrome 75 라이브러리에서 external dependency는 문법, Runtime API와 Web API를 모두 별도로 감사해야 한다. `foo?.bar` 같은 syntax조차 해당 package가 자체 legacy output을 제공하지 않으면 소비자 browser에서 파싱 오류가 날 수 있다.

## 12. esbuild plugin

esbuild에도 plugin system이 있지만 Babel plugin과 중심이 다르다. [esbuild plugin API][4]

```js
const plugin = {
  name: "my-plugin",
  setup(build) {
    build.onResolve(/* ... */);
    build.onLoad(/* ... */);
  },
};
```

esbuild plugin은 주로 build pipeline을 확장한다.

- 특정 import path resolve
- 파일 load와 내용 변환
- virtual module 생성
- 특정 확장자 처리
- HTTP import
- 환경별 dependency 선택

Babel plugin은 JavaScript AST를 직접 탐색하고 수정하는 작업에 강하다.

```text
Babel plugin
JavaScript → AST → AST 수정 → JavaScript

esbuild plugin
import → resolve → load → bundle
```

`array.findLast(fn)`을 `findLast(array, fn)`으로 정교하게 바꾸는 것은 Babel plugin이 더 자연스럽다. `.svg` import를 React component나 text module로 바꾸는 build pipeline 확장은 esbuild plugin이 더 자연스럽다.

esbuild plugin과 다른 tool을 조합해 polyfill import를 넣을 수는 있지만 이는 esbuild의 자동 polyfill 기능이 아니라 `esbuild + 별도 도구`의 계약이다.

## 13. Babel과 esbuild 비교

두 도구는 syntax transform 영역이 겹치지만 전체 역할이 다르다.

| 기능 | Babel | esbuild |
| --- | ---: | ---: |
| JavaScript syntax transform | 매우 강함 | 강함 |
| browser target | 지원 | 지원 |
| TypeScript → JavaScript | 지원 | 지원 |
| Type checking | 미지원 | 미지원 |
| JSX | 지원 | 지원 |
| ESM → CommonJS | 지원 | 지원 |
| Bundling | 기본 책임 아님 | 핵심 기능 |
| Tree shaking | 기본 책임 아님 | 핵심 기능 |
| Minification | 주목적 아님 | 핵심 기능 |
| Source map | 지원 | 지원 |
| Dependency resolution | 기본 책임 아님 | 핵심 기능 |
| AST custom transform | 매우 강함 | 제한적 |
| Build pipeline plugin | 제한적 | 강함 |
| Runtime polyfill | 별도 plugin/ecosystem | 자동 주입 안 함 |
| Web API polyfill | 제공하지 않음 | 제공하지 않음 |
| 속도 | 일반적 | 매우 빠름 |

```text
Babel
  = Compiler / Code Transformer
  = 강력한 AST plugin과 compatibility transform

esbuild
  = Compiler + Bundler + Minifier
  = module graph와 배포물 생성
```

둘은 배타적인 경쟁 관계가 아니다. 특수 Babel plugin이 필요하면 다음처럼 조합할 수 있다.

```text
TypeScript
    ↓
  Babel
    ↓
특수 AST transform
    ↓
 esbuild
    ↓
bundle / tree shaking / minify
```

특수 transform이 없다면 esbuild 하나로 충분한 프로젝트가 많다. 복잡한 compatibility transform, custom AST transform 또는 특정 Babel ecosystem plugin이 필요하면 함께 사용할 수 있다.

## 14. 자동 polyfill을 제공하지 않는다

esbuild는 다음 사용을 분석해 자동으로 `core-js`를 삽입하지 않는다.

```text
Array.prototype.findLast
String.prototype.replaceAll
Promise
Map
Set
Array.from
```

필요하면 다음 중 하나를 별도로 선택한다.

- application entry에서 필요한 `core-js` module import
- global을 바꾸지 않는 ponyfill
- 작은 adapter/fallback
- Babel polyfill plugin과 결합
- dependency 또는 기능 교체
- 최소 browser 상향

Polyfill은 모든 application module과 dependency 실행보다 먼저 준비돼야 한다. 라이브러리는 소비자의 전역 환경을 바꿀 수 있으므로 global polyfill 주입을 더 신중하게 결정한다.

## 15. `supported`

`target` 외에 특정 syntax feature를 지원 또는 미지원으로 override할 수 있다. [esbuild supported API][5]

```js
await build({
  target: "chrome75",
  supported: {
    "optional-chain": false,
  },
});
```

browser compatibility data상 지원되지만 실제 embedded 환경에서 문제가 있거나, output 정책상 특정 syntax를 강제로 낮춰야 할 때 유용하다.

`supported`도 syntax lowering 설정이다. `findLast()` 같은 Runtime API를 지원 상태로 선언하거나 polyfill하는 기능은 아니다.

## 16. `define`

compile-time constant를 다른 expression으로 치환한다. [esbuild define API][6]

```js
if (process.env.NODE_ENV === "production") {
  enableProductionMode();
}
```

```js
define: {
  "process.env.NODE_ENV": '"production"',
  __VERSION__: '"1.2.3"',
}
```

Minification과 tree shaking 뒤에는 조건 분기가 제거되고 필요한 code만 남을 수 있다.

```text
define
  ↓
compile-time constant replacement
```

문자열 값은 JavaScript string literal이 되도록 quoting해야 한다. `define`은 간단한 상수 치환에 적합하며 arbitrary AST transform이나 Runtime API fallback이 아니다.

## 17. `alias`

특정 import를 다른 module로 resolve하게 할 수 있다. [esbuild alias API][7]

```js
alias: {
  "old-library": "new-library",
}
```

```js
import something from "old-library";
```

위 import는 build 과정에서 `new-library`로 resolve된다. 호환되지 않는 dependency의 browser용 구현을 선택하는 데 활용할 수 있지만 replacement module의 API와 동작이 동일한지는 프로젝트가 검증해야 한다.

## 18. Loader

파일 확장자별 처리 방법을 지정한다. [esbuild loader API][8]

```js
loader: {
  ".png": "file",
  ".svg": "text",
}
```

esbuild는 다음과 같은 입력을 build graph 안에서 처리할 수 있다.

```text
.ts  .tsx  .js  .jsx
.json  .css  .txt
.png  .svg
```

```js
import logo from "./logo.png";
```

Loader는 esbuild가 JavaScript AST만 다루는 compiler가 아니라 여러 resource를 포함한 module graph를 다루는 build tool임을 보여준다.

## 19. Code splitting

Dynamic import와 shared dependency를 기준으로 output chunk를 분리할 수 있다. [esbuild splitting API][9]

```js
const module = await import("./heavy-module");
```

```js
await build({
  bundle: true,
  format: "esm",
  splitting: true,
  outdir: "dist",
});
```

Application에서는 초기 bundle을 줄이는 데 유용하다. Library에서는 항상 필요하지 않으며 chunk URL, public path, consumer bundler와 module loading 조건을 함께 검토해야 한다.

## 20. 여러 entry point

여러 public entry를 한 번에 build할 수 있다.

```js
entryPoints: ["src/index.ts", "src/react.ts", "src/utils.ts"];
```

```text
src/
  ├── index.ts
  ├── react.ts
  └── utils.ts
       ↓
    esbuild
       ↓
dist/
  ├── index.js
  ├── react.js
  └── utils.js
```

Package exports도 각 output에 맞춰 구성할 수 있다.

```json
{
  "exports": {
    ".": "./dist/index.js",
    "./react": "./dist/react.js",
    "./utils": "./dist/utils.js"
  }
}
```

모든 entry에 같은 target과 polyfill contract가 적용되는지 확인한다. Entry마다 다른 초기화 순서를 가지면 일부 경로에서만 legacy browser 오류가 날 수 있다.

## 21. Chrome 75 dependency 감사

내 source가 단순해도 dependency가 최신 API를 사용하면 최종 output은 Chrome 75에서 실패할 수 있다.

```ts
export function getLastActiveUser(users: User[]) {
  return users?.findLast((user) => user.active);
}
```

esbuild는 optional chaining을 낮출 수 있지만 `findLast()`는 남긴다.

Dependency도 같은 원칙으로 구분한다.

| dependency 상태 | Syntax | Runtime/Web API |
| --- | --- | --- |
| bundle에 포함 | esbuild target으로 변환 가능 | 별도 감사와 polyfill 필요 |
| external | dependency가 배포한 dist 그대로 | 별도 감사와 polyfill 필요 |

`bundle: true`는 dependency의 모든 compatibility 문제를 해결한다는 뜻이 아니다. 반대로 external은 dependency syntax도 현재 build에서 변환하지 않는다는 점을 특히 주의한다.

## 22. Chrome 75 라이브러리 검증 절차

Chrome 75 지원 라이브러리에서 esbuild의 역할은 다음 문장으로 정리할 수 있다.

> esbuild는 TypeScript/JSX를 JavaScript로 변환하고 target에 맞춰 syntax를 낮추며, dependency를 resolve해서 bundle하고 tree shaking과 minification을 수행해 배포 파일을 만든다.

동시에 다음 한계를 가진다.

> Output이 사용하는 모든 Runtime API와 Web API를 target browser에 만들어주는 도구는 아니다.

실제 검증은 다음 순서로 수행한다.

1. 최소 browser와 production entry를 고정한다.
2. 모든 entry에 `target: "chrome75"`를 적용한다.
3. bundle에 포함되는 dependency와 external dependency를 구분한다.
4. production output에 Chrome 75가 파싱하지 못하는 syntax가 남는지 확인한다.
5. source와 dependency의 ECMAScript API를 감사한다.
6. Web API를 별도로 감사하고 adapter/fallback을 검증한다.
7. 필요한 polyfill이 모든 실행 경로보다 먼저 준비되는지 확인한다.
8. 실제 Chrome 75 runtime에서 핵심 경로를 실행한다.

```text
                 Source / Dependencies
                          │
                          ▼
                      esbuild
                   target=chrome75
                          │
         ┌────────────────┼────────────────┐
         ▼                                 ▼
  Syntax compatibility                 Bundling
  ?. ?? arrow class                    tree shaking
                                       external
                                       ESM/CJS
                                       minify
                          │
                          ▼
                     dist/*.js
                          │
         ┌────────────────┼────────────────┐
         ▼                ▼                ▼
    Syntax 검사      Runtime API 감사      Web API 감사
                          │                │
                       findLast       randomUUID
                       replaceAll     ResizeObserver
                       Promise        structuredClone
                          │                │
                          └──────┬─────────┘
                                 ▼
                     실제 Chrome 75 test
```

## 핵심 요약

- esbuild는 transpiler, bundler와 minifier 역할을 함께 수행한다.
- TypeScript와 JSX를 변환하지만 type checking은 하지 않는다.
- `target: "chrome75"`는 syntax lowering 설정이지 Chrome 75 호환성 인증이 아니다.
- ECMAScript API와 Web API는 자동으로 polyfill하지 않는다.
- bundle에 포함된 dependency syntax는 변환할 수 있지만 Runtime API는 별도다.
- external dependency는 syntax까지 현재 build에서 변환하지 않는다.
- Babel은 AST 변환에, esbuild는 module graph와 배포물 생성에 강하다.
- `supported`, `define`, `alias`, loader는 서로 다른 build 문제를 해결한다.
- code splitting과 multi-entry도 모든 경로에 같은 browser contract가 필요하다.
- 최종 지원 판정에는 정적 감사와 실제 Chrome 75 runtime test가 모두 필요하다.

[1]: https://esbuild.github.io/ "esbuild"
[2]: https://esbuild.github.io/content-types/#javascript "JavaScript content type"
[3]: https://esbuild.github.io/api/#target "Target"
[4]: https://esbuild.github.io/plugins/ "Plugins"
[5]: https://esbuild.github.io/api/#supported "Supported"
[6]: https://esbuild.github.io/api/#define "Define"
[7]: https://esbuild.github.io/api/#alias "Alias"
[8]: https://esbuild.github.io/api/#loader "Loader"
[9]: https://esbuild.github.io/api/#splitting "Splitting"
