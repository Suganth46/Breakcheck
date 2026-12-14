import { useEffect, useState } from "react";
import { checkHealth } from "./api";

const slowAfter = 2_000;
const requestTimeout = 12_000;
const startupTimeout = 75_000;

export function useServerHealth() {
  const [status, setStatus] = useState("checking");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let stopped = false;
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
      let ready = false;
      try {
        ready = await checkHealth(request.signal);
      } catch {
        // A timeout, a network failure or a non-JSON response can be temporary.
      } finally {
        clearTimeout(requestTimer);
        request = null;
      }
      if (stopped) return;
      if (ready) {
        stop();
        setStatus("ready");
        return;
      }

      // Retry only the health probe, never a form submission.
      retryTimer = setTimeout(check, delay);
      delay = Math.min(delay * 2, 8_000);
    }

    check();
    return stop;
  }, [attempt]);

  function retry() {
    setStatus("checking");
    setAttempt(value => value + 1);
  }

  return { status, retry };
}
