/**
 * host error 표시 helper의 redaction과 축약 규칙을 검증한다.
 * raw payload, stack trace, command error, image value preview를 순수 함수 단위로 다룬다.
 */

import { describe, expect, it } from "vitest";
import {
  summarizeCommandError,
  summarizeErrorPayload,
  summarizeImageValue,
} from "../../src/formatHostError";

describe("host error 표시 helper", () => {
  it("unknown shape error notify는 raw payload를 그대로 풀지 않고 unknown code로 요약한다", () => {
    const objectSummary = summarizeErrorPayload({
      unrelated: 1,
      nested: { stack: "boom" },
    });
    expect(objectSummary.code).toBe("unknown");
    expect(objectSummary.message).toBe("(no message)");

    const stringSummary = summarizeErrorPayload("plain string failure");
    expect(stringSummary.code).toBe("unknown");
    expect(stringSummary.message).toBe("plain string failure");

    const numberSummary = summarizeErrorPayload(42);
    expect(numberSummary.code).toBe("unknown");
    expect(numberSummary.message).toBe("42");

    const dataUrlSummary = summarizeErrorPayload(
      `data:image/png;base64,${"a".repeat(200)}`,
    );
    expect(dataUrlSummary.code).toBe("unknown");
    expect(dataUrlSummary.message).toBe("[redacted payload]");
    expect(dataUrlSummary.message).not.toContain("data:image/");
  });

  it("serialized error message가 payload나 stack trace이면 표시용 message를 숨긴다", () => {
    const payloadSummary = summarizeErrorPayload({
      code: `data:image/png;base64,${"x".repeat(80)}`,
      message: `data:image/png;base64,${"b".repeat(200)}`,
      command: "updateImage",
    });
    expect(payloadSummary.code).toBe("unknown");
    expect(payloadSummary.message).toBe("[redacted payload]");
    expect(payloadSummary.message).not.toContain("data:image/");

    const stackSummary = summarizeErrorPayload({
      code: "image_decode_failed",
      message: "Error: boom\n    at secret.ts:1:2",
      command: "updateImage",
    });
    expect(stackSummary.code).toBe("image_decode_failed");
    expect(stackSummary.message).toBe("[redacted stack trace]");
    expect(stackSummary.message).not.toContain("secret.ts");
    expect(stackSummary.message).not.toMatch(/\bat\s+\S+:\d+:\d+/);
  });

  it("빈 media type data URL과 여러 형태의 stack trace도 표시용 message에서 숨긴다", () => {
    const payloadSummary = summarizeErrorPayload({
      code: "image_decode_failed",
      message: `failed payload src=data:,${"sensitive".repeat(20)}`,
    });
    expect(payloadSummary.message).toBe("[redacted payload]");
    expect(payloadSummary.message).not.toContain("sensitive");

    const stackCases = [
      {
        message: "Error: boom\n    at decodeImage (pipeline.ts:10:20)",
        hidden: ["decodeImage", "pipeline.ts"],
      },
      {
        message: "Error: boom\n    at async decodeImage (pipeline.ts:10:20)",
        hidden: ["async decodeImage"],
      },
      {
        message: "Error: boom\n    at new Decoder (pipeline.ts:10:20)",
        hidden: ["new Decoder"],
      },
      {
        message:
          "Error: boom\n    at decodeImage (webpack-internal:///(app-pages-browser)/./src/app/page.tsx:10:20)",
        hidden: ["webpack-internal"],
      },
      {
        message:
          "Error: boom\n    at Object.fn [as decode] (/app/src/pipeline.ts:10:20)",
        hidden: ["Object.fn", "/app/src"],
      },
      {
        message: "Error: boom\n    at node:internal/main/run_main_module:23:47",
        hidden: ["node:internal"],
      },
      {
        message: "decodeImage@http://localhost:3000/src/pipeline.ts:10:20",
        hidden: ["decodeImage@"],
      },
      {
        message: "@webpack-internal:///(app-pages-browser)/page.tsx:10:20",
        hidden: ["webpack-internal"],
      },
    ];

    for (const stackCase of stackCases) {
      const summary = summarizeErrorPayload({
        code: "image_decode_failed",
        message: stackCase.message,
      });
      expect(summary.message).toBe("[redacted stack trace]");
      for (const hiddenText of stackCase.hidden) {
        expect(summary.message).not.toContain(hiddenText);
      }
    }
  });

  it("data 문자열과 위치처럼 보이는 일반 메시지는 과하게 숨기지 않는다", () => {
    expect(
      summarizeErrorPayload({
        code: "image_decode_failed",
        message: "metadata:, field is missing",
      }).message,
    ).toBe("metadata:, field is missing");

    expect(
      summarizeErrorPayload({
        code: "image_decode_failed",
        message: "retry at crop:10:20",
      }).message,
    ).toBe("retry at crop:10:20");

    expect(
      summarizeErrorPayload({
        code: "image_decode_failed",
        message: "server at localhost:3000:5000",
      }).message,
    ).toBe("server at localhost:3000:5000");
  });

  it("command reject message가 payload나 stack trace이면 본문을 숨긴다", () => {
    const payloadMessage = summarizeCommandError({
      code: `data:image/png;base64,${"y".repeat(80)}`,
      message: `data:image/png;base64,${"c".repeat(200)}`,
    });
    expect(payloadMessage).not.toContain("data:image/");
    expect(payloadMessage).not.toContain("base64");
    expect(payloadMessage).toContain("[redacted payload]");

    const stackMessage = summarizeCommandError({
      code: "image_decode_failed",
      message: "Error: boom\n    at command-secret.ts:3:4",
    });
    expect(stackMessage).toContain("image_decode_failed");
    expect(stackMessage).toContain("[redacted stack trace]");
    expect(stackMessage).not.toContain("command-secret.ts");
    expect(stackMessage).not.toMatch(/\bat\s+\S+:\d+:\d+/);
  });

  it("image value는 길이와 짧은 preview만 남긴다", () => {
    const longDataUrl = `data:image/png;base64,${"a".repeat(200)}`;

    const summary = summarizeImageValue(longDataUrl);

    expect(summary.lengthChars).toBe(longDataUrl.length);
    expect(summary.preview.length).toBeLessThan(longDataUrl.length);
    expect(summary.preview).not.toBe(longDataUrl);
  });
});
