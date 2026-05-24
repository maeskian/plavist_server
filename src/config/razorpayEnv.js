/**
 * Ensures Razorpay key mode matches NODE_ENV so live keys never run locally
 * and test keys never run in production Docker (NODE_ENV=production).
 */
export function assertRazorpayEnvironment() {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim() || "";
  if (!keyId) {
    console.warn(
      "[Razorpay] RAZORPAY_KEY_ID not set — payments will fail until configured.",
    );
    return;
  }

  const isLive = keyId.startsWith("rzp_live_");
  const isTest = keyId.startsWith("rzp_test_");
  const isProd = process.env.NODE_ENV === "production";

  if (!isLive && !isTest) {
    console.warn("[Razorpay] Unrecognized key id prefix:", keyId.slice(0, 12));
    return;
  }

  if (isProd && isTest) {
    throw new Error(
      "Razorpay TEST keys (rzp_test_*) cannot be used when NODE_ENV=production. " +
        "Set live keys (rzp_live_*) in the EC2 host .env only — never commit them to git.",
    );
  }

  if (!isProd && isLive) {
    console.warn(
      "[Razorpay] LIVE keys detected while NODE_ENV is not production. " +
        "Use rzp_test_* in local .env to avoid real charges.",
    );
    return;
  }

  console.log(
    `[Razorpay] Using ${isLive ? "LIVE" : "TEST"} mode (${keyId.slice(0, 16)}…)`,
  );
}
