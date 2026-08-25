// 선택된 fixture를 controller.invoke("updateImage", [image]) 인자로 넘길 string으로 변환한다.
// data URL 본문은 이 모듈을 통해서만 만들어지고, 호출자는 결과 string을 controller에 그대로 넘긴 뒤 폐기한다.
// 이렇게 두면 카탈로그가 raw payload를 사전 보유하지 않아도 되고, 큰 fixture는 필요한 시점에만 생성된다.

import type { FixtureEntry } from "./types";

// SVG 마크업을 data URL로 인코딩한다.
// btoa 대신 encodeURIComponent를 쓰는 이유는, 향후 한글이나 특수 기호가 포함되더라도
// Latin-1 경계를 넘어 깨지지 않도록 하기 위함이다. SVG은 비교적 짧으므로 길이 부담도 작다.
const encodeSvgAsDataUrl = (svgText: string): string =>
  `data:image/svg+xml;utf8,${encodeURIComponent(svgText)}`;

// fixture를 updateImage payload string으로 해석한다.
//
// 정책:
// - dataUrl/svgText/broken은 sync로 만들 수 있지만, 단일 인터페이스를 위해 모두 Promise로 감싼다.
// - generated는 canvas API에 의존하므로 build가 await 대상이다.
//
// throw 정책:
// - generated builder가 throw하면 그대로 전파한다 (호출자에서 controller 실패 흐름으로 표면화된다).
// - broken fixture의 build()는 잘못된 payload만 반환하고 throw하지 않는다.
export const resolveFixtureImage = async (
  fixture: FixtureEntry,
): Promise<string> => {
  switch (fixture.source.kind) {
    case "dataUrl":
      return fixture.source.build();
    case "svgText":
      return encodeSvgAsDataUrl(fixture.source.build());
    case "generated":
      return await fixture.source.build();
    case "broken":
      // broken은 의도된 실패 입력이지만, payload 문자열 자체는 정상적으로 만들어 editor에게 넘긴다.
      // 실패 흐름은 editor 쪽 디코드 실패 또는 host의 command error로 드러난다.
      return fixture.source.build();
    case "bundled":
      // bundled는 public/external/* 정적 자산을 fetch → data URL로 변환한다.
      // generated와 동일하게 async build()를 await한다.
      return await fixture.source.build();
  }
};
