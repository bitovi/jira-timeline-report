const seen = new Set<string>();

/** Tells the report author what the host dropped. In production this goes to the report's console; here, the host's. */
export function warnReport(message: string): void {
  if (seen.has(message)) return;
  seen.add(message);
  console.warn(`[report] ${message}`);
}
