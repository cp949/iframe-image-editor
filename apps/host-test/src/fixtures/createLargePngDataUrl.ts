// large fixture용 PNG data URL을 런타임에 생성한다.
// 거대한 base64 literal을 소스에 박지 않기 위해 canvas로 그리고 toDataURL로 직렬화한다.
// editor가 큰 이미지를 받았을 때 decode/resize/export 흐름이 어떻게 동작하는지
// host shell에서 수동으로 확인할 수 있게 하는 것이 목적이다.

// 기본 캔버스 크기. 1024는 일반적인 데모 사진 정도 해상도로, host smoke 환경에서
// brower memory를 크게 압박하지 않으면서도 8x8 fixture와 분명히 구분되는 규모다.
const DEFAULT_SIZE = 1024;

// 그라데이션 색 두 끝점. teal 계열 두 톤으로 단조롭지 않은 데이터를 만들어
// PNG 압축이 너무 작은 출력으로 떨어지지 않게 한다.
const GRADIENT_START = "#0f766e";
const GRADIENT_END = "#082f49";

// host에서 큰 PNG data URL을 만든다.
// SSR에서 호출되면 document/canvas API가 없으므로 즉시 거절한다.
// fixture catalog는 이 함수를 generated source의 build()로 감싸서 사용한다.
//
// signature는 두 형태를 모두 받는다:
// - number: 정사각형 size (back-compat). 기존 1024 fixture가 그대로 작동한다.
// - { width, height }: pixel 상한 fixture처럼 비-정사각형 입력이 필요할 때 사용한다.
//   예: { width: 6000, height: 4001 }은 24MP 경계를 막 넘어 image_too_large를 트리거한다.
export const createLargePngDataUrl = async (
  sizeOrInput:
    | number
    | { readonly height: number; readonly width: number } = DEFAULT_SIZE,
): Promise<string> => {
  if (typeof window === "undefined" || typeof document === "undefined") {
    throw new Error(
      "createLargePngDataUrl는 브라우저 환경에서만 호출할 수 있다.",
    );
  }

  const width =
    typeof sizeOrInput === "number" ? sizeOrInput : sizeOrInput.width;
  const height =
    typeof sizeOrInput === "number" ? sizeOrInput : sizeOrInput.height;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("canvas 2d context를 얻지 못했다.");
  }

  // 대각선 그라데이션 + 격자 라인. 단색 캔버스는 PNG 압축이 매우 작아져
  // "큰 이미지"라는 의도가 흐려질 수 있으므로 약간의 디테일을 더해둔다.
  const gradient = context.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, GRADIENT_START);
  gradient.addColorStop(1, GRADIENT_END);
  context.fillStyle = gradient;
  context.fillRect(0, 0, width, height);

  context.strokeStyle = "rgba(255, 255, 255, 0.18)";
  context.lineWidth = 1;
  // grid step은 long edge 기준으로 잡아 정사각형/직사각형 모두에서 자연스러운 격자 밀도를 유지한다.
  const longEdge = Math.max(width, height);
  const step = Math.max(32, Math.floor(longEdge / 16));
  for (let offset = 0; offset <= longEdge; offset += step) {
    if (offset <= width) {
      context.beginPath();
      context.moveTo(offset, 0);
      context.lineTo(offset, height);
      context.stroke();
    }
    if (offset <= height) {
      context.beginPath();
      context.moveTo(0, offset);
      context.lineTo(width, offset);
      context.stroke();
    }
  }

  // 결과 dataURL 자체는 길지만 호출부가 즉시 updateImage로 넘기고 폐기하므로
  // 별도의 Blob/ObjectURL 변환은 두지 않는다.
  return canvas.toDataURL("image/png");
};
