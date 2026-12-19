import { Analytics } from '@vercel/analytics/react';
import { SpeedInsights } from '@vercel/speed-insights/react';

// Set by index.html when the browser has opted out with ?notrack (or the address isn't motions.watch).
const skipIfNoTrack = event => (window.__motionsNoTrack ? null : event);

export default function VercelInsights() {
  return (
    <>
      <Analytics beforeSend={skipIfNoTrack} />
      <SpeedInsights beforeSend={skipIfNoTrack} />
    </>
  );
}
