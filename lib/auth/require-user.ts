/**
 * Single-user mock — 인증 흐름을 제거하고 모든 요청에 고정 사용자를 부여한다.
 *
 * env로 덮어쓸 수 있다:
 *   - DEV_AUTH_BYPASS_USER_ID (uuid)
 *   - DEV_AUTH_BYPASS_EMAIL
 *
 * 외부에 공개하기 전에 실제 인증(예: Supabase magic link)으로 복귀할 것.
 */
const MOCK_USER = {
  id: process.env.DEV_AUTH_BYPASS_USER_ID ?? "00000000-0000-0000-0000-000000000001",
  email: process.env.DEV_AUTH_BYPASS_EMAIL ?? "demo@local",
} as const;

export async function requireUser() {
  return { user: MOCK_USER };
}
