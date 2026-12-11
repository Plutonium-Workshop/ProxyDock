/** URL parsing and validation. All user-facing errors are plain sentences. */

export function normalizeTarget(raw: string): string {
  const value = raw.trim();
  if (!value) throw new Error("Enter a website URL.");

  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(value)
    ? value
    : `https://${value}`;

  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw new Error("That does not look like a valid URL.");
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Only http:// and https:// website URLs work here.");
  }
  if (!url.hostname || (!url.hostname.includes(".") && url.hostname !== "localhost")) {
    throw new Error("That URL has no site name.");
  }
  return url.href;
}

export function normalizeWisp(raw: string): string {
  const value = raw.trim();
  if (!value) throw new Error("Enter a Wisp server URL.");

  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(value)
    ? value
    : `wss://${value}`;

  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw new Error("That does not look like a Wisp server URL.");
  }

  if (url.protocol !== "ws:" && url.protocol !== "wss:") {
    throw new Error("The Wisp server must use ws:// or wss://.");
  }
  if (location.protocol === "https:" && url.protocol === "ws:") {
    throw new Error("This page is HTTPS, so the Wisp server must use wss://.");
  }
  if (!url.hostname) throw new Error("The Wisp server URL has no host name.");
  return url.href;
}

/**
 * Open a real WebSocket to the Wisp server before loading an engine, so a dead
 * server is reported in plain words instead of a blank frame.
 */
export function checkWisp(raw: string, timeoutMs = 8000): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    let url: string;
    try {
      url = normalizeWisp(raw);
    } catch (error) {
      reject(error);
      return;
    }

    let settled = false;
    let socket: WebSocket | undefined;

    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        socket?.close();
      } catch {
        // The socket may already be gone.
      }
      if (error) reject(error);
      else resolve();
    };

    const timer = setTimeout(() => {
      finish(
        new Error(
          "No answer from the Wisp server after 8 seconds. Check the address, or try another server.",
        ),
      );
    }, timeoutMs);

    try {
      socket = new WebSocket(url);
    } catch {
      finish(new Error("The browser refused to open the Wisp connection."));
      return;
    }

    socket.onopen = () => finish();
    socket.onerror = () =>
      finish(
        new Error(
          "The Wisp server did not answer. Check the address, or try another server.",
        ),
      );
    socket.onclose = () => {
      finish(
        new Error(
          "The Wisp server closed the connection. Check the address, or try another server.",
        ),
      );
    };
  });
}
