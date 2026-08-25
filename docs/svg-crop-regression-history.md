# SVG crop regression history

작성일: 2026-05-04

이 문서는 SVG 고화질 crop과 embedded `<image>` SVG crop 후 flip 문제를 해결하며 얻은 설계 결정을 보존한다.

## 왜 어려웠나

이 editor의 SVG 경로는 단순히 브라우저 `<img>`로 SVG를 보여주는 구조가 아니다.

- 입력 SVG는 sanitize와 browser compatibility 보정을 거친 뒤 `vectorSource`로 보존된다.
- 편집 화면에서는 Fabric SVG parser가 SVG를 Fabric object/group으로 해석한다.
- crop 결과는 가능한 한 새 SVG로 재구성해 vector 품질을 유지한다.
- crop 직후 편집 화면 표시는 Fabric group bounds 회귀를 피하기 위해 화면 표시용 PNG를 만들되, `vectorSource`는 SVG로 계속 보존한다.

즉 같은 SVG가 최소 세 기준을 지난다.

- 브라우저 SVG image decoder 기준
- Fabric SVG parser 기준
- `createCroppedSvgImageRequest()`가 만드는 crop SVG 기준

회귀의 핵심은 이 기준들이 항상 같은 방향, 같은 좌표계를 만든다고 가정한 데 있었다.

## SVG 고화질 crop 문제

초기 문제는 SVG를 확대한 뒤 crop하면 결과가 흐려지거나 detail이 사라지는 것이었다. PNG처럼 현재 화면 bitmap을 잘라내면 구현은 단순하지만, SVG를 확대 crop할 때 vector detail을 잃는다.

해결 방향은 다음과 같다.

- SVG 입력은 `vectorSource`로 보존한다.
- crop 시 `createCroppedSvgImageRequest()`가 crop 영역을 새 SVG viewport로 만들고, 원본 SVG root를 displayed pixel 좌표계로 정규화한다.
- root `viewBox`, `preserveAspectRatio`, viewBox 없는 width/height, 소수 px length, inherited root attributes를 crop SVG 안에서 명시적으로 보존/정규화한다.
- 출력 크기는 viewport와 zoom을 고려해 충분히 크게 만든다.

관련 코드:

- `apps/editor/src/fabric/fabricSvgCrop.ts`
- `apps/editor/src/fabric/fabricSvgCropApply.ts`
- `apps/editor/src/fabric/useFabricCropMode.ts`
- `apps/editor/src/fabric/fabricExport.ts`
- `apps/editor/src/fabric/fabricSvgRasterExport.ts`

관련 gate 회귀 테스트:

- `apps/editor/tests/e2e/svg-crop-quality.spec.ts`
- `apps/editor/tests/unit/fabricSvgCrop.test.ts`
- `apps/editor/tests/unit/useFabricCropMode.test.tsx`

관련 diagnostics 측정:

- `apps/editor/tests/e2e/svg-zoom-crop-measurement.spec.ts`
- `docs/svg-zoom-crop-measurement.md`

## embedded image SVG crop 후 flip 문제

두 번째 문제는 embedded `<image href="data:image/svg+xml;base64,...">`를 포함한 SVG가 crop 후 좌우로 뒤집히는 것이었다.

문제 SVG의 구조는 대략 다음과 같았다.

```xml
<svg width="81px" height="114px" viewBox="0 0 81 114">
  <g transform="matrix(-1 0 0 1 40.5 57)">
    <image
      href="data:image/svg+xml;base64,..."
      x="-40.5"
      y="-57"
      width="81"
      height="114"
    />
  </g>
</svg>
```

처음에는 원본 SVG DOM을 crop SVG 안에 보존하면 충분하다고 봤다. 하지만 실제로는 Fabric SVG parser가 이 구조를 로드하면서 내부 matrix의 일부를 root Fabric object의 초기 transform으로 끌어올렸다. 재현 당시 root object는 `angle: 180`, `flipY: true` 같은 값을 가질 수 있었다.

기존 crop 가드는 `imageObject.angle`/`flipX`/`flipY`가 있으면 사용자 편집 transform이라고 보고 vector crop을 포기했다. 그래서 이 SVG는 PNG fallback 경로로 빠졌고, fallback에서 원본 SVG raster와 Fabric object transform이 다시 합쳐지면서 방향이 한 번 더 뒤집혔다.

