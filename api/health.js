export function GET() {
  return Response.json({
    ok: true,
    deploymentTarget: "vercel",
    realtimeConfigured: Boolean((process.env.OCCUPII_WS_URL ?? "").trim()),
  });
}
