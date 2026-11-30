import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import { UnauthorizedError } from "./context";

export function json<T>(data: T, status = 200) {
  return NextResponse.json(data, { status });
}

export function errorMessage(err: unknown): string {
  if (err instanceof UnauthorizedError) return err.message;
  if (err instanceof Anthropic.AuthenticationError) return "Claude API 키가 올바르지 않습니다. 설정에서 다시 확인해 주세요.";
  if (err instanceof Anthropic.PermissionDeniedError) return "이 API 키로는 해당 모델/기능을 쓸 수 없습니다.";
  if (err instanceof Anthropic.RateLimitError) return "요청이 너무 많습니다. 잠시 후 다시 시도하세요.";
  if (err instanceof Anthropic.BadRequestError) return `요청 오류: ${err.message}`;
  if (err instanceof Anthropic.APIError) return `Claude API 오류 (${err.status ?? "network"}): ${err.message}`;
  if (err instanceof Error) {
    if (/Could not resolve authentication|apiKey/i.test(err.message)) return "AI 키가 설정되지 않았습니다. 설정 화면에서 키를 넣어 주세요.";
    return err.message;
  }
  return "알 수 없는 오류";
}

export function fail(err: unknown, status = 500) {
  if (err instanceof UnauthorizedError) return json({ error: err.message }, 401);
  console.error(err);
  return json({ error: errorMessage(err) }, status);
}
