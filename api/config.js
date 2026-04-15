export function GET() {
  return Response.json({
    deploymentTarget: "vercel",
    websocketUrl: (process.env.OCCUPII_WS_URL ?? "").trim(),
    vercelRealtimeReady: Boolean((process.env.OCCUPII_WS_URL ?? "").trim()),
  });
}
