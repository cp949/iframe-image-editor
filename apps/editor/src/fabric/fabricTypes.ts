import type { ImageRequest, ImageVectorSource } from "../state/editorState";

// Fabric image object의 표준 `data` 필드에 보관할 editor metadata.
// fabric.FabricObject는 임의 직렬화 가능한 `data`를 허용하므로 별도 WeakMap 없이
// 같은 lifecycle을 따른다. export 직전 vectorSource를 읽는다.
// 이후 EXIF orientation처럼 Fabric object와 함께 움직여야 하는 원본 메타데이터도
// 같은 경계에서 확장할 수 있게 별도 alias로 둔다.
// 런타임 helper는 fabricImage.ts에 두어 fabricTypes.ts를 type-only로 유지한다.
export type FabricImageMeta = {
  readonly svgInitialAngle?: number;
  readonly svgInitialFlipX?: boolean;
  readonly svgInitialFlipY?: boolean;
  readonly svgInitialScaleX?: number;
  readonly svgInitialScaleY?: number;
  readonly vectorSource?: ImageVectorSource;
};

export type FabricExportOptions = {
  maxLength: number;
  mimeType: "image/png";
};

// export 결과에 메타데이터를 함께 담아 protocol 레이어로 전달한다.
// width/height는 maxLength 축소 정책이 반영된 실제 출력 크기다.
export type FabricExportResult = {
  value: string;
  width: number;
  height: number;
  mimeType: "image/png";
};

export type FabricSvgExportResult = {
  value: string;
  width: number;
  height: number;
  mimeType: "image/svg+xml";
};

// preferred export가 SVG/PNG 중 어느 쪽으로 응답되더라도 호출부에서 동일하게 다룰 수 있게
// 두 결과 타입을 union으로 노출한다. 분기 결정은 useFabricEditorHandle 내부 책임이다.
export type FabricImageResult = FabricExportResult | FabricSvgExportResult;

export type FabricImageSnapshot = {
  src: string;
  width: number;
  height: number;
  left: number;
  top: number;
  angle: number;
  scaleX: number;
  scaleY: number;
  flipX: boolean;
  flipY: boolean;
};

export type FabricTransformSnapshot = {
  naturalWidth: number;
  naturalHeight: number;
  width: number;
  height: number;
  scalePercent: number;
  angle: number;
};

export type FabricScaleTransform = {
  width: number;
  height: number;
  scalePercent: number;
};

/** 되돌리기가 저장하고 다시 적용하는 이미지 transform. 위치는 export에 영향이 없어 제외한다. */
export type FabricImageTransform = {
  angle: number;
  flipX: boolean;
  flipY: boolean;
  scaleX: number;
  scaleY: number;
};

export type CropApplyResult = {
  image: ImageRequest;
};

// Fabric handle 의 mutation 메서드는 boolean 을 반환한다.
// EditorShell 은 true 일 때만 edit/touched 를 dispatch 해 dirty 가 거짓 양성으로
// 켜지지 않도록 한다.
export type FabricEditorHandle = {
  enterCropMode(): boolean;
  cancelCropMode(): void;
  applyCrop(): Promise<CropApplyResult>;
  exportResult(options: FabricExportOptions): Promise<FabricExportResult>;
  exportSvgResult(): Promise<FabricSvgExportResult>;
  // SVG-safe vector source가 살아 있으면 SVG, 아니면 PNG로 응답하는 단일 진입점.
  // SVG export가 던지면 같은 호출 내에서 PNG fallback을 시도한다.
  exportPreferredResult(
    options: FabricExportOptions,
  ): Promise<FabricImageResult>;
  isImageReadyFor(loadKey: string): boolean;
  resetView(): boolean;
  captureImageTransform(): FabricImageTransform | null;
  restoreImageTransform(transform: FabricImageTransform): boolean;
  rotateActiveObject(deltaDeg: number): boolean;
  flipActiveObject(axis: "x" | "y"): boolean;
  getActiveImageTransform(): FabricTransformSnapshot | null;
  setActiveImageScale(transform: FabricScaleTransform): boolean;
  setActiveImageAngle(angle: number): boolean;
};
