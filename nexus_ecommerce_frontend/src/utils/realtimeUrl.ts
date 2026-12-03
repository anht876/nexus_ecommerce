export function getRealtimeUrl(): string {
  const configuredUrl =
    import.meta.env.VITE_REALTIME_URL || import.meta.env.VITE_COMMERCE_API_URL;
  const baseUrl = configuredUrl || "http://localhost:3000";
  const url = new URL(baseUrl, window.location.origin);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.pathname = "/realtime";
  url.search = "";
  return url.toString();
}
