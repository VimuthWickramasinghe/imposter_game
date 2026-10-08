/** Keep requests bounded without requiring the newer AbortSignal.timeout API. */
export async function withRequestTimeout<T>(operation: (signal: AbortSignal) => Promise<T>, milliseconds = 10000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), milliseconds);
  try {
    // Include response-body reads in operation so they also remain bounded.
    return await operation(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}
