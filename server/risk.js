// A pure function shared by the server and the read-only policy explorer.
export function scoreRisk({ newDevice, changedNetwork, failures }) {
  const signals = [
    { label: "Unrecognized browser", points: newDevice ? 25 : 0 },
    { label: "Network changed", points: changedNetwork ? 20 : 0 },
    { label: "Recent failed proofs", points: Math.min(failures, 5) * 15 },
  ];
  const score = Math.min(
    100,
    signals.reduce((sum, signal) => sum + signal.points, 0),
  );
  const decision = score >= 70 ? "deny" : score >= 40 ? "step-up" : "allow";
  return { score, decision, signals, policy: "1.0" };
}
