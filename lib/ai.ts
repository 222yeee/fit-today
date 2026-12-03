import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { mockPlan } from "./mock.ts";
import { SYSTEM_PROMPT, buildUserPrompt, outputSchema } from "./prompt.ts";
import type { StrengthContext } from "./strength.ts";
import type { CardioRanges, ResolvedPlan } from "./types.ts";
import { validatePlan, type ValidationResult } from "./validate.ts";

export class RoutineGenerationError extends Error {}

const MAX_ATTEMPTS = 2;

/** AI 호출 → 검증 → (실패 시 오류를 알려 1회 재시도). 검증을 통과한 결과만 반환. */
export async function generateValidated(
  plan: ResolvedPlan,
  strength: StrengthContext | null,
  cardio: CardioRanges,
): Promise<{ result: Extract<ValidationResult, { ok: true }>; source: "ai" | "mock" }> {
  if (process.env.FIT_TODAY_MOCK_AI === "1") {
    const v = validatePlan(mockPlan(plan, strength, cardio), plan, strength, cardio);
    if (!v.ok) throw new RoutineGenerationError(`시연용 생성기 검증 실패: ${v.errors.join("; ")}`);
    return { result: v, source: "mock" };
  }
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new RoutineGenerationError("서버에 ANTHROPIC_API_KEY 가 설정되지 않았어요");
  }

  const client = new Anthropic({ timeout: 90_000, maxRetries: 1 });
  const schema = outputSchema(plan, strength?.candidates.map((c) => c.id) ?? []);
  const basePrompt = buildUserPrompt(plan, strength, cardio);
  let feedback = "";
  let lastErrors: string[] = [];

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const text = await callClaude(client, basePrompt + feedback, schema);
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      lastErrors = ["JSON 파싱 실패"];
      feedback = `\n\n이전 응답이 올바른 JSON 이 아니었습니다. 스키마에 맞춰 다시 작성하세요.`;
      continue;
    }
    const v = validatePlan(parsed, plan, strength, cardio);
    if (v.ok) return { result: v, source: "ai" };
    lastErrors = v.errors;
    console.warn(`[routine] attempt ${attempt} failed validation:`, v.errors);
    feedback =
      `\n\n## 이전 응답이 검증에 실패했습니다. 아래 문제를 모두 고친 새 루틴을 작성하세요.\n` +
      v.errors.map((e) => `- ${e}`).join("\n") +
      `\n이전 응답:\n${text}`;
  }
  throw new RoutineGenerationError(`AI 응답이 검증을 통과하지 못했어요 (${lastErrors.slice(0, 3).join("; ")})`);
}

async function callClaude(client: Anthropic, prompt: string, schema: object): Promise<string> {
  try {
    const res = await client.beta.messages.create({
      model: process.env.ANTHROPIC_MODEL || "claude-opus-5-5",
      max_tokens: 16000,
      // 안전 분류기가 거절하면 서버가 다른 모델로 자동 재시도
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: {
        effort: "medium",
        format: { type: "json_schema", schema: schema as Record<string, unknown> },
      },
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: prompt }],
    });
    if (res.stop_reason === "refusal") throw new RoutineGenerationError("AI 가 요청을 처리하지 않았어요");
    if (res.stop_reason === "max_tokens") throw new RoutineGenerationError("AI 응답이 잘렸어요");
    const text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    if (!text) throw new RoutineGenerationError("AI 응답이 비어 있어요");
    return text;
  } catch (err) {
    if (err instanceof RoutineGenerationError) throw err;
    if (err instanceof Anthropic.AuthenticationError) throw new RoutineGenerationError("AI 키 인증에 실패했어요");
    if (err instanceof Anthropic.RateLimitError) throw new RoutineGenerationError("AI 요청이 많아요. 잠시 후 다시 시도해 주세요");
    if (err instanceof Anthropic.APIError) throw new RoutineGenerationError(`AI 서버 오류 (${err.status ?? "연결"})`);
    throw err;
  }
}