최종 해결은 Fabric parser가 만든 초기 transform과 사용자가 이후 적용한 transform을 분리하는 것이다.

- SVG load 직후 `useFabricImageLifecycle()`가 root object의 초기 `angle`/`flipX`/`flipY`를 `FabricImageMeta`에 저장한다.
- `useFabricCropMode()`가 이 baseline 값을 `createCroppedSvgImageRequest()`에 전달한다.
- `createCroppedSvgImageRequest()`는 현재 transform과 baseline transform의 delta만 사용자 transform으로 판단한다.
- baseline과 같은 초기 transform은 원본 SVG 해석의 일부이므로 vector crop fallback 조건으로 보지 않는다.
- baseline 이후 사용자가 적용한 flip만 crop 결과 SVG의 displayed pixel 좌표계 wrapper transform으로 표현한다.

관련 코드:

- `apps/editor/src/fabric/fabricTypes.ts`
- `apps/editor/src/fabric/useFabricImageLifecycle.ts`
- `apps/editor/src/fabric/useFabricCropMode.ts`
- `apps/editor/src/fabric/fabricSvgCrop.ts`
- `apps/editor/src/fabric/fabricSvgCropApply.ts`
- `apps/editor/src/fabric/fabricCropDebug.ts`
- `apps/editor/src/fabric/fabricSvgRasterExport.ts`

관련 회귀 테스트:

- `apps/editor/tests/e2e/svg-embedded-image-crop-flip.spec.ts`
- `apps/editor/tests/unit/fabricSvgCrop.test.ts`
- `apps/editor/tests/unit/useFabricImageLifecycle.test.tsx`

## 지켜야 할 설계 원칙

- SVG crop은 가능한 한 `vectorSource`를 유지한다.
- embedded `<image>` 존재만으로 PNG fallback하지 않는다.
- Fabric object의 `angle`/`flipX`/`flipY`가 0/false가 아니어도, SVG load 직후 baseline과 같다면 사용자 transform이 아니다.
- crop 결과 SVG는 브라우저 DOM 의미만 보존하는 것이 아니라, 사용자가 본 Fabric 표시 기준과 일치해야 한다.
- crop 직후 편집 화면 표시용 PNG와 장기 보존용 `vectorSource` SVG는 서로 다른 책임이다.
- 회귀 분석 시 `fabric-last-crop-apply-snapshot`의 `svgInitialAngle`, `svgInitialFlipX`, `svgInitialFlipY`, `imageObject`, `cropRegion`, `outputScale`을 함께 본다.

## 우선 검증 명령

SVG crop/export 경로를 바꾸면 gate suite를 먼저 실행한다.

```bash
pnpm --dir apps/editor run test:svg-crop
```

측정값이나 진단 dump를 다시 수집해야 할 때만 diagnostics suite를 실행한다. 이 명령은 `docs/svg-zoom-crop-measurement.md`와 `docs/svg-crop-diagnostics/` 아래 산출물을 갱신할 수 있다.

```bash
pnpm --dir apps/editor run test:svg-crop:diagnostics
```

마무리 전 기본 검증은 저장소 지침을 따른다.

```bash
pnpm lint
pnpm format
pnpm check-types
```

## 수동 확인 체크리스트

자동 테스트가 통과해도 실제 문제 SVG가 있으면 아래를 확인한다.

- `/create`에서 SVG 업로드 후 crop 방향이 유지되는가.
- `/edit`에서 host가 전달한 SVG URL/data URL crop 방향이 유지되는가.
- crop 후 확대했을 때 PNG fallback처럼 품질이 눈에 띄게 떨어지지 않는가.
- crop 후 metadata의 `vectorSource.kind`가 `"svg"`로 유지되는가.

## 관련 커밋

- `1bb1da4 Merge branch 'debug/svg-embedded-image-crop-flip'`
- `e56e13d fix: preserve SVG parser baseline transform during crop`
- `67ebb81 fix: preserve SVG root inherited attributes`
- `819941e fix: use axis scaling for viewBoxless SVG crop`
- `b9d6d6f fix: preserve SVG aspect ratio during crop normalization`
- `564b545 test: keep embedded SVG crop vectorized`
- `d087f53 fix: normalize SVG root for vector crop`
