export function qs(params: Record<string, string | number | undefined>): string {
  const defined = Object.entries(params).filter((e): e is [string, string | number] => e[1] !== undefined);
  return new URLSearchParams(defined.map(([k, v]) => [k, String(v)])).toString();
}
