export function isOpenAiToolCompatibilityError(error: unknown): boolean {
  const err = error as { status?: unknown; message?: unknown } | null;
  const status = Number(err?.status || 0);
  const message = error instanceof Error ? error.message : String(err?.message || error);
  return (status === 400 || status === 422) &&
    /((unsupported|not supported|unknown|invalid)[\w -]{0,30}(tool|function[_ ]?call|tool[_ ]?choice)|(tool|function[_ ]?call|tool[_ ]?choice)[\w -]{0,30}(unsupported|not supported|unknown|invalid))/i.test(message);
}

export function isGeminiBuiltInToolCompatibilityError(error: unknown): boolean {
  const err = error as { status?: unknown; code?: unknown; message?: unknown; response?: { status?: unknown } } | null;
  const status = Number(err?.status || err?.response?.status || (typeof err?.code === 'number' ? err.code : 0));
  const message = [
    error instanceof Error ? error.message : String(err?.message || error),
    typeof err?.code === 'string' ? err.code : ''
  ].filter(Boolean).join(' ');
  const mentionsBuiltInTool = /(google[_ ]?search|url[_ ]?context|includeServerSideToolInvocations)/i.test(message);
  const indicatesCompatibilityIssue = /(unsupported|not supported|unknown|invalid argument|not allowed|does not support)/i.test(message);
  return mentionsBuiltInTool && indicatesCompatibilityIssue && (status === 400 || status === 422 || /INVALID_ARGUMENT/i.test(message));
}
