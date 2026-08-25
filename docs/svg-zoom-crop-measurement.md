# SVG zoom crop 화질 측정

각 fixture를 /create file picker로 업로드 → wheel zoom n회 → Apply crop을 수행한 결과.
측정 절차는 svg-zoom-crop-measurement.spec.ts에 들어 있다.

## fixture

- **codiny**: codiny.svg (intrinsic 91×114, viewBox 91×114, pure path)
- **high-detail**: HIGH_DETAIL_SVG (intrinsic 16×16, viewBox 160×160, 40 thin paths)

## 측정 표

raster/post DOM은 crop 결과 raster 가로 픽셀 / crop 후 화면 표시 가로 px이다.
1 이상이면 화면 표시에서 다운스케일이라 sharp, 1 미만이면 업스케일이라 흐려진다.

| fixture | zoomN | format | metadata | decoded raster | pre-crop DOM | post-crop DOM | raster/post DOM | dark px |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| codiny | 8 | png | 791×991 | 791×991 | 972×1218 | 372×466 | 2.12 | 68245 |
| codiny | 16 | png | 791×991 | 791×991 | 2540×3182 | 372×466 | 2.12 | 68245 |
| codiny | 24 | png | 791×991 | 791×991 | 2979×3732 | 372×466 | 2.12 | 68245 |
| codiny | 32 | png | 791×991 | 791×991 | 2979×3732 | 372×466 | 2.12 | 68245 |
| high-detail | 8 | png | 991×991 | 991×991 | 1218×1218 | 466×466 | 2.12 | 63420 |
| high-detail | 16 | png | 991×991 | 991×991 | 3182×3182 | 466×466 | 2.12 | 63420 |
| high-detail | 24 | png | 991×991 | 991×991 | 3732×3732 | 466×466 | 2.12 | 63420 |
| high-detail | 32 | png | 991×991 | 991×991 | 3732×3732 | 466×466 | 2.12 | 63420 |

## raw fabric 입력 / 결과 SVG 구조

useFabricCropMode 가 createCroppedSvgImageRequest 를 호출하기 직전 입력값과,
그 결과로 만들어진 outer SVG 의 viewBox / 첫 <g> transform 을 같이 기록한다.
회귀 발생 시 cropRegion / outputScale / outer transform 을 직접 diff 한다.

### codiny zoom 8

- imageObject: left=635.0000 top=299.0000 scaleX=1.0000 scaleY=1.0000 originX=center originY=center width=91.0000 height=114.0000
- imageBoundingRect: left=589.5000 top=242.0000 width=91.0000 height=114.0000
- cropInnerBounds (raw): left=589.5000 top=242.0000 width=91.0000 height=114.0000
- cropRegion (createCroppedSvgImageRequest 인자): left=589.5 top=242 width=91 height=114
- canvasZoom=4.1121, viewportTransform=[4.1121, 0.0000, 0.0000, 4.1121, -1976.1868, -929.0195]
- outputScale=8.6930
- parsed result SVG: width=791.0614 height=991 viewBox="0 0 791.0614 991"
- outer <g> transform: translate(0 0) scale(8.693)

### codiny zoom 16

- imageObject: left=635.0000 top=299.0000 scaleX=1.0000 scaleY=1.0000 originX=center originY=center width=91.0000 height=114.0000
- imageBoundingRect: left=589.5000 top=242.0000 width=91.0000 height=114.0000
- cropInnerBounds (raw): left=589.5000 top=242.0000 width=91.0000 height=114.0000
- cropRegion (createCroppedSvgImageRequest 인자): left=589.5 top=242 width=91 height=114
- canvasZoom=4.1121, viewportTransform=[4.1121, 0.0000, 0.0000, 4.1121, -1976.1868, -929.0195]
- outputScale=8.6930
- parsed result SVG: width=791.0614 height=991 viewBox="0 0 791.0614 991"
- outer <g> transform: translate(0 0) scale(8.693)

### codiny zoom 24

- imageObject: left=635.0000 top=299.0000 scaleX=1.0000 scaleY=1.0000 originX=center originY=center width=91.0000 height=114.0000
- imageBoundingRect: left=589.5000 top=242.0000 width=91.0000 height=114.0000
- cropInnerBounds (raw): left=589.5000 top=242.0000 width=91.0000 height=114.0000
- cropRegion (createCroppedSvgImageRequest 인자): left=589.5 top=242 width=91 height=114
- canvasZoom=4.1121, viewportTransform=[4.1121, 0.0000, 0.0000, 4.1121, -1976.1868, -929.0195]
- outputScale=8.6930
- parsed result SVG: width=791.0614 height=991 viewBox="0 0 791.0614 991"
- outer <g> transform: translate(0 0) scale(8.693)

