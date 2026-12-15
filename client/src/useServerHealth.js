import { useEffect, useState } from "react";
import { checkHealth } from "./api";

const fastFailureMs = 500;
const slowAfter = 2_000;
const requestTimeout = 12_000;
const startupTimeout = 75_000;

export function useServerHealth(enabled = true) {
  const [status, setStatus] = useState("checking");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    setStatus("checking");
    let stopped = false;
    let fastFailures = 0;
    let delay = 1_000;
    let retryTimer;
    let request;
    let requestTimer;
    const slowTimer = setTimeout(() => setStatus("waking"), slowAfter);
    const deadline = setTimeout(() => {
      stop();
      setStatus("unavailable");
    }, startupTimeout);

    function stop() {
      stopped = true;
      clearTimeout(slowTimer);
      clearTimeout(deadline);
      clearTimeout(retryTimer);
      clearTimeout(requestTimer);
      request?.abort();
    }

    async function check() {
      request = new AbortController();
      requestTimer = setTimeout(() => request.abort(), requestTimeout);
      const start = Date.now();
      let ready = false;
      try {
        ready = await checkHealth(request.signal);
        fastFailures = 0;
      } catch {
        // Fetch hides the cause of a network failure. Confirm it with one retry.
        const fast = !request.signal.aborted && Date.now() - start < fastFailureMs;
        fastFailures = fast ? fastFailures + 1 : 0;
      } finally {
        clearTimeout(requestTimer);
        request = null;
      }
      if (stopped) return;
      if (ready || fastFailures >= 2) {
        stop();
        setStatus(ready ? "ready" : "blocked");
        return;
      }

      // Retry only the health probe, never a form submission.
      retryTimer = setTimeout(check, delay);
      delay = Math.min(delay * 2, 8_000);
    }

    check();
    return stop;
  }, [enabled, attempt]);

  function retry() {
    setStatus("checking");
    setAttempt(value => value + 1);
  }

  return { status, retry };
}
