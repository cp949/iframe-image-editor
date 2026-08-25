/**
 * host-test shell의 파생 활성화 규칙과 image result 입력 컨텍스트 선택을 검증한다.
 * React hook 밖 순수 함수로 분리된 stale Apply 방지 계약을 고정한다.
 * STATUS_LABEL의 controller 종료 라벨처럼 사용자에게 그대로 보여 주는 상수도 함께 lock한다.
 */

import { describe, expect, it } from "vitest";
import type { FixtureSummary } from "../../src/fixtures/types";
import {
  deriveHostShellCapabilities,
  deriveImageResultInputContexts,
  formatLifecycleErrorDetail,
} from "../../src/hostShellCapabilities";
import {
  type LastFixtureSnapshot,
  STATUS_LABEL,
} from "../../src/hostShellTypes";
import type { LocalImageSummary } from "../../src/localImages/types";
import type { EditorStateChangedPayload } from "../../src/imageEditorProtocol";

const selectedFixtureSummary: FixtureSummary = {
  id: "basic-png",
  label: "Basic PNG",
  category: "basic",
  expected: "load-success",
  notes: "정상 load 기준 fixture.",
};

const applyReadyState: EditorStateChangedPayload = {
  mode: "edit",
  hasImage: true,
  isDirty: true,
  isLoading: false,
  canApply: true,
  canCancelCrop: false,
  errorCode: null,
};

const okFixture: LastFixtureSnapshot = {
  id: "basic-png",
  label: "Basic PNG",
  category: "basic",
  expected: "load-success",
  ts: 1,
  status: "ok",
};

const okLocalImage: LocalImageSummary = {
  id: "local-one",
  source: "drag-drop",
  fileName: "one.png",
  mimeType: "image/png",
  byteSize: 12,
  loadedAt: 2,
  status: "ok",
};

describe("hostShellCapabilities", () => {
  it("성공 입력과 ready state가 모두 맞을 때만 Apply를 활성화한다", () => {
    expect(
      deriveHostShellCapabilities({
        controller: {},
        status: "ready",
        inFlightCommand: null,
        selectedFixtureSummary,
        editorState: applyReadyState,
        lastFixture: null,
        lastLocalImage: okLocalImage,
      }).canApply,
    ).toBe(true);
  });

  it("성공 입력이 없으면 editorState.canApply=true여도 Apply를 비활성화한다", () => {
    expect(
      deriveHostShellCapabilities({
        controller: {},
        status: "ready",
        inFlightCommand: null,
        selectedFixtureSummary,
        editorState: applyReadyState,
        lastFixture: null,
        lastLocalImage: null,
      }).canApply,
    ).toBe(false);
  });

  it("editor가 로딩 중이면 성공 입력이 있어도 Apply를 비활성화한다", () => {
    expect(
      deriveHostShellCapabilities({
        controller: {},
        status: "ready",
        inFlightCommand: null,
        selectedFixtureSummary,
        editorState: { ...applyReadyState, isLoading: true },
        lastFixture: okFixture,
        lastLocalImage: null,
      }).canApply,
    ).toBe(false);
  });

  it("fixture 선택이 catalog와 어긋나면 fixture load만 비활성화한다", () => {
    const capabilities = deriveHostShellCapabilities({
      controller: {},
      status: "ready",
      inFlightCommand: null,
      selectedFixtureSummary: undefined,
      editorState: applyReadyState,
      lastFixture: okFixture,
      lastLocalImage: null,
    });

    expect(capabilities.canRunCommand).toBe(true);
    expect(capabilities.canLoadFixture).toBe(false);
    expect(capabilities.canLoadLocalImage).toBe(true);
  });

  it("lifecycle error는 기대 상태일 때만 code/message 형식으로 요약한다", () => {
    expect(
      formatLifecycleErrorDetail("failed", "failed", {
        code: "ready_failed",
        message: "Ready timeout",
      }),
    ).toBe("ready_failed / Ready timeout");
    expect(
      formatLifecycleErrorDetail("ready", "failed", {
        code: "ready_failed",
        message: "Ready timeout",
      }),
    ).toBeNull();
  });

  it("terminated 상태에서 version_mismatch 오류는 code/message 라인으로 요약한다", () => {
    expect(
      formatLifecycleErrorDetail("terminated", "terminated", {
        code: "version_mismatch",
        message: "Unsupported iframecall protocol version.",
      }),
    ).toBe("version_mismatch / Unsupported iframecall protocol version.");
    expect(
      formatLifecycleErrorDetail("ready", "terminated", {
        code: "version_mismatch",
        message: "Unsupported iframecall protocol version.",
      }),
    ).toBeNull();
  });

  it("image result 컨텍스트는 fixture 성공 snapshot을 local보다 우선한다", () => {
    const contexts = deriveImageResultInputContexts(okFixture, okLocalImage);

    expect(contexts.fixtureContext?.id).toBe("basic-png");
    expect(contexts.fixtureContext?.source).toBe("load-success");
    expect(contexts.localContext).toBeUndefined();
  });

  it("성공 fixture가 없으면 성공 local snapshot을 image result 컨텍스트로 사용한다", () => {
    const contexts = deriveImageResultInputContexts(null, okLocalImage);

    expect(contexts.fixtureContext).toBeUndefined();
    expect(contexts.localContext?.fileName).toBe("one.png");
    expect(contexts.localContext?.source).toBe("drag-drop");
  });
});

describe("STATUS_LABEL", () => {
  // host UI가 lifecycle terminated 상태에서 사용자에게 그대로 노출하는 한국어 라벨.
  // version_mismatch 회귀 가드는 terminationDetail 문자열까지만 잠그므로,
  // 라벨 상수가 다른 문구로 바뀌어도 hook 단위 테스트는 통과한다.
  // 본 spec은 RM-064 README/TASK-02가 요구한 controller 종료 라벨 lock을 보강한다.
  it("terminated 라벨은 controller 종료 문자열로 매핑된다", () => {
    expect(STATUS_LABEL.terminated).toBe("controller 종료");
  });
});
