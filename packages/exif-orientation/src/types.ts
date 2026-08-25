// EXIF spec이 정의하는 orientation 값. 1은 정방향, 2~8은 회전/뒤집기 조합이다.
export type ExifOrientationValue = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

// helper는 createImageBitmap에 `imageOrientation: "none"`을 넘겨 EXIF가 빠진 raw decode를
// 요청하지만, 현재 모든 모던 브라우저(Chromium, Firefox, Safari)는 이 옵션을 무시하고
// EXIF를 자동 적용한 visual 픽셀을 돌려준다. helper는 이 auto-orient 동작에 의존해
// 픽셀 정규화를 위임하고, 이어지는 canvas 재인코딩으로 EXIF metadata를 제거한다.
//
// 만약 미래의 브라우저가 spec을 엄격히 따라 옵션을 존중하면 orientation 5~8에 대해
// stored dims가 그대로 돌아오게 되는데, defensive guard가 그 상황을 감지해
// image_decode_failed로 fail-loud한다.
//
// createCanvas는 width/height 설정까지 책임진다. 호출자는 반환받은 canvas의 size를
// 다시 할당하지 않는다. toDataUrl은 quality 같은 magic number를 캡슐화하므로 DI로
// 갈아끼우는 단일 진입점 역할을 한다.
export type PreprocessJpegExifOrientationDeps = {
  readonly createImageBitmap?: (
    blob: Blob,
    options: ImageBitmapOptions,
  ) => Promise<ImageBitmap>;
  readonly createCanvas?: (width: number, height: number) => HTMLCanvasElement;
  readonly toDataUrl?: (canvas: HTMLCanvasElement) => string;
};

export type ExifOrientationPreprocessResult = {
  readonly src: string;
  readonly orientation: ExifOrientationValue | null;
  readonly applied: boolean;
};