### codiny zoom 32

- imageObject: left=635.0000 top=299.0000 scaleX=1.0000 scaleY=1.0000 originX=center originY=center width=91.0000 height=114.0000
- imageBoundingRect: left=589.5000 top=242.0000 width=91.0000 height=114.0000
- cropInnerBounds (raw): left=589.5000 top=242.0000 width=91.0000 height=114.0000
- cropRegion (createCroppedSvgImageRequest 인자): left=589.5 top=242 width=91 height=114
- canvasZoom=4.1121, viewportTransform=[4.1121, 0.0000, 0.0000, 4.1121, -1976.1868, -929.0195]
- outputScale=8.6930
- parsed result SVG: width=791.0614 height=991 viewBox="0 0 791.0614 991"
- outer <g> transform: translate(0 0) scale(8.693)

### high-detail zoom 8

- imageObject: left=635.0000 top=299.0000 scaleX=1.0000 scaleY=1.0000 originX=center originY=center width=16.0000 height=16.0000
- imageBoundingRect: left=627.0000 top=291.0000 width=16.0000 height=16.0000
- cropInnerBounds (raw): left=627.0000 top=291.0000 width=16.0000 height=16.0000
- cropRegion (createCroppedSvgImageRequest 인자): left=627 top=291 width=16 height=16
- canvasZoom=29.2988, viewportTransform=[29.2988, 0.0000, 0.0000, 29.2988, -17969.7063, -8459.8263]
- outputScale=61.9375
- parsed result SVG: width=991 height=991 viewBox="0 0 991 991"
- outer <g> transform: translate(0 0) scale(61.9375)

### high-detail zoom 16

- imageObject: left=635.0000 top=299.0000 scaleX=1.0000 scaleY=1.0000 originX=center originY=center width=16.0000 height=16.0000
- imageBoundingRect: left=627.0000 top=291.0000 width=16.0000 height=16.0000
- cropInnerBounds (raw): left=627.0000 top=291.0000 width=16.0000 height=16.0000
- cropRegion (createCroppedSvgImageRequest 인자): left=627 top=291 width=16 height=16
- canvasZoom=29.2988, viewportTransform=[29.2988, 0.0000, 0.0000, 29.2988, -17969.7063, -8459.8263]
- outputScale=61.9375
- parsed result SVG: width=991 height=991 viewBox="0 0 991 991"
- outer <g> transform: translate(0 0) scale(61.9375)

### high-detail zoom 24

- imageObject: left=635.0000 top=299.0000 scaleX=1.0000 scaleY=1.0000 originX=center originY=center width=16.0000 height=16.0000
- imageBoundingRect: left=627.0000 top=291.0000 width=16.0000 height=16.0000
- cropInnerBounds (raw): left=627.0000 top=291.0000 width=16.0000 height=16.0000
- cropRegion (createCroppedSvgImageRequest 인자): left=627 top=291 width=16 height=16
- canvasZoom=29.2988, viewportTransform=[29.2988, 0.0000, 0.0000, 29.2988, -17969.7063, -8459.8263]
- outputScale=61.9375
- parsed result SVG: width=991 height=991 viewBox="0 0 991 991"
- outer <g> transform: translate(0 0) scale(61.9375)

### high-detail zoom 32

- imageObject: left=635.0000 top=299.0000 scaleX=1.0000 scaleY=1.0000 originX=center originY=center width=16.0000 height=16.0000
- imageBoundingRect: left=627.0000 top=291.0000 width=16.0000 height=16.0000
- cropInnerBounds (raw): left=627.0000 top=291.0000 width=16.0000 height=16.0000
- cropRegion (createCroppedSvgImageRequest 인자): left=627 top=291 width=16 height=16
- canvasZoom=29.2988, viewportTransform=[29.2988, 0.0000, 0.0000, 29.2988, -17969.7063, -8459.8263]
- outputScale=61.9375
- parsed result SVG: width=991 height=991 viewBox="0 0 991 991"
- outer <g> transform: translate(0 0) scale(61.9375)
